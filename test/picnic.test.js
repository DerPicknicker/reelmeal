import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createPicnic } from '../picnic/service.js';

const remote = () => Object.assign(new Error('sensitive raw message'), { code: 'remote', diagnostic: { exception: 'PicnicAPIError', httpStatus: 503 } });
async function fixture(t, call, options = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reelmeal-picnic-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dataDir, 'picnic.json'), JSON.stringify({
    enabled: true, country: 'DE', account: 'account', token: 'secret-token', device: 'device',
    mappings: { milch: { id: 'milk', name: 'Milch', unit: 'ml', size: 1000 } }
  }));
  const make = () => createPicnic({ dataDir, plan: () => ({ '2099-01-01': { recipe: { id: 'recipe', kind: 'saved' }, servings: 1 } }),
    loadRecipe: async () => ({ servings: 1, items: [{ name: 'Milch', note: '3000 ml' }] }),
    call, requestDelayMs: 0, retryDelayMs: 0, ...options });
  return { make, dataDir };
}
async function scheduled(service) {
  service.schedule();
  await sleep(450);
  for (let i = 0; i < 100 && service.status().busy; i++) await sleep(15);
  assert.equal(service.status().busy, false);
}

test('automatic failures pause after three; reconnect/restart preserve pause; only successful manual sync resumes', async t => {
  let requests = 0, broken = true, count = 0;
  const { make } = await fixture(t, async ({ action, count: amount }) => {
    if (action === 'login') return { account: 'account', token: 'new-token', device: 'device' };
    if (action === 'search') return { products: [] };
    requests++;
    if (broken) throw remote();
    if (action === 'add') count += amount;
    return { counts: { milk: count } };
  });
  let service = make();
  await service.start();
  for (let i = 1; i <= 3; i++) {
    await scheduled(service);
    assert.equal(service.status().failureCount, i);
    assert.equal(service.status().diagnostic.httpStatus, 503);
  }
  assert.equal(service.status().autoPaused, true);
  assert.equal(requests, 3);
  await scheduled(service);
  assert.equal(requests, 3);
  assert.doesNotMatch(JSON.stringify(service.status()), /secret-token|sensitive raw message/);
  service = make();
  await service.start();
  assert.equal(service.status().autoPaused, true);
  await service.action({ action: 'disconnect' });
  await service.action({ action: 'login', country: 'DE', email: 'test@example.com', password: 'password' });
  await service.action({ action: 'toggle', enabled: true });
  await scheduled(service);
  assert.equal(requests, 3);
  await service.action({ action: 'sync' });
  assert.equal(service.status().autoPaused, true);
  assert.equal(requests, 4);
  broken = false;
  await service.action({ action: 'sync' });
  assert.equal(service.status().autoPaused, false);
  assert.equal(service.status().failureCount, 0);
  assert.equal(service.status().diagnostic, null);
  assert.equal(count, 3);
});

test('single-pack writes are spaced and journal recovers a request applied before a lost response', async t => {
  let count = 2, failOnce = true;
  const calls = [];
  const { make, dataDir } = await fixture(t, async ({ action, id, count: amount }) => {
    calls.push({ action, amount, time: Date.now() });
    if (action === 'add') {
      assert.equal(id, 'milk');
      count += amount;
      if (failOnce) { failOnce = false; throw remote(); }
    }
    return { counts: { milk: count } };
  }, { requestDelayMs: 25 });
  const service = make();
  await service.start();
  await service.action({ action: 'sync' });
  assert.equal(service.status().failureCount, 1);
  assert.equal(count, 3);
  await service.action({ action: 'sync' });
  assert.equal(count, 5); // two user-added, three ReelMeal-managed
  assert.equal(service.status().failureCount, 0);
  assert.deepEqual(calls.filter(c => c.action === 'add').map(c => c.amount), [1, 1, 1]);
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i].time - calls[i-1].time >= 24);
  const saved = JSON.parse(await fs.readFile(path.join(dataDir, 'picnic.json'), 'utf8'));
  assert.equal(saved.journal, null);
  assert.deepEqual(saved.ledger.milk, { target: 3, total: 5, owned: 3 });
  await scheduled(service); // drain initial timer before cleaning up
});

test('HTTP 429 stops automatic sync immediately and enforces Retry-After even on manual retry', async t => {
  let calls = 0;
  const { make } = await fixture(t, async () => {
    calls++;
    throw Object.assign(new Error('rate limit'), { code: 'remote', diagnostic: { httpStatus: 429, retryAfterSeconds: 120 } });
  });
  const service = make();
  await service.start();
  await scheduled(service);
  assert.equal(service.status().problem, 'rateLimited');
  assert.equal(service.status().autoPaused, true);
  assert.equal(service.status().failureCount, 1);
  assert.ok(service.status().cooldownUntil > Date.now() + 110000);
  await assert.rejects(service.action({ action: 'sync' }), { code: 'rateLimited' });
  await scheduled(service);
  assert.equal(calls, 1);
});

