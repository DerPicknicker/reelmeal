import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { nameKey } from '../public/shared/groups.js';
import { parseNote, scaleNote } from '../public/shared/qty.js';

const bridge = fileURLToPath(new URL('./bridge.py', import.meta.url));
const python = process.env.PICNIC_PYTHON || 'python3';
const fail = code => Object.assign(new Error(code), { code });
const own = (obj, key) => Object.hasOwn(obj, key) ? obj[key] : undefined;
const cartCount = (counts, id) => own(counts, id) || 0;
const empty = () => ({ mappings: {}, ledger: {}, enabled: false });
const safeText = (value, limit = 120) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

function request(payload) {
  return new Promise((resolve, reject) => {
    const child = execFile(python, [bridge], { timeout: 50000, maxBuffer: 128_000 }, (error, stdout) => {
      if (error) return reject(fail(error.code === 'ENOENT' || error.code === 1 ? 'unavailable' : 'remote'));
      try {
        const response = JSON.parse(stdout);
        if (response.error) reject(fail(response.error)); else resolve(response);
      } catch { reject(fail('remote')); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}

function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function createPicnic({ dataDir, plan, loadRecipe, call = request }) {
  const file = path.join(dataDir, 'picnic.json');
  let config = empty(), pending, products = new Map(), queue = Promise.resolve(), timer;
  let problem = '', lastSync = null, needs = [], busy = false;
  const challengeTTL = 5 * 60000;

  async function save(next) {
    await fs.mkdir(dataDir, { recursive: true });
    const temp = file + '.tmp';
    try {
      await fs.writeFile(temp, JSON.stringify(next), { mode: 0o600 });
      await fs.rename(temp, file);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
    config = next;
  }

  function run(job) {
    const result = queue.then(job);
    queue = result.catch(() => {});
    return result;
  }

  const status = () => ({
    connected: Boolean(config.token), enabled: config.enabled, country: config.country || '',
    challenge: Boolean(pending && pending.expires > Date.now() && !pending.account),
    savePending: Boolean(pending?.account && pending.expires > Date.now()), busy, problem, lastSync, needs,
    mappings: Object.entries(config.mappings).map(([key, mapping]) => ({ key, ...mapping }))
  });

  async function picnic(action, extra = {}) {
    if (!config.token) throw fail('auth');
    const result = await call({ action, country: config.country, token: config.token, device: config.device, ...extra });
    if (result.token && result.token !== config.token) await save({ ...config, token: result.token });
    return result;
  }

  async function requirements() {
    const entries = new Map(), recipes = new Map(), currentDate = localDate();
    for (const [date, meal] of Object.entries(plan())) {
      if (date < currentDate || !meal.recipe) continue;
      const ref = `${meal.recipe.kind}/${meal.recipe.id}`;
      if (!recipes.has(ref)) recipes.set(ref, await loadRecipe(meal.recipe).catch(() => { throw fail('recipe'); }));
      const recipe = recipes.get(ref);
      for (const item of recipe?.items || []) {
        if (item.pantry) continue;
        const key = nameKey(item.name), factor = recipe.servings ? meal.servings / recipe.servings : 1;
        const entry = entries.get(key) || { name: item.name, notes: [] };
        entry.notes.push(scaleNote(item.note, factor) || '');
        entries.set(key, entry);
      }
    }
    const wanted = new Map(), blocked = new Set(), missing = [];
    for (const [key, entry] of entries) {
      const match = own(config.mappings, key);
      const review = () => missing.push({ key, name: entry.name, notes: [...new Set(entry.notes)].slice(0, 7) });
      if (!match) { review(); continue; }
      const total = wanted.get(match.id) || { volume: 0, packs: 0, size: match.size, unit: match.unit };
      if (match.unit === 'fixed') {
        total.packs += entry.notes.length * match.size;
      } else {
        const notes = entry.notes.map(parseNote);
        if (notes.some(note => note.others.length || !note.terms.length || note.terms.some(term =>
          (term.unit || 'Stück') !== match.unit || !Number.isFinite(term.amount) || term.amount < 0))) {
          blocked.add(match.id);
          review();
          continue;
        }
        total.volume += notes.flatMap(note => note.terms).reduce((sum, term) => sum + term.amount, 0);
      }
      wanted.set(match.id, total);
    }
    needs = missing;
    const counts = new Map();
    for (const [id, { volume, packs, size }] of wanted) {
      const count = packs + Math.ceil(volume / size - 1e-8);
      if (count > 99) throw fail('limit');
      if (!blocked.has(id)) counts.set(id, count);
    }
    return { counts, blocked };
  }

  async function sync(force = false) {
    if (!config.token || !config.enabled) return;
    busy = true;
    try {
      const { counts, blocked } = await requirements();
      const ids = new Set([...Object.keys(config.ledger), ...counts.keys()]);
      if (!config.journal && !force && ![...ids].some(id =>
        !blocked.has(id) && (own(config.ledger, id)?.target || 0) !== (counts.get(id) || 0))) {
        problem = '';
        return;
      }

      let cart = (await picnic('cart')).counts;
      if (config.journal) {
        const { id, before, owned, delta } = config.journal;
        const actual = cartCount(cart, id);
        // A request may have reached Picnic before its response or the local write failed.
        const applied = delta > 0 ? Math.max(0, Math.min(delta, actual - before)) : Math.min(0, Math.max(delta, actual - before));
        const previous = own(config.ledger, id);
        const ledger = { ...config.ledger, [id]: { total: actual, owned: Math.min(actual, owned + applied),
          target: previous?.target || 0 } };
        if (applied !== 0 || counts.has(id)) ids.add(id);
        await save({ ...config, ledger, journal: null });
      }
      for (const id of ids) {
        if (blocked.has(id)) continue;
        const target = counts.get(id) || 0;
        const prev = own(config.ledger, id) || { target: 0, owned: 0, total: 0 };
        const before = cartCount(cart, id);
        const owned = Math.max(0, Math.min(prev.owned, before - (prev.total - prev.owned)));
        if (!force && prev.target === target && (target !== 0 || !owned)) {
          // Respect external removal, including a checked-out cart.
          if (prev.owned !== owned) {
            await save({ ...config, ledger: { ...config.ledger, [id]: { target, total: before, owned } } });
          }
          continue;
        }
        const delta = target - owned;
        if (delta) {
          await save({ ...config, journal: { id, before, owned, delta } });
          cart = (await picnic(delta > 0 ? 'add' : 'remove', { id, count: Math.abs(delta) })).counts;
          if (cartCount(cart, id) !== before + delta) throw fail('cartChanged');
        }
        const ledger = { ...config.ledger };
        if (target) ledger[id] = { target, total: cartCount(cart, id), owned: target };
        else delete ledger[id];
        await save({ ...config, ledger, journal: null });
      }
      lastSync = new Date().toISOString();
      problem = '';
    } catch (error) {
      problem = error.code === 'ENOENT' ? 'storage' : error.code || 'storage';
    } finally { busy = false; }
  }

  function schedule() {
    if (!config.token) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      run(() => config.enabled ? sync() : requirements().catch(error => { problem = error.code || 'recipe'; }));
    }, 350);
    timer.unref();
  }

  async function connect(account, country) {
    if (config.token && (account.account !== config.account || country !== config.country)) {
      pending = null;
      throw fail('disconnectFirst');
    }
    const same = account.account === config.account && country === config.country;
    await save({ ...(same ? config : empty()), enabled: same && config.enabled,
      country, account: account.account, token: account.token, device: account.device });
    pending = null;
    products = new Map();
    problem = '';
    needs = [];
    await requirements().catch(error => { problem = error.code || 'recipe'; });
    schedule();
  }

  async function action(input) {
    if (input.action === 'login') {
      const country = safeText(input.country, 2).toUpperCase(), email = safeText(input.email, 250);
      const password = typeof input.password === 'string' ? input.password : '';
      if (!['DE', 'NL', 'FR'].includes(country) || !email || !password || password.length > 500) throw fail('invalid');
      pending = null;
      const channel = input.channel === 'EMAIL' ? 'EMAIL' : 'SMS';
      const login = await call({ action: 'login', country, email, password, channel,
        device: country === config.country ? config.device : undefined });
      if (login.challenge && login.token) {
        pending = { country, channel, token: login.token, device: login.device, expires: Date.now() + challengeTTL };
      } else if (login.account) {
        pending = { country, account: login, expires: Date.now() + challengeTTL };
        await connect(login, country);
      } else throw fail('auth');
    } else if (input.action === 'resend') {
      if (!pending || pending.account || pending.expires < Date.now()) throw fail('invalidCode');
      const { country, channel, token, device } = pending;
      const result = await call({ action: 'resend', country, channel, token, device });
      if (!result.challenge) throw fail('remote');
      pending = { ...pending, token: result.token || token, device: result.device || device, expires: Date.now() + challengeTTL };
    } else if (input.action === 'verify') {
      const code = safeText(input.code, 8);
      if (!pending || pending.account || pending.expires < Date.now() || !/^\d{4,8}$/.test(code)) throw fail('invalidCode');
      const { country, token, device } = pending;
      const account = await call({ action: 'verify', country, token, device, code });
      pending = { country, account, expires: Date.now() + challengeTTL };
      await connect(account, country);
    } else if (input.action === 'retrySave') {
      if (!pending?.account || pending.expires < Date.now()) throw fail('auth');
      await connect(pending.account, pending.country);
    } else if (input.action === 'cancel') {
      pending = null;
    } else if (input.action === 'disconnect') {
      await save({ ...config, token: null, enabled: false });
      pending = null;
      products = new Map();
      problem = '';
      lastSync = null;
      needs = [];
    } else if (input.action === 'toggle') {
      if (!config.token || typeof input.enabled !== 'boolean') throw fail('invalid');
      await save({ ...config, enabled: input.enabled });
      problem = '';
      schedule();
    } else if (input.action === 'review') {
      if (config.token) await requirements().catch(error => { problem = error.code || 'recipe'; });
    } else if (input.action === 'search') {
      const query = safeText(input.query);
      if (query.length < 2) throw fail('invalid');
      const result = await picnic('search', { query });
      for (const product of result.products) products.set(product.id, product);
      while (products.size > 100) products.delete(products.keys().next().value);
      return { ...status(), products: result.products };
    } else if (input.action === 'map' || input.action === 'unmap') {
      const key = nameKey(safeText(input.key, 200));
      if (!config.token || !key) throw fail('invalid');
      const mappings = { ...config.mappings };
      if (input.action === 'unmap') delete mappings[key];
      else {
        const product = products.get(input.id), unit = input.unit, size = Number(input.size);
        if (!product || !/^[a-z0-9][\w-]{0,80}$/i.test(product.id) || !['g', 'ml', 'Stück', 'fixed'].includes(unit) ||
            !Number.isInteger(size) || size <= 0 || size > (unit === 'fixed' ? 99 : 100000)) throw fail('invalid');
        if (Object.entries(mappings).some(([other, m]) => other !== key && m.id === product.id && (m.unit !== unit || m.size !== size)))
          throw fail('packageConflict');
        Object.defineProperty(mappings, key, { value: { id: product.id, name: product.name, unit, size }, enumerable: true });
      }
      await save({ ...config, mappings });
      await requirements().catch(error => { problem = error.code || 'recipe'; });
      schedule();
    } else if (input.action === 'sync') {
      if (!config.enabled) throw fail('disabled');
      await sync(true);
    } else throw fail('invalid');
    return status();
  }

  return {
    status,
    schedule,
    action: input => run(() => action(input)),
    async start() {
      try { config = { ...empty(), ...JSON.parse(await fs.readFile(file, 'utf8')) }; }
      catch (error) { if (error.code !== 'ENOENT') { problem = 'storage'; return; } }
      schedule();
      setInterval(schedule, 60000).unref();
    }
  };
}