test('manual sync works with automatic sync switched off', async t => {
  let count = 0;
  const { make } = await fixture(t, async ({ action, count: amount }) => {
    if (action === 'search') return { products: [] };
    if (action === 'add') count += amount;
    return { counts: { milk: count } };
  });
  const service = make();
  await service.start();
  await service.action({ action: 'toggle', enabled: false });
  await service.action({ action: 'sync' });
  assert.equal(count, 3);
  assert.equal(service.status().enabled, false);
  await scheduled(service);
});

test('sync replaces unavailable managed packs and preserves packs added directly in Picnic', async t => {
  const counts = { milk: 5 };
  const changes = [];
  const { make, dataDir } = await fixture(t, async ({ action, id, query }) => {
    if (action === 'search') {
      assert.equal(query, 'Milch');
      return { products: [
        { id: 'milk', name: 'Milch', size: '1 l', maxCount: 99 },
        { id: 'sold-out', name: 'Milch', size: '1 l', available: false },
        { id: 'alternative', name: 'Bio Milch', size: '1 l', maxCount: 10 }
      ] };
    }
    if (action !== 'cart') {
      changes.push([action, id]);
      counts[id] = (counts[id] || 0) + (action === 'add' ? 1 : -1);
    }
    return { counts: { ...counts }, unavailable: ['milk'] };
  });
  const file = path.join(dataDir, 'picnic.json');
  const config = JSON.parse(await fs.readFile(file, 'utf8'));
  await fs.writeFile(file, JSON.stringify({
    ...config, enabled: false, ledger: { milk: { target: 3, total: 5, owned: 3 } }
  }));
  const service = make();
  await service.start();
  const status = await service.action({ action: 'sync' });
  assert.equal(status.failureCount, 0);
  assert.deepEqual(status.needs, []);
  assert.equal(status.automaticMatches[0].id, 'alternative');
  assert.equal(status.mappings[0].id, 'milk');
  assert.deepEqual(changes, [
    ['add', 'alternative'], ['add', 'alternative'], ['add', 'alternative'],
    ['remove', 'milk'], ['remove', 'milk'], ['remove', 'milk']
  ]);
  assert.deepEqual(counts, { milk: 2, alternative: 3 });
  await scheduled(service);
});

test('an unavailable automatic match stays in the cart for review when no suitable substitute is found', async t => {
  const { make, dataDir } = await fixture(t, async ({ action }) => {
    if (action === 'search') return { products: [
      { id: 'milk', name: 'Milch', size: '1 l' },
      { id: 'oat', name: 'Haferdrink', size: '1 l' }
    ] };
    assert.equal(action, 'cart');
    return { counts: { milk: 3 }, unavailable: ['milk'] };
  });
  const file = path.join(dataDir, 'picnic.json');
  const config = JSON.parse(await fs.readFile(file, 'utf8'));
  await fs.writeFile(file, JSON.stringify({
    ...config, enabled: false, mappings: {},
    automatic: { milch: { id: 'milk', name: 'Milch' } },
    ledger: { milk: { target: 3, total: 3, owned: 3 } }
  }));
  const service = make();
  await service.start();
  const status = await service.action({ action: 'sync' });
  assert.equal(status.failureCount, 0);
  assert.equal(status.needs[0].key, 'milch');
  assert.deepEqual(status.automaticMatches, []);
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.deepEqual(saved.ledger, { milk: { target: 3, total: 3, owned: 3 } });
  await scheduled(service);
});

test('a catalogue stock limit triggers a substitute before the first add', async t => {
  let packs = 0;
  const { make } = await fixture(t, async ({ action, id }) => {
    if (action === 'search') return { products: [
      { id: 'milk', name: 'Milch', size: '1 l', maxCount: packs ? 99 : 0 },
      { id: 'alternative', name: 'Bio Milch', size: '1 l', maxCount: 99 }
    ] };
    if (action !== 'cart') {
      assert.equal(action, 'add');
      assert.equal(id, 'alternative');
      packs++;
    }
    return { counts: { alternative: packs }, unavailable: [] };
  });
  const service = make();
  await service.start();
  await service.action({ action: 'toggle', enabled: false });
  const first = await service.action({ action: 'sync' });
  assert.equal(first.failureCount, 0);
  assert.equal(first.automaticMatches[0].id, 'alternative');
  const second = await service.action({ action: 'sync' });
  assert.equal(second.failureCount, 0);
  assert.equal(second.automaticMatches[0].id, 'alternative');
  assert.equal(packs, 3);
  await scheduled(service);
});
