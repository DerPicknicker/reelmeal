// Einkaufsliste – kleiner Server für Sync, eigene Artikel und Rezept-Import.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import webpush from 'web-push';
import jpeg from 'jpeg-js';
import { GROUPS, OLD_GROUPS, PANTRY_RE, classify, keywordGroup, nameKey } from './public/shared/groups.js';
import { mergeNotes, scaleNote, addLabel } from './public/shared/qty.js';
import { normalize, applyOp, clean, canSee, canSeeSub } from './public/shared/ops.js';
import { createPicnic } from './picnic/service.js';
import { CALORIE_PROPERTY, CALORIE_PROMPT, recipeCalories, structuredCalories, validateCalories } from './recipe-calories.js';
import { parseSpoken, guessTab } from './public/shared/speech.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'list.json');
const OLLAMA_URL = (process.env.OLLAMA_URL || '').replace(/\/+$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen3.5:4b';
const WHISPER_URL = (process.env.WHISPER_URL || '').replace(/\/+$/, '');          // CPU
const WHISPER_GPU_URL = (process.env.WHISPER_GPU_URL || '').replace(/\/+$/, '');  // GPU (optional)
const STT_PROVIDER = process.env.STT_PROVIDER || 'whisper';
if (!['whisper', 'openai'].includes(STT_PROVIDER)) throw new Error('STT_PROVIDER muss whisper oder openai sein.');
const OPENAI_STT_MODEL = process.env.OPENAI_STT_MODEL || 'gpt-transcribe';
const OPENAI_STT_MAX_BYTES = 25_000_000;
const RECIPES_FILE = path.join(DATA_DIR, 'recipes.json');
const PUSH_FILE = path.join(DATA_DIR, 'push.json');
const PUSH_DELAY = Number(process.env.PUSH_DELAY_SECONDS || 30) * 1000;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:reelmeal@example.com';

// ---------- KI-Anbieter ----------
// Wahl und API-Keys in data/ai.json (in der App unter „Mehr“ änderbar); Umgebungsvariablen sind die Vorgabe.
// Keys verlassen den Server nie – die App sieht nur, ob einer gesetzt ist, und die letzten 4 Zeichen.
const PROVIDERS = {
  ollama: { label: 'Ollama', model: OLLAMA_MODEL },
  claude: { label: 'Claude', model: process.env.CLAUDE_MODEL || 'claude-opus-5-5', envKey: 'ANTHROPIC_API_KEY' },
  openai: { label: 'OpenAI', model: process.env.OPENAI_MODEL || 'gpt-5-mini', envKey: 'OPENAI_API_KEY', url: 'https://api.openai.com/v1' },
  deepseek: { label: 'DeepSeek', model: process.env.DEEPSEEK_MODEL || 'deepseek-flash', envKey: 'DEEPSEEK_API_KEY', url: 'https://api.deepseek.com' }
};
const CLOUD = ['claude', 'openai', 'deepseek'];
const AI_FILE = path.join(DATA_DIR, 'ai.json');
let aiCfg = { provider: 'auto', keys: {}, models: {} };
async function loadAI() {
  try { const c = JSON.parse(await fs.readFile(AI_FILE, 'utf8')); aiCfg = { provider: c.provider || 'auto', keys: c.keys || {}, models: c.models || {} }; } catch {}
}
// Mealie-Zugang: in der App gesetzt (data/mealie.json, Rechte 600) – übersteht jeden Neubau des Containers;
// Umgebungsvariablen MEALIE_URL/MEALIE_TOKEN sind nur die Vorgabe.
const MEALIE_FILE = path.join(DATA_DIR, 'mealie.json');
let mealieCfg = { url: '', token: '' };
async function loadMealie() {
  try { const c = JSON.parse(await fs.readFile(MEALIE_FILE, 'utf8')); mealieCfg = { url: c.url || '', token: c.token || '' }; } catch {}
}
async function saveMealie() {
  const tmp = MEALIE_FILE + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(mealieCfg, null, 2), { mode: 0o600 });
  await fs.rename(tmp, MEALIE_FILE);
}
const mealieUrl = () => (mealieCfg.url || process.env.MEALIE_URL || '').replace(/\/+$/, '');
const mealieToken = () => mealieCfg.token || process.env.MEALIE_TOKEN || '';

async function saveAI() {
  const tmp = AI_FILE + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(aiCfg, null, 2), { mode: 0o600 });
  await fs.rename(tmp, AI_FILE);
}
const envKeyOf = p => (PROVIDERS[p].envKey && process.env[PROVIDERS[p].envKey]) || '';
const keyOf = p => aiCfg.keys[p] || envKeyOf(p);
const sttAvailable = () => STT_PROVIDER === 'openai' ? !!keyOf('openai') : !!(WHISPER_URL || WHISPER_GPU_URL);
function requireTranscription() {
  if (sttAvailable()) return;
  const message = STT_PROVIDER === 'openai'
    ? 'Für die Spracherkennung wird ein OpenAI-API-Key benötigt (Mehr → KI-Anbindung).'
    : 'Keine Spracherkennung eingerichtet (WHISPER_URL).';
  throw Object.assign(new Error(message), { status: 503 });
}
// DeepSeek hat deepseek-chat/-reasoner am 2026-07-24 abgeschaltet; gespeicherte alte Namen auf das Nachfolgemodell lenken
const LEGACY_MODELS = { 'deepseek-chat': 'deepseek-flash', 'deepseek-reasoner': 'deepseek-flash' };
const modelOf = p => { const m = aiCfg.models[p] || PROVIDERS[p].model; return LEGACY_MODELS[m] || m; };
const usable = p => (p === 'ollama' ? !!OLLAMA_URL : !!keyOf(p));
// aktiver Anbieter als { provider, key, model } oder null
function aiConfig() {
  let p = aiCfg.provider;
  if (p === 'auto') p = ['ollama', ...CLOUD].find(usable);
  if (!p || !PROVIDERS[p] || !usable(p)) return null;
  return { provider: p, key: keyOf(p), model: modelOf(p) };
}
const aiLabel = (c = aiConfig()) => (c ? `${PROVIDERS[c.provider].label} (${c.model})` : null);
const cloudAI = () => CLOUD.includes(aiConfig()?.provider); // starke Modelle: ihren Abteilungen/Vorrat-Angaben trauen

// ---------- Speicher ----------
let state = normalize({});

function newId() { return crypto.randomBytes(6).toString('hex'); }
const ctx = viewer => ({ now: Date.now(), newId, viewer });

// Alte Abteilungen auf die neue Feinaufteilung umstellen
function migrateGroup(tab, group, name) {
  if (GROUPS[tab]?.includes(group)) return group;
  if (Object.hasOwn(OLD_GROUPS, group)) return keywordGroup(name, tab) || OLD_GROUPS[group] || 'Nudeln, Reis & Konserven';
  return keywordGroup(name, tab) || 'Sonstiges';
}

async function loadState() {
  let fresh = false;
  try {
    state = JSON.parse(await fs.readFile(DATA_FILE, 'utf8'));
  } catch {
    const seed = JSON.parse(await fs.readFile(path.join(__dirname, 'seed.json'), 'utf8'));
    state = { version: 1, items: seed.map(([tab, group, name, note]) => ({ id: newId(), tab, group, name, note: note || '', checked: false })) };
    fresh = true;
  }
  normalize(state);
  let migrated = fresh;
  for (const it of state.items) {
    const g = migrateGroup(it.tab, it.group, it.name);
    if (g !== it.group) { it.group = g; migrated = true; }
    const k = nameKey(it.name);
    if (!state.history[k]) { state.history[k] = { name: it.name, tab: it.tab, group: it.group, count: 1, last: Date.now() }; migrated = true; }
  }
  if (migrated) { state.version++; await saveState(); }
}

let saving = Promise.resolve();
function saveState() {
  saving = saving.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(state, null, 1));
    await fs.rename(tmp, DATA_FILE);
  }).catch(e => console.error('Speichern fehlgeschlagen:', e));
  return saving;
}

// ---------- Sicherungen ----------
// Stündlich (nur wenn sich etwas geändert hat), beim Start und direkt vor „Erledigte löschen“;
// aufbewahrt BACKUP_KEEP_DAYS Tage in data/backups/.
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const BACKUP_DAYS = Number(process.env.BACKUP_KEEP_DAYS || 7);
let backedUpVersion = -1;
async function backup(reason = '') {
  if (!reason && state.version === backedUpVersion) return;
  await saving;
  await fs.mkdir(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
  await fs.writeFile(path.join(BACKUP_DIR, `list-${stamp}${reason ? '-' + reason : ''}.json`), JSON.stringify(state));
  if (!reason || reason === 'start') await fs.copyFile(RECIPES_FILE, path.join(BACKUP_DIR, `recipes-${stamp}.json`)).catch(() => {});
  backedUpVersion = state.version;
  const cutoff = Date.now() - BACKUP_DAYS * 864e5;
  for (const f of await fs.readdir(BACKUP_DIR)) {
    const st = await fs.stat(path.join(BACKUP_DIR, f)).catch(() => null);
    if (st && st.mtimeMs < cutoff) await fs.rm(path.join(BACKUP_DIR, f)).catch(() => {});
  }
}

// ---------- Geräte ----------
// Ohne Anmeldung: Jedes Gerät hat eine ID und einen geheimen Schlüssel. Beim ersten Kontakt wird der Schlüssel
// (als Hash) an die ID gebunden; private Unterlisten bekommt nur, wer den passenden Schlüssel mitschickt.
const DEVICES_FILE = path.join(DATA_DIR, 'devices.json');
let deviceKeys = {};
async function loadDeviceKeys() { try { deviceKeys = JSON.parse(await fs.readFile(DEVICES_FILE, 'utf8')); } catch {} }
let savingKeys = Promise.resolve();
function saveDeviceKeys() {
  savingKeys = savingKeys.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DEVICES_FILE + '.tmp', JSON.stringify(deviceKeys), { mode: 0o600 });
    await fs.rename(DEVICES_FILE + '.tmp', DEVICES_FILE);
  }).catch(e => console.error('Geräte speichern fehlgeschlagen:', e));
}
function viewerOf(req) {
  const c = /(?:^|;\s*)rmdev=([\w-]{8,64})\.([\w-]{24,128})(?:;|$)/.exec(req.headers.cookie || ''); // Live-Kanal
  const id = String(req.headers['x-device'] || c?.[1] || '');
  const key = String(req.headers['x-device-key'] || c?.[2] || '');
  if (!/^[\w-]{8,64}$/.test(id) || !/^[\w-]{24,128}$/.test(key)) return null;
  const h = crypto.createHash('sha256').update(key).digest();
  const known = deviceKeys[id];
  if (!known) { deviceKeys[id] = h.toString('hex'); saveDeviceKeys(); return id; }
  return crypto.timingSafeEqual(Buffer.from(known, 'hex'), h) ? id : null;
}
// Was ein Gerät sehen darf: alles außer fremden privaten Unterlisten
function viewFor(viewer) {
  const subs = state.sublists.filter(l => canSeeSub(l, viewer));
  if (subs.length === state.sublists.length) return state;
  const ok = new Set(subs.map(l => l.id));
  return { ...state, sublists: subs, items: state.items.filter(i => !i.sub || ok.has(i.sub)) };
}

// ---------- Live-Updates (Server-Sent Events) ----------
const clients = new Map(); // Antwort → Gerät
function broadcast() {
  const msgs = new Map();
  for (const [res, viewer] of clients) {
    if (!msgs.has(viewer)) msgs.set(viewer, `data: ${JSON.stringify(viewFor(viewer))}\n\n`);
    res.write(msgs.get(viewer));
  }
}
setInterval(() => { for (const res of clients.keys()) res.write(': ping\n\n'); }, 25000);

// ---------- Rezept-Import ----------
const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Name des Rezepts' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Kurzer Artikelname, wie man ihn im Supermarkt sucht, z. B. "Rote Linsen"' },
          note: { type: 'string', description: 'Menge laut Rezept, z. B. "250 g" oder "2 Stück"; leer wenn unbekannt' },
          group: { type: 'string', enum: GROUPS.lebensmittel },
          pantry: { type: 'boolean', description: 'true für Grundzutaten, die man meist zu Hause hat (Salz, Pfeffer, Öl, Wasser, Zucker, Mehl)' }
        },
        required: ['name', 'note', 'group', 'pantry'],
        additionalProperties: false
      }
    }
  },
  required: ['title', 'items'],
  additionalProperties: false
};

const SYSTEM = `Du wandelst Rezepte in Einkaufslisten-Einträge um (Deutsch).
Ein Eintrag pro Zutat. Gleiche Zutaten zusammenfassen und Mengen addieren.
Artikelnamen kurz halten (ohne Mengen, ohne Zubereitungshinweise wie "gehackt").
Ordne jede Zutat der passenden Supermarkt-Abteilung zu.
Wenn auf dem Bild oder im Text kein Rezept zu erkennen ist, gib eine leere items-Liste zurück.`;

// content: Liste aus {type:'text', text} und {type:'image', source:{data}}
async function askAI(content, schema = ITEM_SCHEMA, system = SYSTEM, cfg = aiConfig()) {
  if (!cfg) throw new Error('Keine KI-Anbindung eingerichtet (Mehr → KI-Anbindung).');
  if (cfg.provider === 'ollama') return askOllama(content, schema, system);
  if (cfg.provider === 'claude') return askClaude(content, schema, system, cfg);
  return askOpenAICompatible(content, schema, system, cfg);
}

async function askOllama(content, schema, system) {
  const text = content.filter(c => c.type === 'text').map(c => c.text).join('\n\n');
  const images = content.filter(c => c.type === 'image').map(c => c.source.data);
  let res;
  try {
    res = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(Number(process.env.OLLAMA_TIMEOUT_MS || 180000)),
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        think: false,
        format: schema,
        options: { temperature: 0, num_ctx: Number(process.env.OLLAMA_NUM_CTX || 8192) },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: text, ...(images.length ? { images } : {}) }
        ]
      })
    });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'Die KI hat zu lange gebraucht.' : 'KI-Server (Ollama) nicht erreichbar.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Ollama-Fehler: ${body.error || res.status}`);
  try { return JSON.parse(body.message?.content || ''); } catch { throw new Error('Die KI hat keine gültige Antwort geliefert.'); }
}

let claudeClient = null, claudeKey = '';
async function askClaude(content, schema, system, cfg) {
  if (cfg.key !== claudeKey) { claudeClient = new Anthropic({ apiKey: cfg.key }); claudeKey = cfg.key; }
  const msg = await claudeClient.beta.messages.create({
    model: cfg.model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content }]
  });
  if (msg.stop_reason === 'refusal') throw new Error('Die KI hat die Anfrage abgelehnt.');
  if (msg.stop_reason === 'max_tokens') throw new Error('Antwort der KI war zu lang.');
  const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return JSON.parse(text);
}

// OpenAI und DeepSeek (gleiche Chat-Completions-Schnittstelle)
async function askOpenAICompatible(content, schema, system, cfg) {
  const info = PROVIDERS[cfg.provider], deepseek = cfg.provider === 'deepseek';
  const images = content.filter(c => c.type === 'image');
  if (deepseek && images.length) throw Object.assign(new Error('DeepSeek kann keine Bilder lesen – für Screenshots Claude, OpenAI oder Ollama wählen.'), { status: 400 });
  const user = content.map(c => c.type === 'image'
    ? { type: 'image_url', image_url: { url: `data:${c.source.media_type};base64,${c.source.data}` } }
    : { type: 'text', text: c.text });
  const body = {
    model: cfg.model,
    messages: [
      // DeepSeek kennt nur freies JSON – das Schema steht deshalb im Prompt
      { role: 'system', content: deepseek ? `${system}\n\nAntworte ausschließlich mit einem JSON-Objekt nach diesem JSON-Schema:\n${JSON.stringify(schema)}` : system },
      { role: 'user', content: deepseek ? user.map(u => u.text).join('\n\n') : user }
    ],
    response_format: deepseek ? { type: 'json_object' } : { type: 'json_schema', json_schema: { name: 'antwort', strict: true, schema } },
    // deepseek-flash denkt standardmäßig – für JSON-Auslesen unnötig langsam und teuer
    ...(deepseek ? { max_tokens: 8000, thinking: { type: 'disabled' } } : { max_completion_tokens: 16000 }),
    ...(/^(gpt-5|o\d)/.test(cfg.model) ? { reasoning_effort: 'low' } : {})
  };
  let res;
  try {
    res = await fetch(`${info.url}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(Number(process.env.AI_TIMEOUT_MS || 180000))
    });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'Die KI hat zu lange gebraucht.' : `${info.label} nicht erreichbar.`);
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = String(out.error?.message || '').slice(0, 200);
    throw new Error(res.status === 401 ? `${info.label}: API-Key ungültig.`
      : res.status === 402 ? `${info.label}: Guthaben aufgebraucht.`
      : res.status === 429 ? `${info.label} ist ausgelastet oder das Limit ist erreicht${detail ? ` (${detail})` : ''}.`
      : `${info.label}-Fehler ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const choice = out.choices?.[0];
  if (choice?.message?.refusal) throw new Error('Die KI hat die Anfrage abgelehnt.');
  if (choice?.finish_reason === 'length') throw new Error('Antwort der KI war zu lang.');
  try { return JSON.parse(choice?.message?.content || ''); } catch { throw new Error('Die KI hat keine gültige Antwort geliefert.'); }
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const l = ip.toLowerCase();
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
}

// Abruf fremder Adressen: nur http(s), keine lokalen Ziele – auch nicht über Weiterleitungen
async function guardedFetch(url, headers = {}) {
  let u;
  try { u = new URL(url); } catch { throw new Error('Ungültiger Link.'); }
  for (let hop = 0; hop < 5; hop++) {
    if (!/^https?:$/.test(u.protocol)) throw new Error('Nur http/https-Links.');
    const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => []);
    if (!addrs.length) throw new Error('Seite nicht gefunden.');
    if (addrs.some(a => isPrivateIp(a.address))) throw new Error('Lokale Adressen sind nicht erlaubt.');
    const res = await fetch(u, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: { 'user-agent': 'Mozilla/5.0 (Einkaufsliste Rezept-Import)', 'accept-language': 'de,en;q=0.8', ...headers }
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location'), u); continue; }
    return res;
  }
  throw new Error('Zu viele Weiterleitungen.');
}

// REWE kann den normalen HTTP-Client mit einer Browser-Prüfung abweisen.
async function retryRewePage(res) {
  const url = new URL(res.url);
  if (url.origin !== 'https://www.rewe.de' || !/^\/rezepte\/[a-z\d-]+\/?$/.test(url.pathname)) return null;

  await res.body?.cancel();
  const script = `
import sys
from curl_cffi import requests

with requests.Session(impersonate="chrome") as session, session.stream("GET", sys.argv[1], allow_redirects=False, timeout=10) as response:
    if response.status_code != 200:
        sys.exit(1)
    remaining = 3_000_000
    for chunk in response.iter_content():
        sys.stdout.buffer.write(chunk[:remaining])
        remaining -= len(chunk)
        if remaining <= 0:
            break
`;
  const python = process.env.REWE_FETCH_PYTHON || 'python3';
  return new Promise(resolve => {
    execFile(python, ['-c', script, url.origin + url.pathname], { timeout: 12_000, maxBuffer: 3_000_000 },
      (error, html) => resolve(error ? null : html));
  });
}

async function fetchPage(url) {
  const res = await guardedFetch(url);
  if (res.status === 403 && res.headers.get('cf-mitigated') === 'challenge') {
    const html = await retryRewePage(res);
    if (html) return html;
  }
  if (!res.ok) throw new Error(`Seite antwortet mit Fehler ${res.status}.`);
  const buf = await res.arrayBuffer();
  return new TextDecoder().decode(buf.slice(0, 3_000_000));
}

function findRecipeJsonLd(html) {
  const out = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    const t = node['@type'];
    if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) out.push(node);
    if (node['@graph']) walk(node['@graph']);
    if (node.mainEntity) walk(node.mainEntity);
  };
  while ((m = re.exec(html))) { try { walk(JSON.parse(m[1])); } catch {} }
  const r = out.find(x => Array.isArray(x.recipeIngredient) && x.recipeIngredient.length);
  return r ? { title: clean(r.name, 200), servings: parseServings(r.recipeYield), ingredients: r.recipeIngredient.map(s => clean(s, 200)).filter(Boolean), steps: parseSteps(r.recipeInstructions), image: ldImage(r.image), calories: structuredCalories(r.nutrition, r.recipeYield) } : null;
}

// recipeInstructions: Text, Liste aus Texten, HowToStep oder HowToSection mit itemListElement
function parseSteps(ins) {
  const out = [];
  const walk = x => {
    if (!x) return;
    if (typeof x === 'string') return x.split(/\n+/).forEach(t => out.push(t));
    if (Array.isArray(x)) return x.forEach(walk);
    if (x.itemListElement) return walk(x.itemListElement);
    walk(x.text || x.name);
  };
  walk(ins);
  return out.map(t => clean(htmlToText(String(t)), 500)).filter(t => t.length > 2).slice(0, 40);
}

function parseServings(y) {
  const m = /\d+/.exec(Array.isArray(y) ? y.join(' ') : String(y ?? ''));
  return m ? Number(m[0]) : null;
}

function htmlToText(html) {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Einfache Zerlegung "300 g Mehl" -> Name "Mehl", Notiz "300 g" (nur ohne KI)
const UNIT = '(?:kg|g|mg|l|ml|cl|dl|EL|TL|Msp\\.?|Pck\\.?|Päckchen|Prise[n]?|Stück|Stk\\.?|Dose[n]?|Bund|Zehe(?:\\(n\\)|n)?|Becher|Tasse[n]?|Scheibe(?:\\(n\\)|n)?|Handvoll|Glas|Flasche[n]?|Packung(?:en)?|cm)';
const QTY_RE = new RegExp(`^((?:ca\\.\\s*)?[\\d½¼¾⅓⅔.,/\\s–-]+\\s*(?:${UNIT}\\b\\.?)?)\\s*(.+)$`, 'i');
function splitIngredient(s) {
  const m = QTY_RE.exec(s);
  const name = (m ? m[2] : s)
    .replace(/^[,\s]*((gestr|gehäuft|evtl|ggf|etwas|n\.\s*b)\.?[,\s]+)*/i, '')
    .replace(/,.*$/, '').replace(/\s*\(.*?\)\s*/g, ' ').trim() || s;
  return { name: name.charAt(0).toUpperCase() + name.slice(1), note: m ? m[1].trim() : '', group: 'Sonstiges', pantry: PANTRY_RE.test(name) };
}

// trustModel: Abteilung/Vorrat aus der Quelle übernehmen, wenn Stichworte nichts finden (Claude, gespeicherte Rezepte)
function tidy(result, trustModel) {
  const items = (Array.isArray(result?.items) ? result.items : []).map(it => {
    const name = clean(it.name);
    return {
      name,
      note: clean(it.note, 200),
      group: classify(name, state.history) || (trustModel && GROUPS.lebensmittel.includes(it.group) ? it.group : 'Sonstiges'),
      pantry: trustModel ? !!it.pantry : PANTRY_RE.test(name)
    };
  }).filter(it => it.name);
  // gleiche Zutaten zusammenfassen und Mengen addieren
  const merged = new Map();
  for (const it of items) {
    const prev = merged.get(nameKey(it.name));
    if (!prev) merged.set(nameKey(it.name), it);
    else prev.note = mergeNotes(prev.note, it.note);
  }
  const servings = Number(result?.servings);
  return { title: clean(result?.title, 200), servings: servings > 0 && servings < 100 ? servings : null, items: [...merged.values()] };
}

const RECIPE_ITEM_SCHEMA = {
  ...ITEM_SCHEMA,
  properties: { ...ITEM_SCHEMA.properties, calories: CALORIE_PROPERTY },
  required: [...ITEM_SCHEMA.required, 'calories']
};
const CALORIE_ONLY_SCHEMA = {
  type: 'object', properties: { calories: CALORIE_PROPERTY },
  required: ['calories'], additionalProperties: false
};

async function importFromUrl(url) {
  const html = await fetchPage(url);
  const ld = findRecipeJsonLd(html);
  const pageText = htmlToText(html).slice(0, cloudAI() ? 60000 : 15000);
  const sources = [['text', pageText], ...((ld?.steps || []).map(step => ['text', step]))];
  const structured = ld?.calories || null;
  const evidence = structured ? `\nVeröffentlichte Nährwertangabe: ${structured.quote}` : '';
  const fallback = recipeCalories(null, sources, structured);
  // Strukturierte Rezeptdaten direkt auswerten; nur Cloud-KI nutzt die alternative Zutatenverarbeitung.
  if (ld && !cloudAI()) {
    let calories = fallback;
    if (fallback && aiConfig()) {
      const out = await askAI([{ type: 'text', text: `Rezept: ${ld.title}${evidence}\n\n${pageText}` }],
        CALORIE_ONLY_SCHEMA, CALORIE_PROMPT).catch(() => null);
      calories = recipeCalories(out?.calories, sources, structured);
    }
    return { ...tidy({ title: ld.title, servings: ld.servings, items: ld.ingredients.map(splitIngredient) }, false),
      steps: ld.steps, ...(calories ? { calories } : {}), ...await photo(pageImage(html, ld, url)) };
  }
  if (!aiConfig()) throw new Error('Kein Rezept auf der Seite gefunden (für andere Seiten wird eine KI-Anbindung benötigt).');
  const img = photo(pageImage(html, ld, url));
  const source = ld
    ? `Rezept "${ld.title}" – Zutaten:\n${ld.ingredients.join('\n')}${evidence}\n\nSeitentext (nur für eine Kalorienangabe, keine Zutaten daraus übernehmen):\n${pageText.slice(0, 15000)}`
    : `Text einer Rezeptseite (${url}):\n\n${pageText}`;
  const out = await askAI([{ type: 'text', text: source }], RECIPE_ITEM_SCHEMA, SYSTEM + CALORIE_PROMPT);
  const calories = recipeCalories(out.calories, sources, structured);
  return { ...tidy(out, cloudAI()), servings: ld?.servings || null, steps: ld?.steps || [], ...(calories ? { calories } : {}), ...await img };
}

// ---------- Rezeptfotos ----------
// Liegen in data/images, Name = Hash des Inhalts. JPEGs werden auf max. 1280 px verkleinert und bekommen ein
// quadratisches Vorschaubild (…-t.jpg) für die Bibliothek; andere Formate werden unverändert abgelegt.
const IMG_DIR = path.join(DATA_DIR, 'images');
const IMG_MAX = 1280, IMG_THUMB = 160, IMG_BYTES = 8_000_000;
const IMG_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
const exists = f => fs.access(f).then(() => true, () => false);

function sniffImage(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('latin1', 4, 8) === 'ftyp' && /^avi[fs]$/.test(b.toString('latin1', 8, 12))) return 'avif';
  return null;
}
// Ausschnitt (sx, sy, sw, sh) auf w×h bringen – Mittelwert über die Quellpixel, gut zum Verkleinern
function resample(src, sx, sy, sw, sh, w, h) {
  const out = Buffer.alloc(w * h * 4), d = src.data, W = src.width;
  for (let y = 0; y < h; y++) {
    const y0 = sy + Math.floor(y * sh / h), y1 = Math.max(y0 + 1, sy + Math.floor((y + 1) * sh / h));
    for (let x = 0; x < w; x++) {
      const x0 = sx + Math.floor(x * sw / w), x1 = Math.max(x0 + 1, sx + Math.floor((x + 1) * sw / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let i = (yy * W + x0) * 4, e = (yy * W + x1) * 4; i < e; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}
// portrait: Hochkant-Video mit Querformat-Vorschau (YouTube Shorts: links/rechts unscharfe Ränder) → Mitte ausschneiden
async function storeImage(buf, { portrait = false } = {}) {
  const ext = sniffImage(buf);
  if (!ext) return null;
  await fs.mkdir(IMG_DIR, { recursive: true });
  const hash = crypto.createHash('sha256').update(buf).update(portrait ? 'p' : '').digest('hex').slice(0, 16);
  const main = `${hash}.${ext}`, thumb = `${hash}-t.jpg`, now = new Date();
  if (await exists(path.join(IMG_DIR, main))) { // schon da – nur „frisch“ halten fürs Aufräumen
    await fs.utimes(path.join(IMG_DIR, main), now, now).catch(() => {});
    const t = await exists(path.join(IMG_DIR, thumb));
    if (t) await fs.utimes(path.join(IMG_DIR, thumb), now, now).catch(() => {});
    return { image: `/img/${main}`, thumb: t ? `/img/${thumb}` : null };
  }
  if (ext !== 'jpg') { await fs.writeFile(path.join(IMG_DIR, main), buf); return { image: `/img/${main}`, thumb: null }; }
  let px;
  try { px = jpeg.decode(buf, { useTArray: true, maxResolutionInMP: 50, maxMemoryUsageInMB: 400 }); }
  catch { await fs.writeFile(path.join(IMG_DIR, main), buf); return { image: `/img/${main}`, thumb: null }; }
  let sx = 0, sw = px.width;
  if (portrait && px.width > px.height * 1.2) { sw = Math.round(px.height * 9 / 16); sx = Math.round((px.width - sw) / 2); }
  const scale = Math.min(1, IMG_MAX / Math.max(sw, px.height));
  if (sx || scale < 1) {
    const out = resample(px, sx, 0, sw, px.height, Math.round(sw * scale), Math.round(px.height * scale));
    await fs.writeFile(path.join(IMG_DIR, main), jpeg.encode(out, 82).data);
  } else await fs.writeFile(path.join(IMG_DIR, main), buf);
  const side = Math.min(sw, px.height); // Vorschaubild: Quadrat aus der Mitte
  const t = resample(px, sx + Math.round((sw - side) / 2), Math.round((px.height - side) / 2), side, side, Math.min(IMG_THUMB, side), Math.min(IMG_THUMB, side));
  await fs.writeFile(path.join(IMG_DIR, thumb), jpeg.encode(t, 80).data);
  return { image: `/img/${main}`, thumb: `/img/${thumb}` };
}
async function readLimited(res, max) {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > max) throw new Error('Bild zu groß');
  const chunks = []; let n = 0;
  for await (const c of res.body) { n += c.length; if (n > max) throw new Error('Bild zu groß'); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function fetchImage(url, opt) {
  const res = await guardedFetch(url, { accept: 'image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8' });
  if (!res.ok) throw new Error(`Bild: Fehler ${res.status}`);
  return storeImage(await readLimited(res, IMG_BYTES), opt);
}
// Foto holen, Fehler nur protokollieren – ein Rezept ohne Bild ist kein Fehler
function photo(url, opt) {
  if (!url) return Promise.resolve({});
  return fetchImage(url, opt).then(r => r || {}, e => { console.error('Rezeptfoto:', e.message, '–', url.slice(0, 120)); return {}; });
}
function ldImage(img) {
  if (!img) return null;
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return ldImage(img[0]);
  return typeof img.url === 'string' ? img.url : typeof img.contentUrl === 'string' ? img.contentUrl : null;
}
function metaContent(html, prop) {
  const tag = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i').exec(html)?.[0];
  const v = tag && /content=["']([^"']+)["']/i.exec(tag)?.[1];
  return v ? v.replace(/&amp;/g, '&') : null;
}
function pageImage(html, ld, base) {
  const u = ld?.image || metaContent(html, 'og:image') || metaContent(html, 'twitter:image');
  try { return u ? new URL(u, base).href : null; } catch { return null; }
}
// Video-Vorschaubilder: das kleinste mit mind. 600 px Breite, sonst das, was yt-dlp für das beste hält
function pickThumb(info) {
  const list = (info.thumbnails || []).filter(x => /^https?:/.test(x.url || ''));
  const area = x => x.width * (x.height || x.width);
  const big = list.filter(x => x.width >= 600).sort((a, b) => area(a) - area(b));
  return big[0]?.url || info.thumbnail || list.at(-1)?.url || null;
}
const isPortraitVideo = info => { const f = [info, ...(info.formats || [])].find(x => x.width && x.height); return !!f && f.height > f.width * 1.2; };

// Für ältere gemerkte Rezepte einmalig das Foto nachladen (Video: nur die Metadaten, kein Download)
async function photoForSource(source) {
  if (isVideoUrl(source)) {
    const args = ['--skip-download', '--no-playlist', '--no-warnings', '--no-cache-dir', '-J', '--js-runtimes', 'node'];
    if (await exists(COOKIES_FILE)) args.push('--cookies', COOKIES_FILE);
    const info = JSON.parse(await ytdlp([...args, '--', source], 90000, 40_000_000));
    const u = pickThumb(info);
    return u ? (await fetchImage(u, { portrait: isPortraitVideo(info) })) : null;
  }
  const html = await fetchPage(source);
  const u = pageImage(html, findRecipeJsonLd(html), source);
  return u ? fetchImage(u) : null;
}
async function backfillPhotos() {
  let n = 0, done = 0;
  for (const r of recipes) {
    if (r.image !== undefined || !/^https?:\/\//i.test(r.source || '')) continue;
    if (n++) await new Promise(ok => setTimeout(ok, 15000)); // Instagram sperrt bei schnellen anonymen Abrufen
    try { Object.assign(r, (await photoForSource(r.source)) || { image: null }); done++; }
    catch (e) { console.error('Foto nachladen:', r.title, '–', (e.stderr || e.message || '').trim().split('\n').pop()); }
  }
  if (done) { await saveRecipes(); console.log(`Rezeptfotos nachgeladen: ${done} von ${n}`); }
}
// Bilder, die kein gemerktes Rezept mehr braucht (Import ohne Speichern, gelöscht), nach 2 Tagen entfernen
async function cleanImages() {
  const used = new Set(recipes.flatMap(r => [r.image, r.thumb, ...(r.frames || []).map(frame => frame.image)]).filter(Boolean).map(p => path.basename(p)));
  const cutoff = Date.now() - 2 * 864e5;
  for (const f of await fs.readdir(IMG_DIR).catch(() => [])) {
    if (used.has(f)) continue;
    const st = await fs.stat(path.join(IMG_DIR, f)).catch(() => null);
    if (st && st.mtimeMs < cutoff) await fs.rm(path.join(IMG_DIR, f)).catch(() => {});
  }
}
// Bild aus dem Rezept-Blatt übernehmen: eigenes (/img/…) prüfen, Mealie-Bild kopieren
async function recipePhoto(img) {
  if (typeof img !== 'string') return null;
  let m = /^\/img\/([a-f0-9]{16}\.(?:jpg|png|webp|gif|avif))$/.exec(img);
  if (m) {
    if (!(await exists(path.join(IMG_DIR, m[1])))) return null;
    const t = m[1].replace(/\.\w+$/, '-t.jpg');
    return { image: img, thumb: (await exists(path.join(IMG_DIR, t))) ? `/img/${t}` : null };
  }
  m = /^\/img\/mealie\/([0-9a-f-]{36})\//.exec(img);
  if (m && mealieUrl()) {
    const buf = await mealieImage(m[1], 'original').catch(() => null);
    return buf ? storeImage(buf) : null;
  }
  return null;
}

async function importFromImage(dataUrl) {
  if (!aiConfig()) throw new Error('Für den Screenshot-Import wird eine KI-Anbindung benötigt (Mehr → KI-Anbindung).');
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/s.exec(dataUrl || '');
  if (!m) throw new Error('Bild konnte nicht gelesen werden (PNG, JPEG, WebP oder GIF).');
  const out = await askAI([
    { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } },
    { type: 'text', text: 'Lies das Rezept auf diesem Screenshot und erstelle daraus die Einkaufsliste.' }
  ], RECIPE_ITEM_SCHEMA, SYSTEM + CALORIE_PROMPT);
  const calories = recipeCalories(out.calories, [], null, true);
  return { ...tidy(out, cloudAI()), ...(calories ? { calories } : {}) };
}

// ---------- Rezept aus Kurzvideo (YouTube Shorts, Instagram Reels, TikTok) ----------
// yt-dlp lädt nur die Tonspur (bzw. das kleinste Video), die Spracherkennung verschriftet, die KI macht aus
// Beschreibung + Mitschrift Zutaten und Zubereitung.
const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';
const COOKIES_FILE = path.join(DATA_DIR, 'cookies.txt'); // optional, z. B. für Instagram (Netscape-Format)
const VIDEO_MAX_S = Number(process.env.VIDEO_MAX_SECONDS || 900);
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|facebook\.com|fb\.watch)$/i;
function isVideoUrl(s) {
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && VIDEO_HOSTS.test(u.hostname); } catch { return false; }
}

function ytdlp(args, timeout, maxBuffer = 4_000_000) {
  return new Promise((resolve, reject) => execFile(YTDLP, args, { timeout, maxBuffer }, (err, stdout, stderr) => {
    if (err) return reject(Object.assign(err, { stderr: String(stderr || '') }));
    resolve(String(stdout || ''));
  }));
}
function videoError(e) {
  const t = e.stderr || e.message || '';
  console.error('yt-dlp:', t.trim().split('\n').slice(-3).join(' | '));
  if (e.code === 'ENOENT') return 'Video-Import ist nicht installiert (yt-dlp fehlt).';
  if (e.killed) return 'Das Video zu laden hat zu lange gedauert.';
  if (/login|log in|sign in|cookies|rate.?limit|not available.*account/i.test(t))
    return 'Die Plattform verlangt eine Anmeldung für dieses Video (für Instagram hilft oft eine cookies.txt, siehe README).';
  if (/private|unavailable|not available|removed|404/i.test(t)) return 'Video nicht gefunden oder nicht öffentlich.';
  if (/unsupported url/i.test(t)) return 'Unter diesem Link ist kein Video.';
  return 'Video konnte nicht geladen werden.';
}

const VIDEO_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Name des Gerichts auf Deutsch' },
    servings: { type: 'integer', description: 'Portionen laut Video, 0 wenn nicht genannt' },
    // Schritte zuerst: wer die Zubereitung schon aufgeschrieben hat, vergisst bei den Zutaten weniger
    steps: { type: 'array', items: { type: 'string' }, description: 'Zubereitung in kurzen Schritten auf Deutsch' },
    items: ITEM_SCHEMA.properties.items,
    calories: CALORIE_PROPERTY
  },
  required: ['title', 'servings', 'steps', 'items', 'calories'],
  additionalProperties: false
};
const VIDEO_SYSTEM = `Du bekommst Titel, Beschreibung und die automatische Mitschrift eines kurzen Kochvideos (oft Deutsch, evtl. andere Sprache).
Erstelle daraus das Rezept auf Deutsch: Titel, Zutaten als Einkaufslisten-Einträge und die Zubereitung in kurzen Schritten.
Ein Eintrag pro Zutat, Artikelnamen kurz (ohne Mengen und Zubereitungshinweise), passende Supermarkt-Abteilung.
Jede Zutat, die in der Zubereitung vorkommt, gehört auch in items (Grundzutaten wie Salz, Öl, Wasser mit pantry=true).
Mengen aus der Beschreibung haben Vorrang vor der Mitschrift; ist keine Menge genannt, bleibt note leer – nichts erfinden.
Die Mitschrift kann Hörfehler enthalten: offensichtliche Fehler sinnvoll korrigieren.
Werbung, Links, Hashtags, Rabattcodes und Kanal-Hinweise ignorieren.
Ist kein Rezept erkennbar, gib leere items und steps zurück.`;

// Ohne KI: Zutatenzeilen aus der Beschreibung ("200 g Mehl", "- 2 Eier")
function ingredientsFromText(text) {
  return String(text || '').split('\n')
    .map(l => l.replace(/^[\s•·*▪️✅➡️👉🔸🔹\-–]+/u, '').trim())
    .filter(l => l.length < 80 && /^(ca\.\s*)?[\d½¼¾⅓⅔]/.test(l) && !/https?:|#/.test(l))
    .map(splitIngredient);
}

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || (path.isAbsolute(FFMPEG) ? path.join(path.dirname(FFMPEG), 'ffprobe') : 'ffprobe');
const FRAME_SCHEMA = {
  type: 'object',
  properties: { matches: { type: 'array', items: {
    type: 'object',
    properties: { step: { type: 'integer' }, frame: { type: 'integer' } },
    required: ['step', 'frame'], additionalProperties: false
  } } },
  required: ['matches'], additionalProperties: false
};
const FRAME_SYSTEM = 'You match cooking video stills to recipe steps. Pick at most four distinct images, with at most one image per step. Match observable preparation actions or results. Skip titles, faces, ads, duplicate views and steps without a clear match. Use the supplied step and image numbers.';

function runFfmpeg(args, timeout = 12000) {
  return new Promise((resolve, reject) => execFile(FFMPEG, args, { timeout, maxBuffer: 128_000 }, error =>
    error ? reject(error) : resolve()));
}

function probeDuration(mediaPath, timeout = 5000) {
  return new Promise(resolve => execFile(FFPROBE, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', mediaPath
  ], { timeout, maxBuffer: 64_000 }, (error, stdout) => {
    const value = Number(String(stdout || '').trim());
    resolve(!error && Number.isFinite(value) && value > 0 ? value : NaN);
  }));
}

async function videoFrames({ url, file, info, dir, steps, cfg, progress }) {
  // DeepSeek liest keine Bilder: dafür springt Ollama ein, wenn es eingerichtet ist
  if (cfg?.provider === 'deepseek') cfg = usable('ollama') ? { provider: 'ollama', key: '', model: modelOf('ollama') } : null;
  if (!cfg || process.env.VIDEO_STEP_IMAGES === 'off' || !steps.length) return [];
  let duration = Number(info.duration);
  if (!Number.isFinite(duration) || duration <= 0) duration = await probeDuration(file);
  if (Number.isFinite(duration) && (duration < 2 || duration > VIDEO_MAX_S)) return [];
  await runFfmpeg(['-version'], 3000);
  progress('Bilder für die Kochschritte werden ausgewählt …');
  let visual = file;
  if (!info.vcodec || info.vcodec === 'none') {
    const args = ['--no-playlist', '--playlist-items', '1', '--no-warnings', '--no-cache-dir',
      '--js-runtimes', 'node', '-f', 'bv[height<=720]/bv', '--max-filesize', '45M',
      '-o', path.join(dir, 'visual.%(ext)s'), '--print', 'after_move:filepath'];
    if (await exists(COOKIES_FILE)) args.push('--cookies', COOKIES_FILE);
    visual = (await ytdlp([...args, '--', url], 60000)).trim().split('\n').pop();
    if (!visual) return [];
  }
  if (!Number.isFinite(duration) || duration <= 0) duration = await probeDuration(visual);
  if (!Number.isFinite(duration) || duration < 2 || duration > VIDEO_MAX_S) {
    console.error('Video step images: could not determine valid duration.');
    return [];
  }
  const candidates = [];
  for (let index = 0; index < 8; index++) {
    const time = Math.round(duration * (index + 0.5) / 8 * 10) / 10;
    const dest = path.join(dir, `still-${index}.jpg`);
    try {
      await runFfmpeg(['-nostdin', '-v', 'error', '-ss', String(time), '-i', visual,
        '-map', '0:v:0', '-frames:v', '1', '-vf', "scale=w='min(iw,480)':h='min(ih,480)':force_original_aspect_ratio=decrease",
        '-threads', '1', '-q:v', '4', dest]);
      const bytes = await fs.readFile(dest);
      if (sniffImage(bytes) === 'jpg' && !candidates.some(other => other.bytes.equals(bytes))) candidates.push({ time, bytes });
    } catch { /* A missing timestamp does not invalidate the other candidates. */ }
  }
  if (!candidates.length) return [];
  const prompt = `Recipe steps (numbered):\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}\n\nThe ${candidates.length} attached frames are numbered from 1, in attachment order: ${candidates.map(c => c.time + 's').join(', ')}.`;
  const content = [{ type: 'text', text: prompt }, ...candidates.map(({ bytes }) => ({
    type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: bytes.toString('base64') }
  }))];
  const result = await askAI(content, FRAME_SCHEMA, FRAME_SYSTEM, cfg);
  const frames = [], used = new Set();
  for (const match of Array.isArray(result.matches) ? result.matches : []) {
    const { frame, step } = match || {};
    const candidate = candidates[frame - 1];
    if (!Number.isInteger(step) || step < 1 || step > steps.length ||
        !Number.isInteger(frame) || !candidate || used.has(frame) || frames.some(item => item.step === step - 1)) continue;
    const stored = await storeImage(candidate.bytes);
    if (!stored?.image) continue;
    frames.push({ step: step - 1, time: candidate.time, image: stored.image });
    used.add(frame);
    if (frames.length === 4) break;
  }
  return frames;
}

// A single background worker shares the existing video import capacity across batches.
let importQueue = Promise.resolve();
const importJobs = new Map();
let queuedImports = 0;
const MAX_PENDING_IMPORTS = 100;
function normalizeImportURL(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
function startImportJob(url) {
  if (queuedImports >= MAX_PENDING_IMPORTS)
    throw Object.assign(new Error('Die Import-Warteschlange ist voll. Versuche es später erneut.'), { status: 429 });
  const id = newId(), isVideo = isVideoUrl(url);
  const job = { t: Date.now(), stage: 'Wartet auf einen anderen Import …', done: false };
  importJobs.set(id, job);
  queuedImports++;
  importQueue = importQueue.then(async () => {
    try {
      if (isVideo) job.result = await loadVideo(url, stage => { job.stage = stage; });
      else {
        job.stage = 'Rezept wird gelesen …';
        job.result = await importFromUrl(url);
      }
    } catch (error) {
      console.error('Rezeptimport:', error.message);
      job.error = error.message || 'Fehler';
      job.status = error.status >= 400 && error.status < 600 ? error.status : 500;
    } finally {
      job.done = true;
      queuedImports--;
      setTimeout(() => importJobs.delete(id), 3600_000).unref();
    }
  });
  return id;
}
async function loadVideo(url, progress = () => {}) {
  progress('Video wird geladen …');
  requireTranscription();
  const t0 = Date.now();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'video-'));
  try {
    const args = ['--no-playlist', '--playlist-items', '1', '--no-progress', '--no-warnings', '--no-cache-dir',
      '-f', 'ba[filesize<60M]/ba[filesize_approx<60M]/ba/b[filesize<120M]/b[filesize_approx<120M]/w',
      '--max-filesize', '150M', '--match-filter', `duration <=? ${VIDEO_MAX_S}`,
      '--write-info-json', '--js-runtimes', 'node', '-o', path.join(dir, 'v.%(ext)s'), '--print', 'after_move:filepath'];
    if (await fs.access(COOKIES_FILE).then(() => true, () => false)) args.push('--cookies', COOKIES_FILE);
    let file;
    try { file = (await ytdlp([...args, '--', url], 180000)).trim().split('\n').pop(); }
    catch (e) { throw Object.assign(new Error(videoError(e)), { status: 422 }); }
    const info = JSON.parse(await fs.readFile(path.join(dir, 'v.info.json'), 'utf8').catch(() => '{}'));
    const media = file && await fs.stat(file).catch(() => null);
    if (!media?.isFile()) {
      throw Object.assign(new Error(`Das Video ist zu lang (max. ${Math.round(VIDEO_MAX_S / 60)} min) oder konnte nicht geladen werden.`), { status: 422 });
    }
    const img = photo(pickThumb(info), { portrait: isPortraitVideo(info) }); // läuft parallel
    const ext = path.extname(file).slice(1).toLowerCase();
    const loadMs = Date.now() - t0;
    progress('Ton wird verschriftet …');
    const stt = STT_PROVIDER === 'openai'
      ? await transcribeCloudVideo(file, dir)
      : await transcribe(await fs.readFile(file), ext === 'webm' ? 'audio/webm' : ext === 'ogg' || ext === 'opus' ? 'audio/ogg' : 'audio/mp4', { long: true })
        .catch(e => { if (e.status === 503) throw e; console.error('Video-Mitschrift fehlgeschlagen:', e.message); return { text: '', device: 'keine', why: e.message, ms: 0 }; });
    const title = clean(info.title || info.fulltitle, 300), description = String(info.description || '').slice(0, 8000);
    const uploader = clean(info.uploader || info.channel || info.uploader_id, 100);
    console.log(`Video: ${info.extractor_key || '?'} ${Math.round(info.duration || 0)} s, ${Math.round(media.size / 1024)} KB, geladen in ${loadMs} ms, ` +
      `Mitschrift (${STT_PROVIDER}, ${stt.device}): ${stt.ms} ms, ${stt.text.length} Zeichen`);
    const video = { title, uploader, duration: info.duration || null, transcript: stt.text, device: stt.device, why: stt.why, ms: Date.now() - t0 };

    let r, modelCalories;
    const cfg = aiConfig();
    if (cfg) {
      progress(`KI liest das Rezept (${aiLabel()}) …`);
      const source = `Videotitel: ${title}\nKanal: ${uploader}\n\nBeschreibung:\n${description || '(keine)'}\n\n` +
        `Gesprochener Text (automatische Mitschrift):\n${stt.text || '(kein gesprochener Text)'}`;
      const out = await askAI([{ type: 'text', text: source }], VIDEO_SCHEMA, VIDEO_SYSTEM + CALORIE_PROMPT, cfg);
      modelCalories = out.calories;
      r = { ...tidy({ ...out, servings: out.servings || null }, cloudAI()), steps: (Array.isArray(out.steps) ? out.steps : []).map(x => clean(x, 500)).filter(Boolean).slice(0, 40) };
    } else {
      const items = ingredientsFromText(description);
      if (items.length < 2) throw Object.assign(new Error('Im Video-Text steht keine Zutatenliste – um das Gesprochene auszuwerten, wird eine KI-Anbindung benötigt (Mehr → KI-Anbindung).'), { status: 422 });
      r = { ...tidy({ title, items }, false), steps: [] };
    }
    if (!r.title) r.title = title;
    const frames = await videoFrames({ url, file, info, dir, steps: r.steps, cfg, progress }).catch(e => {
      if (e.code !== 'ENOENT') console.error('Video step images:', e.message);
      return [];
    });
    const calories = recipeCalories(modelCalories, [['caption', description], ['transcript', stt.text]]);
    return { ...r, ...await img, ...(frames.length ? { frames } : {}), ...(calories ? { calories } : {}), source: url, video: { ...video, ms: Date.now() - t0 } };
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// yt-dlp muss mit den Plattformen Schritt halten → beim Start und täglich aktualisieren (nur das eigene Binary im Image)
function updateYtdlp() {
  if (process.env.YTDLP_AUTO_UPDATE === 'off' || !process.env.YTDLP_PATH) return;
  ytdlp(['-U'], 120000).then(out => console.log('yt-dlp:', out.trim().split('\n').pop()), e => console.error('yt-dlp-Update fehlgeschlagen:', (e.stderr || e.message).trim().split('\n').pop()));
}

// ---------- Spracheingabe ----------
const VOICE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Kurzer Artikelname, wie man ihn im Supermarkt sucht, z. B. "Milch", "Spülmittel"' },
          note: { type: 'string', description: 'Menge mit Ziffern und Einheit, z. B. "2 l", "500 g", "3", "2 Packungen"; leer wenn keine genannt' },
          tab: { type: 'string', enum: ['lebensmittel', 'haushalt'] }
        },
        required: ['name', 'note', 'tab'],
        additionalProperties: false
      }
    }
  },
  required: ['items'],
  additionalProperties: false
};
const VOICE_SYSTEM = `Du bekommst die Mitschrift einer gesprochenen Einkaufsliste (Deutsch, von einer Spracherkennung, evtl. mit Fehlern).
Erzeuge einen Eintrag pro genanntem Artikel. Zahlwörter als Ziffern ("zwei Liter" → "2 l", "ein halbes Kilo" → "½ kg").
Füllwörter, Begrüßungen und Kommentare ignorieren. Korrekturen beachten ("drei, nein vier Eier" → 4).
Offensichtliche Erkennungsfehler sinnvoll korrigieren. Nichts erfinden, was nicht genannt wurde.
tab: "haushalt" für Drogerie, Putzmittel, Haushaltswaren und Pfand, sonst "lebensmittel".`;

// Aufnahme → Text mit OpenAI oder lokalem Whisper (whisper-asr-webservice)
async function transcribeCloudVideo(file, dir) {
  const hasAudio = await new Promise((resolve, reject) => execFile(FFPROBE, [
    '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', file
  ], { timeout: 5000, maxBuffer: 64_000 }, (error, stdout) =>
    error ? reject(new Error('Die Tonspur konnte nicht gelesen werden.')) : resolve(!!stdout.trim())));
  if (!hasAudio) return { text: '', device: 'keine', ms: 0 };

  // Mono-MP3 hält den Upload selbst bei längeren Clips klein und enthält nur die Tonspur.
  const audioFile = path.join(dir, 'transcription.mp3');
  await runFfmpeg(['-nostdin', '-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1',
    '-ar', '16000', '-b:a', '48k', '-fs', String(OPENAI_STT_MAX_BYTES), audioFile], 120000)
    .catch(() => { throw new Error('Die Tonspur konnte nicht gelesen werden.'); });
  const audio = await fs.readFile(audioFile);
  // ffmpeg kann beim Dateilimit an einer Paketgrenze stoppen.
  if (audio.length >= OPENAI_STT_MAX_BYTES - 64_000) {
    throw Object.assign(new Error('Die Tonspur ist zu groß für OpenAI.'), { status: 413 });
  }
  return transcribe(audio, 'audio/mpeg', { long: true });
}

async function transcribeOpenAI(audio, type, opt) {
  const t0 = Date.now();
  const mime = type.split(';', 1)[0].trim().toLowerCase() || 'audio/webm';
  const ext = ({
    'audio/webm': 'webm', 'audio/mp4': 'mp4', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a',
    'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3', 'audio/flac': 'flac',
    'video/webm': 'webm', 'video/mp4': 'mp4', 'application/ogg': 'ogg'
  })[mime];
  if (!ext) throw Object.assign(new Error('Dieses Audioformat wird für die Spracherkennung nicht unterstützt.'), { status: 415 });
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mime }), 'aufnahme.' + ext);
  form.append('model', OPENAI_STT_MODEL);

  let res, body;
  try {
    res = await fetch(`${PROVIDERS.openai.url}/audio/transcriptions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${keyOf('openai')}` },
      body: form,
      signal: AbortSignal.timeout(opt.long ? 300000 : 120000)
    });
    body = await res.json().catch(e => { if (e.name !== 'SyntaxError') throw e; });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'Die Spracherkennung hat zu lange gebraucht.' : 'Spracherkennung (OpenAI) nicht erreichbar.');
  }
  if (!res.ok) {
    if (res.status === 401) throw new Error('OpenAI: API-Key ungültig.');
    if (res.status === 429) throw new Error('OpenAI ist ausgelastet oder das Limit ist erreicht.');
    throw new Error(`OpenAI-Spracherkennung fehlgeschlagen (${res.status}).`);
  }
  if (typeof body?.text !== 'string') throw new Error('OpenAI hat keine gültige Mitschrift geliefert.');
  return { text: clean(body.text, opt.long ? 30000 : 2000), device: 'cloud', ms: Date.now() - t0 };
}

const WHISPER_JUNK = /^(untertitel|vielen dank fürs? zu(schauen|hören)|copyright|swr|zdf|ard\b|musik)/i; // typische Halluzinationen bei Stille
// GPU frei? nvidia-smi (von der NVIDIA-Runtime in den Container eingebunden). null = unbekannt
const GPU_BUSY_UTIL = Number(process.env.GPU_BUSY_UTIL || 40);       // % Auslastung, ab der die GPU als belegt gilt
const GPU_MIN_FREE_MB = Number(process.env.GPU_MIN_FREE_MB || 1500); // so viel VRAM braucht Whisper zum Laden
const GPU_IDLE_S = Number(process.env.WHISPER_GPU_IDLE_TIMEOUT || 300); // so lange bleibt das Modell im VRAM
let lastGpuUse = 0, lastGpuEnd = 0;
function smi() {
  return new Promise(resolve => execFile('nvidia-smi', ['--query-gpu=utilization.gpu,memory.free,memory.total', '--format=csv,noheader,nounits'],
    { timeout: 3000 }, (err, out) => {
      const [util, free, total] = String(out || '').split('\n')[0].split(',').map(Number);
      resolve(err || !Number.isFinite(util) || !Number.isFinite(free) ? null : { util, free, total });
    }));
}
async function gpuBusy() {
  // nvidia-smi mittelt die Auslastung über ~1 s – direkt nach eigener Nutzung würde Whisper sich selbst als Last sehen
  const since = Date.now() - lastGpuEnd;
  if (since < 3000) await new Promise(r => setTimeout(r, 3000 - since));
  const a = await smi();
  if (!a) return { busy: false, why: 'GPU-Status unbekannt' };
  await new Promise(r => setTimeout(r, 250)); // zweite Messung – Auslastung schwankt stark
  const b = (await smi()) || a;
  const util = Math.max(a.util, b.util), free = Math.min(a.free, b.free);
  const loaded = Date.now() - lastGpuUse < GPU_IDLE_S * 1000; // Modell liegt noch im VRAM → braucht keinen neuen Platz
  if (util >= GPU_BUSY_UTIL) return { busy: true, why: `GPU ausgelastet (${util} %)` };
  if (!loaded && free < GPU_MIN_FREE_MB) return { busy: true, why: `zu wenig freier GPU-Speicher (${free} MB)` };
  return { busy: false, why: `GPU frei (${util} %, ${free} MB frei)` };
}

async function asr(base, audio, type, timeoutMs, opt = {}) {
  const ext = /mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : 'webm';
  const form = new FormData();
  form.append('audio_file', new Blob([audio], { type: type || 'audio/webm' }), 'aufnahme.' + ext);
  // Häufig gekaufte Artikel als Vokabel-Hinweis – verbessert die Erkennung von Produktnamen deutlich
  const words = Object.values(state.history).sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 60).map(h => h.name);
  const q = new URLSearchParams({ task: 'transcribe', output: 'json', vad_filter: 'true', encode: 'true' });
  if (opt.language !== null) q.set('language', opt.language || 'de');        // null = Sprache erkennen (Videos)
  if (opt.prompt !== false) q.set('initial_prompt', ['Einkaufsliste', ...words].join(', ').slice(0, 600));
  let res;
  try {
    res = await fetch(`${base}/asr?${q}`, {
      method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'Die Spracherkennung hat zu lange gebraucht.' : 'Spracherkennung (Whisper) nicht erreichbar.');
  }
  if (!res.ok) throw new Error(`Spracherkennung fehlgeschlagen (${res.status}).`);
  const body = await res.json().catch(() => ({}));
  const parts = Array.isArray(body.segments) ? body.segments.map(x => String(x.text || '').trim()) : [String(body.text || '').trim()];
  return clean(parts.filter(t => t && !WHISPER_JUNK.test(t)).join(' '), opt.maxLen || 2000);
}

// GPU, wenn frei – sonst (oder wenn die GPU scheitert) CPU
// opt.long: Video statt Sprachnachricht – längere Zeitlimits, Sprache automatisch, kein Einkaufs-Vokabular
async function transcribe(audio, type, opt = {}) {
  requireTranscription();
  if (audio.length < 1000) throw Object.assign(new Error('Aufnahme ist leer.'), { status: 400 });
  if (STT_PROVIDER === 'openai') return transcribeOpenAI(audio, type, opt);
  const asrOpt = opt.long ? { language: null, prompt: false, maxLen: 30000 } : { language: opt.language || 'de' };
  const gpuTimeout = opt.long ? 300000 : WHISPER_URL ? 60000 : 120000;
  const cpuTimeout = opt.long ? Number(process.env.WHISPER_VIDEO_TIMEOUT_MS || 900000) : Number(process.env.WHISPER_TIMEOUT_MS || 120000);
  const t0 = Date.now();
  let why = 'keine GPU eingerichtet';
  if (WHISPER_GPU_URL) {
    const g = await gpuBusy();
    why = g.why;
    if (!g.busy || !WHISPER_URL) {
      try {
        let text;
        try { text = await asr(WHISPER_GPU_URL, audio, type, gpuTimeout, asrOpt); } finally { lastGpuEnd = Date.now(); }
        lastGpuUse = Date.now();
        console.log(`Whisper: GPU – ${why}, ${Date.now() - t0} ms`);
        return { text, device: 'gpu', ms: Date.now() - t0 };
      } catch (e) {
        if (!WHISPER_URL) throw e;
        why = `GPU fehlgeschlagen: ${e.message}`;
      }
    }
  }
  const text = await asr(WHISPER_URL, audio, type, cpuTimeout, asrOpt);
  console.log(`Whisper: CPU – ${why}, ${Date.now() - t0} ms`);
  return { text, device: 'cpu', why, ms: Date.now() - t0 };
}

async function voiceItems(text) {
  text = clean(text, 2000);
  if (!text) return { byAI: false, items: [] };
  let raw = null, byAI = false;
  // Nur mit Cloud-KI: kleine lokale Modelle waren im Test langsamer und ungenauer als die Regeln
  if (cloudAI() && process.env.VOICE_AI !== 'off') {
    try { raw = (await askAI([{ type: 'text', text: `Mitschrift: "${text}"` }], VOICE_SCHEMA, VOICE_SYSTEM)).items; byAI = true; }
    catch (e) { console.error('Spracheingabe per KI fehlgeschlagen:', e.message); }
  }
  if (!Array.isArray(raw)) raw = parseSpoken(text, state.history);
  const seen = new Set(), items = [];
  for (const it of raw) {
    const name = clean(it.name);
    if (!name || seen.has(nameKey(name))) continue;
    seen.add(nameKey(name));
    const known = state.history[nameKey(name)];
    const tab = guessTab(name, state.history, it.tab);
    items.push({ name: known?.name || name, note: clean(it.note, 200), tab, group: classify(name, state.history, tab) || 'Sonstiges' });
  }
  return { byAI, items: items.slice(0, 60) };
}

// ---------- Bekannte Rezepte (lokal gespeichert + Mealie) ----------
let recipes = [];
async function loadRecipes() {
  try { recipes = JSON.parse(await fs.readFile(RECIPES_FILE, 'utf8')); } catch { recipes = []; }
  let changed = false;
  for (const r of recipes) for (const it of r.items) {
    const g = migrateGroup('lebensmittel', it.group, it.name);
    if (g !== it.group) { it.group = g; changed = true; }
  }
  if (changed) await saveRecipes();
}
let savingRecipes = Promise.resolve();
function saveRecipes() {
  savingRecipes = savingRecipes.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(RECIPES_FILE + '.tmp', JSON.stringify(recipes, null, 1));
    await fs.rename(RECIPES_FILE + '.tmp', RECIPES_FILE);
  }).catch(e => console.error('Rezepte speichern fehlgeschlagen:', e));
  return savingRecipes;
}
async function storeRecipe(body) {
  const r = tidy(body, true);
  if (!r.title || !r.items.length) throw Object.assign(new Error('Rezept braucht Titel und Zutaten.'), { status: 400 });
  const source = /^https?:\/\//i.test(body.source || '') ? clean(body.source, 500) : '';
  const servings = Number(body.servings) > 0 ? Math.round(Number(body.servings)) : null;
  const steps = Array.isArray(body.steps) ? body.steps.map(x => clean(x, 500)).filter(Boolean).slice(0, 40) : null;
  const pic = await recipePhoto(body.image);
  const calories = Object.hasOwn(body, 'calories') ? { calories: validateCalories(body.calories) } : {};
  const existing = recipes.find(x => x.title.toLowerCase() === r.title.toLowerCase());
  const frames = [];
  if (steps?.length && Array.isArray(body.frames)) for (const f of body.frames.slice(0, 4)) {
    if (!Number.isInteger(f?.step) || f.step < 0 || f.step >= steps.length ||
        !Number.isFinite(f.time) || f.time < 0 || f.time > VIDEO_MAX_S ||
        !/^\/img\/[a-f0-9]{16}\.jpg$/.test(f.image || '') || frames.some(item => item.step === f.step)) continue;
    if (await exists(path.join(IMG_DIR, path.basename(f.image)))) frames.push({ step: f.step, time: f.time, image: f.image });
  }
  const frameData = Array.isArray(body.frames) || (steps?.length && JSON.stringify(steps) !== JSON.stringify(existing?.steps))
    ? { frames } : {};
  let id = existing?.id;
  if (existing) Object.assign(existing, { items: r.items, source, servings: servings || existing.servings || null, ...(steps?.length ? { steps } : {}), ...frameData, ...calories, ...(pic || {}) });
  else recipes.push({ id: id = newId(), title: r.title, source, servings, items: r.items, ...(steps?.length ? { steps } : {}), ...frameData, ...calories, ...(pic || {}), added: Date.now() });
  recipes.sort((a, b) => a.title.localeCompare(b.title, 'de'));
  return saveRecipes().then(() => id);
}

async function mealie(pathAndQuery, cfg = { url: mealieUrl(), token: mealieToken() }) {
  let res;
  try {
    res = await fetch(cfg.url + pathAndQuery, {
      headers: { ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}), accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
  } catch { throw Object.assign(new Error('Mealie nicht erreichbar.'), { status: 502 }); }
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Mealie lehnt den Zugriff ab (Token unter Mehr → Mealie prüfen).'), { status: 502 });
  if (res.status === 404) throw Object.assign(new Error('Rezept nicht in Mealie gefunden.'), { status: 404 });
  if (!res.ok) throw Object.assign(new Error(`Mealie antwortet mit Fehler ${res.status}.`), { status: 502 });
  return res.json();
}
async function mealieList() {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const r = await mealie(`/api/recipes?page=${page}&perPage=200&orderBy=name&orderDirection=asc`);
    for (const it of r.items || []) if (it.slug && it.name) out.push({ id: it.slug, title: clean(it.name, 200), thumb: mealiePhoto(it, 'tiny') });
    if (!r.total_pages || page >= r.total_pages) break;
  }
  return out;
}
function fmtQty(q) {
  if (!q) return '';
  const fr = { 0.25: '¼', 0.5: '½', 0.75: '¾' }, whole = Math.floor(q), rest = Math.round((q - whole) * 100) / 100;
  if (fr[rest]) return (whole ? whole + ' ' : '') + fr[rest];
  return String(Math.round(q * 100) / 100).replace('.', ',');
}
async function mealieRecipe(slug) {
  const r = await mealie(`/api/recipes/${encodeURIComponent(slug)}`);
  const items = (r.recipeIngredient || []).map(ing => {
    const food = ing.food?.name;
    if (food) {
      const unit = ing.unit ? ing.unit.abbreviation || ing.unit.name : '';
      return { name: food.charAt(0).toUpperCase() + food.slice(1), note: [fmtQty(ing.quantity), unit].filter(Boolean).join(' '), pantry: PANTRY_RE.test(food) };
    }
    const text = clean(ing.originalText || ing.display || ing.note, 300);
    return text ? splitIngredient(text) : null;
  }).filter(Boolean);
  const servings = Number(r.recipeServings) || Number(r.recipeYieldQuantity) || parseServings(r.recipeYield);
  const steps = (r.recipeInstructions || []).map(x => clean(x.text || x.summary, 500)).filter(Boolean).slice(0, 40);
  const calories = recipeCalories(null, [['text', r.description]]);
  return { ...tidy({ title: r.name, servings, items }, false), steps, ...(calories ? { calories } : {}),
    source: `mealie:${slug}`, image: mealiePhoto(r, 'min') };
}
// Mealie-Bilder laufen über ReelMeal (Mealie ist oft nur per http im Heimnetz erreichbar)
const mealiePhoto = (r, size) => r.image && /^[0-9a-f-]{36}$/.test(r.id || '') ? `/img/mealie/${r.id}/${size}?v=${encodeURIComponent(r.image)}` : null;
async function mealieImage(id, size) {
  const file = size === 'original' ? 'original.webp' : `${size}-original.webp`;
  const res = await fetch(`${mealieUrl()}/api/media/recipes/${id}/images/${file}`, {
    headers: mealieToken() ? { authorization: `Bearer ${mealieToken()}` } : {}, signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`Mealie-Bild: Fehler ${res.status}`);
  return readLimited(res, IMG_BYTES);
}

// ---------- Push-Benachrichtigungen ----------
// Änderungen werden gesammelt; erst wenn PUSH_DELAY lang nichts mehr passiert, geht EINE Nachricht raus.
let push = { vapid: null, subs: [] };
async function loadPush() {
  try { push = JSON.parse(await fs.readFile(PUSH_FILE, 'utf8')); } catch {}
  if (!push.vapid) { push.vapid = webpush.generateVAPIDKeys(); await savePush(); }
  webpush.setVapidDetails(VAPID_SUBJECT, push.vapid.publicKey, push.vapid.privateKey);
}
let savingPush = Promise.resolve();
function savePush() {
  savingPush = savingPush.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(PUSH_FILE + '.tmp', JSON.stringify(push));
    await fs.rename(PUSH_FILE + '.tmp', PUSH_FILE);
  }).catch(e => console.error('Push-Daten speichern fehlgeschlagen:', e));
  return savingPush;
}
function validDevice(d) { return typeof d === 'string' && /^[\w-]{8,64}$/.test(d) ? d : 'unbekannt'; }

// Push-Nachrichten nur über Geteiltes – private Unterlisten bleiben außen vor
const snapshot = () => new Map([
  ...state.items.filter(i => canSee(state, i, null)).map(i => [i.id, { name: i.name, checked: i.checked }]),
  ...Object.entries(state.plan).map(([d, p]) => ['plan:' + d, { name: p.title, plan: true }])
]);
const dayLabel = d => new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
let batch = null; // { start: Map, actors: Map<id, Set<device>>, timer }
function recordChange(before, device) {
  const after = snapshot();
  const ids = new Set([...before.keys(), ...after.keys()]);
  const changed = [...ids].filter(id => JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id)));
  if (!changed.length || !push.subs.length) return;
  if (!batch) batch = { start: before, actors: new Map(), timer: null };
  for (const id of changed) {
    if (!batch.actors.has(id)) batch.actors.set(id, new Set());
    batch.actors.get(id).add(device);
  }
  clearTimeout(batch.timer);
  batch.timer = setTimeout(flushPush, PUSH_DELAY);
}
function listNames(names) {
  return names.length > 6 ? `${names.slice(0, 5).join(', ')} und ${names.length - 5} weitere` : names.join(', ');
}
async function flushPush() {
  const b = batch; batch = null;
  if (!b) return;
  const end = snapshot();
  const changes = [];
  for (const [id, devices] of b.actors) {
    const a = b.start.get(id), z = end.get(id);
    if (id.startsWith('plan:')) {
      if (z && (!a || a.name !== z.name)) changes.push({ kind: 'plan', name: `${dayLabel(id.slice(5))} ${z.name}`, devices });
      continue;
    }
    const kind = !a && z ? 'add' : a && !z ? 'del' : a && z && !a.checked && z.checked ? 'check' : a && z && a.checked && !z.checked ? 'uncheck' : null;
    if (kind) changes.push({ kind, name: (z || a).name, devices });
  }
  if (!changes.length) return;
  const LABEL = { add: '➕', check: '✔️', uncheck: '↩️', del: '🗑️', plan: '📅' };
  const who = d => state.devices[d] || 'Jemand';
  const gone = [];
  await Promise.all(push.subs.map(async sub => {
    // Wer alles selbst geändert hat, bekommt keine Nachricht
    const mine = changes.filter(c => [...c.devices].some(d => d !== sub.device));
    if (!mine.length) return;
    // nach Person gruppieren: "Kim: ➕ Milch, Eier · ✔️ Brot"
    const byWho = new Map();
    for (const c of mine) {
      const name = who([...c.devices].find(d => d !== sub.device));
      if (!byWho.has(name)) byWho.set(name, []);
      byWho.get(name).push(c);
    }
    const lines = [...byWho].map(([name, cs]) => `${name}: ` + Object.keys(LABEL).map(k => {
      const names = cs.filter(c => c.kind === k).map(c => c.name);
      return names.length ? `${LABEL[k]} ${listNames(names)}` : null;
    }).filter(Boolean).join(' · '));
    try {
      await webpush.sendNotification(sub.subscription, JSON.stringify({ title: 'Einkaufsliste geändert', body: lines.join('\n') }), { TTL: 6 * 3600, urgency: 'normal' });
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) gone.push(sub.subscription.endpoint);
      else console.error('Push fehlgeschlagen:', e.statusCode || '', e.body || e.message);
    }
  }));
  if (gone.length) { push.subs = push.subs.filter(s => !gone.includes(s.subscription.endpoint)); await savePush(); }
}

// ---------- Essensplan ----------
async function loadRecipe(ref) {
  if (ref.kind === 'mealie') {
    if (!mealieUrl()) throw new Error('Mealie ist nicht eingerichtet.');
    return mealieRecipe(ref.id);
  }
  const r = recipes.find(x => x.id === ref.id);
  if (!r) throw new Error('Rezept wurde gelöscht.');
  return r;
}

const picnic = createPicnic({
  dataDir: DATA_DIR,
  plan: () => state.plan,
  list: () => state.items,
  loadRecipe: ref => ref.kind === 'saved' ? Promise.resolve(recipes.find(r => r.id === ref.id)) : loadRecipe(ref)
});

// Zutaten aller gewählten Tage: auf Portionen umrechnen, über Rezepte hinweg addieren
async function planIngredients(dates) {
  const out = new Map(), meals = [];
  for (const d of [...new Set(dates)].sort()) {
    const p = state.plan[d];
    if (!p?.recipe) continue;
    try {
      const r = await loadRecipe(p.recipe);
      const factor = r.servings ? p.servings / r.servings : 1;
      for (const it of r.items) {
        const k = nameKey(it.name);
        const note = addLabel(scaleNote(it.note, factor), p.title);
        const prev = out.get(k);
        if (prev) { prev.note = mergeNotes(prev.note, note); prev.pantry = prev.pantry && !!it.pantry; continue; }
        const h = state.history[k];
        const group = (h && h.tab === 'lebensmittel' && GROUPS.lebensmittel.includes(h.group) && h.group) || (GROUPS.lebensmittel.includes(it.group) && it.group) || 'Sonstiges';
        out.set(k, { name: it.name, note, group, pantry: !!it.pantry });
      }
      meals.push({ date: d, title: p.title, servings: p.servings, base: r.servings || null });
    } catch (e) {
      meals.push({ date: d, title: p.title, error: e.message });
    }
  }
  const items = [...out.values()].map(it => ({
    ...it,
    onList: state.items.some(i => !i.checked && i.tab === 'lebensmittel' && nameKey(i.name) === nameKey(it.name))
  }));
  return { items, meals };
}

const SUGGEST_SYSTEM = `Du planst abwechslungsreiche Hauptmahlzeiten für eine Woche (Deutsch).
Wähle für jedes Datum genau ein Rezept aus der Liste. Kein Rezept doppelt.
Achte auf Abwechslung (nicht zweimal hintereinander Nudeln, Suppe o. ä.) und vermeide die zuletzt gegessenen Gerichte.`;

async function suggestPlan(dates) {
  const candidates = recipes.map(r => ({ key: `saved/${r.id}`, title: r.title }));
  if (mealieUrl()) {
    try {
      const known = new Set(candidates.map(c => c.title.toLowerCase()));
      for (const m of await mealieList()) if (!known.has(m.title.toLowerCase())) candidates.push({ key: `mealie/${m.id}`, title: m.title });
    } catch {}
  }
  if (!candidates.length) throw Object.assign(new Error('Noch keine bekannten Rezepte – erst Rezepte merken oder Mealie anbinden.'), { status: 400 });
  const recent = Object.entries(state.plan)
    .filter(([d]) => d >= new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10))
    .map(([, p]) => p.title.toLowerCase());
  let picks = [];
  if (aiConfig() && candidates.length > 1) {
    const schema = {
      type: 'object',
      properties: { days: { type: 'array', items: {
        type: 'object',
        properties: { date: { type: 'string', enum: dates }, recipe: { type: 'string', enum: candidates.map(c => c.key) } },
        required: ['date', 'recipe'], additionalProperties: false
      } } },
      required: ['days'], additionalProperties: false
    };
    const text = `Daten: ${dates.join(', ')}\n\nRezepte (Schlüssel: Titel):\n${candidates.map(c => `${c.key}: ${c.title}`).join('\n')}\n\nZuletzt gegessen: ${recent.join(', ') || 'nichts'}`;
    try { picks = (await askAI([{ type: 'text', text }], schema, SUGGEST_SYSTEM)).days || []; } catch (e) { console.error('Wochenvorschlag per KI fehlgeschlagen:', e.message); }
  }
  // prüfen, Doppelte entfernen, Lücken zufällig füllen (bevorzugt nicht kürzlich Gegessenes)
  const used = new Set(), result = {};
  for (const p of picks) {
    if (!dates.includes(p.date) || result[p.date] || used.has(p.recipe)) continue;
    const c = candidates.find(x => x.key === p.recipe);
    if (c) { result[p.date] = c; used.add(c.key); }
  }
  const pool = candidates.filter(c => !used.has(c.key)).sort(() => Math.random() - 0.5)
    .sort((a, b) => recent.includes(a.title.toLowerCase()) - recent.includes(b.title.toLowerCase()));
  for (const d of dates) if (!result[d] && pool.length) result[d] = pool.shift();
  return {
    byAI: picks.length > 0,
    days: dates.filter(d => result[d]).map(d => {
      const [kind, id] = result[d].key.split('/');
      return { date: d, title: result[d].title, recipe: { kind, id } };
    })
  };
}

// ---------- HTTP ----------
function mealieStatus() {
  const tok = mealieToken();
  return { url: mealieUrl(), urlFromEnv: !mealieCfg.url && !!process.env.MEALIE_URL, tokenSet: !!tok, hint: tok ? '…' + tok.slice(-4) : '', tokenFromEnv: !mealieCfg.token && !!process.env.MEALIE_TOKEN };
}
function aiStatus() {
  const active = aiConfig();
  return {
    choice: aiCfg.provider, active: active?.provider || null, label: aiLabel(active),
    stt: sttAvailable(), sttCloud: STT_PROVIDER === 'openai',
    ollama: OLLAMA_URL ? { model: OLLAMA_MODEL } : null,
    providers: Object.fromEntries(CLOUD.map(p => {
      const k = keyOf(p);
      return [p, { keySet: !!k, hint: k ? '…' + k.slice(-4) : '', fromEnv: !aiCfg.keys[p] && !!envKeyOf(p), model: aiCfg.models[p] || '', defaultModel: PROVIDERS[p].model }];
    }))
  };
}
// Eingaben prüfen: provider, target (Anbieter, zu dem key/model gehören), key, model
function aiInput(b) {
  const bad = m => Object.assign(new Error(m), { status: 400 });
  const out = {};
  if (b.provider !== undefined) {
    if (!['auto', 'off', 'ollama', ...CLOUD].includes(b.provider)) throw bad('Unbekannter Anbieter.');
    out.provider = b.provider;
  }
  const target = b.target || out.provider;
  if (CLOUD.includes(target)) out.target = target;
  if (typeof b.key === 'string') {
    const k = b.key.trim();
    if (k && !/^[\x21-\x7e]{8,300}$/.test(k)) throw bad('Der API-Key sieht ungültig aus.');
    out.key = k;
  }
  if (typeof b.model === 'string') {
    const m = b.model.trim();
    if (m && !/^[\w.:\/-]{1,100}$/.test(m)) throw bad('Ungültiger Modellname.');
    out.model = m;
  }
  return out;
}

async function readRaw(req, limit) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('Anfrage zu groß.'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readBody(req, limit) {
  const buf = await readRaw(req, limit);
  try { return JSON.parse(buf.toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Ungültiges JSON.'), { status: 400 }); }
}

// Meldungen für die englische Oberfläche (App schickt x-lang: en). Quelltexte bleiben deutsch.
const EN_MSG = [
  [/^Keine KI-Anbindung eingerichtet \(Mehr → KI-Anbindung\)\.$/, 'No AI provider set up (More → AI provider).'],
  [/^Ollama-Fehler: (.*)$/, 'Ollama error: $1'],
  [/^Die KI hat keine gültige Antwort geliefert\.$/, 'The AI did not return a valid answer.'],
  [/^Die KI hat die Anfrage abgelehnt\.$/, 'The AI refused the request.'],
  [/^Antwort der KI war zu lang\.$/, 'The AI answer was too long.'],
  [/^DeepSeek kann keine Bilder lesen.*$/, 'DeepSeek cannot read images – choose Claude, OpenAI or Ollama for screenshots.'],
  [/^(.+): API-Key ungültig\.$/, '$1: invalid API key.'],
  [/^(.+): Guthaben aufgebraucht\.$/, '$1: credit used up.'],
  [/^(.+) ist ausgelastet oder das Limit ist erreicht(.*)\.$/, '$1 is busy or the limit has been reached$2.'],
  [/^Claude: Modell nicht gefunden\.$/, 'Claude: model not found.'],
  [/^KI ist gerade ausgelastet, bitte gleich nochmal versuchen\.$/, 'The AI is busy right now, please try again shortly.'],
  [/^KI-Fehler \((.*)\)\.$/, 'AI error ($1).'],
  [/^Ungültiger Link\.$/, 'Invalid link.'], [/^Nur http\/https-Links\.$/, 'Only http/https links.'],
  [/^Seite nicht gefunden\.$/, 'Page not found.'], [/^Lokale Adressen sind nicht erlaubt\.$/, 'Local addresses are not allowed.'],
  [/^Seite antwortet mit Fehler (\d+)\.$/, 'The page answered with error $1.'], [/^Zu viele Weiterleitungen\.$/, 'Too many redirects.'],
  [/^Kein Rezept auf der Seite gefunden.*$/, 'No recipe found on the page (other pages need an AI provider).'],
  [/^Für den Screenshot-Import wird eine KI-Anbindung benötigt.*$/, 'Screenshot import needs an AI provider (More → AI provider).'],
  [/^Bild konnte nicht gelesen werden.*$/, 'Could not read the image (PNG, JPEG, WebP or GIF).'],
  [/^Wartet auf einen anderen Import …$/, 'Waiting for another import …'],
  [/^Rezept wird gelesen …$/, 'Reading the recipe …'],
  [/^Die Import-Warteschlange ist voll\. Versuche es später erneut\.$/, 'The import queue is full. Try again later.'],
  [/^Bis zu 20 gültige HTTP- oder HTTPS-Links eingeben\.$/, 'Enter up to 20 valid HTTP or HTTPS links.'], [/^Video wird geladen …$/, 'Loading video …'],
  [/^Bilder für die Kochschritte werden ausgewählt …$/, 'Selecting images for the cooking steps …'],
  [/^Ton wird verschriftet …$/, 'Transcribing audio …'], [/^KI liest das Rezept \((.*)\) …$/, 'AI is reading the recipe ($1) …'],
  [/^Für die Spracherkennung wird ein OpenAI-API-Key benötigt.*$/, 'Speech recognition needs an OpenAI API key (More → AI provider).'],
  [/^Die Tonspur konnte nicht gelesen werden\.$/, 'Could not read the audio track.'],
  [/^Die Tonspur ist zu groß für OpenAI\.$/, 'The audio track is too large for OpenAI.'],
  [/^Dieses Audioformat wird für die Spracherkennung nicht unterstützt\.$/, 'This audio format is unsupported for transcription.'],
  [/^Spracherkennung \(OpenAI\) nicht erreichbar\.$/, 'Speech recognition (OpenAI) not reachable.'],
  [/^OpenAI-Spracherkennung fehlgeschlagen \((\d+)\)\.$/, 'OpenAI transcription failed ($1).'],
  [/^OpenAI hat keine gültige Mitschrift geliefert\.$/, 'OpenAI returned an invalid transcript.'],
  [/^Das Video ist zu lang \(max\. (\d+) min\) oder konnte nicht geladen werden\.$/, 'The video is too long (max. $1 min) or could not be loaded.'],
  [/^Im Video-Text steht keine Zutatenliste.*$/, 'The video text has no ingredient list – an AI provider is needed to read what is said (More → AI provider).'],
  [/^Video-Import ist nicht installiert.*$/, 'Video import is not installed (yt-dlp missing).'],
  [/^Das Video zu laden hat zu lange gedauert\.$/, 'Loading the video took too long.'],
  [/^Die Plattform verlangt eine Anmeldung.*$/, 'The platform requires a login for this video (for Instagram a cookies.txt often helps, see README).'],
  [/^Video nicht gefunden oder nicht öffentlich\.$/, 'Video not found or not public.'], [/^Unter diesem Link ist kein Video\.$/, 'There is no video at this link.'],
  [/^Video konnte nicht geladen werden\.$/, 'Could not load the video.'],
  [/^Spracherkennung fehlgeschlagen \((\d+)\)\.$/, 'Speech recognition failed ($1).'],
  [/^Die Spracherkennung hat zu lange gebraucht\.$/, 'Speech recognition took too long.'], [/^Spracherkennung \(Whisper\) nicht erreichbar\.$/, 'Speech recognition (Whisper) not reachable.'],
  [/^Keine Spracherkennung eingerichtet \(WHISPER_URL\)\.$/, 'No speech recognition set up (WHISPER_URL).'], [/^Aufnahme ist leer\.$/, 'The recording is empty.'],
  [/^Rezept braucht Titel und Zutaten\.$/, 'A recipe needs a title and ingredients.'],
  [/^Mealie lehnt den Zugriff ab.*$/, 'Mealie refuses access (check the token under More → Mealie).'], [/^Mealie nicht erreichbar\.$/, 'Mealie not reachable.'],
  [/^Bitte eine Adresse mit http:\/\/ oder https:\/\/ eingeben\.$/, 'Please enter an address starting with http:// or https://.'],
  [/^Rezept nicht in Mealie gefunden\.$/, 'Recipe not found in Mealie.'], [/^Mealie antwortet mit Fehler (\d+)\.$/, 'Mealie answered with error $1.'],
  [/^Mealie ist nicht eingerichtet\.$/, 'Mealie is not set up.'], [/^Rezept wurde gelöscht\.$/, 'The recipe was deleted.'],
  [/^Noch keine bekannten Rezepte.*$/, 'No known recipes yet – save recipes or connect Mealie first.'],
  [/^Anfrage zu groß\.$/, 'Request too large.'], [/^Ungültiges JSON\.$/, 'Invalid JSON.'], [/^Ungültige Push-Anmeldung\.$/, 'Invalid push subscription.'],
  [/^Rezept nicht gefunden\.$/, 'Recipe not found.'], [/^KI ist ausgeschaltet\.$/, 'AI is switched off.'],
  [/^Ollama ist nicht eingerichtet \(OLLAMA_URL\)\.$/, 'Ollama is not configured (OLLAMA_URL).'], [/^Bitte einen API-Key eingeben\.$/, 'Please enter an API key.'],
  [/^Import nicht mehr vorhanden – bitte neu starten\.$/, 'Import no longer available – please start again.'], [/^Nicht gefunden$/, 'Not found'], [/^Fehler$/, 'Error'],
  [/^GPU ausgelastet \((.*)\)$/, 'GPU busy ($1)'], [/^zu wenig freier GPU-Speicher \((.*)\)$/, 'not enough free GPU memory ($1)'],
  [/^GPU fehlgeschlagen: (.*)$/, 'GPU failed: $1'], [/^keine GPU eingerichtet$/, 'no GPU set up'], [/^GPU-Status unbekannt$/, 'GPU status unknown']
];
const wantsEn = req => /^en/i.test(String(req.headers['x-lang'] || ''));
function trMsg(msg, req) {
  if (!msg || !wantsEn(req)) return msg;
  for (const [re, en] of EN_MSG) if (re.test(msg)) return msg.replace(re, en);
  return msg;
}

function json(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

// Feste Liste statt Verzeichnis-Auslieferung – kein Pfad-Traversal möglich.
const STATIC = {
  '/sw.js': ['text/javascript; charset=utf-8', 'no-cache'],
  '/app.js': ['text/javascript; charset=utf-8', 'no-cache'],
  '/app.css': ['text/css; charset=utf-8', 'no-cache'],
  '/shared/groups.js': ['text/javascript; charset=utf-8', 'no-cache'],
  '/shared/qty.js': ['text/javascript; charset=utf-8', 'no-cache'],
  '/shared/ops.js': ['text/javascript; charset=utf-8', 'no-cache'],
  '/shared/speech.js': ['text/javascript; charset=utf-8', 'no-cache'],
  '/manifest.webmanifest': ['application/manifest+json; charset=utf-8', 'no-cache'],
  '/icon.svg': ['image/svg+xml', 'public, max-age=86400'],
  '/favicon.svg': ['image/svg+xml', 'public, max-age=86400'],
  '/fonts/plus-jakarta-sans.woff2': ['font/woff2', 'public, max-age=2592000, immutable'],
  '/logo-mark.svg': ['image/svg+xml', 'public, max-age=86400'],
  '/logo-mark-dark.svg': ['image/svg+xml', 'public, max-age=86400'],
  '/icon-192.png': ['image/png', 'public, max-age=86400'],
  '/icon-512.png': ['image/png', 'public, max-age=86400'],
  '/apple-touch-icon.png': ['image/png', 'public, max-age=86400'],
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(await fs.readFile(path.join(__dirname, 'public', 'index.html')));
    }
    if (req.method === 'GET' && /^\/js\/[a-z0-9-]+\.js$/.test(url.pathname)) {
      const file = await fs.readFile(path.join(__dirname, 'public', url.pathname.slice(1))).catch(() => null);
      if (file) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(file); }
    }
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [type, cache] = STATIC[url.pathname];
      res.writeHead(200, { 'content-type': type, 'cache-control': cache });
      return res.end(await fs.readFile(path.join(__dirname, 'public', url.pathname.slice(1))));
    }
    const im = req.method === 'GET' && /^\/img\/([a-f0-9]{16}(?:-t)?\.(jpg|png|webp|gif|avif))$/.exec(url.pathname);
    if (im) {
      const buf = await fs.readFile(path.join(IMG_DIR, im[1])).catch(() => null);
      if (!buf) { res.writeHead(404, { 'cache-control': 'no-store' }); return res.end(); }
      res.writeHead(200, { 'content-type': IMG_TYPES[im[2]], 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
      return res.end(buf);
    }
    const mi = req.method === 'GET' && /^\/img\/mealie\/([0-9a-f-]{36})\/(tiny|min|original)$/.exec(url.pathname);
    if (mi) {
      const buf = mealieUrl() ? await mealieImage(mi[1], mi[2]).catch(() => null) : null;
      const ext = buf && sniffImage(buf);
      if (!ext) { res.writeHead(404, { 'cache-control': 'no-store' }); return res.end(); }
      res.writeHead(200, { 'content-type': IMG_TYPES[ext], 'cache-control': 'public, max-age=604800', 'x-content-type-options': 'nosniff' });
      return res.end(buf);
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, { ...viewFor(viewerOf(req)), groups: GROUPS, ai: !!aiConfig(), mealie: !!mealieUrl(), stt: sttAvailable(), sttCloud: STT_PROVIDER === 'openai' });
    if (url.pathname === '/api/picnic') {
      if (req.method === 'GET') return json(res, 200, picnic.status());
      if (req.method === 'POST') {
        if (req.headers['sec-fetch-site'] === 'cross-site' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
          return json(res, 403, { error: 'invalid' });
        const body = await readBody(req, 5000);
        try { return json(res, 200, await picnic.action(body || {})); }
        catch (error) {
          const known = ['unavailable', 'remote', 'rateLimited', 'invalid', 'auth', 'invalidCode', 'disabled', 'disconnectFirst', 'packageConflict'];
          return json(res, 400, { error: known.includes(error.code) ? error.code : 'storage', diagnostic: error.diagnostic });
        }
      }
    }
    if (req.method === 'POST' && url.pathname === '/api/plan/ingredients') {
      const { dates } = await readBody(req, 10_000);
      return json(res, 200, await planIngredients(Array.isArray(dates) ? dates.slice(0, 31) : []));
    }
    if (req.method === 'POST' && url.pathname === '/api/plan/suggest') {
      const { dates } = await readBody(req, 10_000);
      return json(res, 200, await suggestPlan(Array.isArray(dates) ? dates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 14) : []));
    }
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      const viewer = viewerOf(req);
      res.write(`data: ${JSON.stringify(viewFor(viewer))}\n\n`);
      clients.set(res, viewer);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/op') {
      const op = await readBody(req, 100_000);
      if (op?.type === 'removeChecked' && state.items.some(i => i.checked)) await backup('vor-loeschen').catch(e => console.error('Sicherung fehlgeschlagen:', e.message));
      const before = snapshot();
      const changed = applyOp(state, op, ctx(viewerOf(req)));
      if (changed || op.opId) { state.version++; await saveState(); broadcast(); }
      if (changed) {
        recordChange(before, validDevice(op.device));
        if (['planSet', 'planDel', 'add', 'edit', 'delete', 'toggle', 'setChecked', 'uncheckAll', 'removeChecked', 'restore'].includes(op.type))
          picnic.schedule();
      }
      return json(res, 200, { version: state.version });
    }
    if (req.method === 'GET' && url.pathname === '/api/push/key') return json(res, 200, { key: push.vapid.publicKey });
    if (req.method === 'POST' && url.pathname === '/api/push/subscribe') {
      const { subscription: sub, device } = await readBody(req, 10_000);
      if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth)
        return json(res, 400, { error: 'Ungültige Push-Anmeldung.' });
      push.subs = push.subs.filter(s => s.subscription.endpoint !== sub.endpoint);
      push.subs.push({ subscription: { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } }, device: validDevice(device) });
      await savePush();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/push/unsubscribe') {
      const { endpoint } = await readBody(req, 10_000);
      push.subs = push.subs.filter(s => s.subscription.endpoint !== endpoint);
      await savePush();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/recipes') {
      const out = {
        saved: recipes.map(r => ({ id: r.id, title: r.title, servings: r.servings || null, source: r.source || '', count: r.items.length, steps: r.steps?.length || 0, image: r.image || null, thumb: r.thumb || null })),
        mealie: null
      };
      if (mealieUrl()) {
        try { out.mealie = await mealieList(); } catch (e) { out.mealieError = trMsg(e.message.includes('Mealie') ? e.message : 'Mealie nicht erreichbar.', req); }
      }
      return json(res, 200, out);
    }
    let m = /^\/api\/recipes\/(saved|mealie)\/([\w-]{1,200})$/.exec(url.pathname);
    if (m && req.method === 'GET') {
      if (m[1] === 'mealie') {
        if (!mealieUrl()) return json(res, 404, { error: trMsg('Mealie ist nicht eingerichtet.', req) });
        return json(res, 200, await mealieRecipe(m[2]));
      }
      const r = recipes.find(x => x.id === m[2]);
      return r ? json(res, 200, r) : json(res, 404, { error: trMsg('Rezept nicht gefunden.', req) });
    }
    if (m && m[1] === 'saved' && req.method === 'DELETE') {
      recipes = recipes.filter(x => x.id !== m[2]); await saveRecipes(); picnic.schedule();
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/recipes') {
      const id = await storeRecipe(await readBody(req, 200_000));
      picnic.schedule();
      return json(res, 200, { ok: true, id });
    }
    if (url.pathname === '/api/mealie' && req.method === 'GET') return json(res, 200, mealieStatus());
    if (url.pathname === '/api/mealie' && req.method === 'POST') {
      const b = await readBody(req, 5000);
      const next = { ...mealieCfg };
      if (typeof b.url === 'string') {
        const u = b.url.trim().replace(/\/+$/, '');
        if (u && !/^https?:\/\/\S+$/i.test(u)) throw Object.assign(new Error('Bitte eine Adresse mit http:// oder https:// eingeben.'), { status: 400 });
        next.url = u;
      }
      if (typeof b.token === 'string') next.token = b.token.trim(); // leer = gespeicherten Token löschen
      const eff = { url: next.url || process.env.MEALIE_URL || '', token: next.token || process.env.MEALIE_TOKEN || '' };
      let total = null;
      if (eff.url) { const r = await mealie('/api/recipes?page=1&perPage=1', eff); total = r.total ?? r.items?.length ?? 0; }
      mealieCfg = next; await saveMealie(); picnic.schedule();
      return json(res, 200, { ...mealieStatus(), total });
    }
    if (url.pathname === '/api/ai' && req.method === 'GET') return json(res, 200, aiStatus());
    if (url.pathname === '/api/ai' && req.method === 'POST') {
      const b = await readBody(req, 5000);
      const c = aiInput(b);
      if (c.provider) aiCfg.provider = c.provider;
      if (c.target && c.key !== undefined) { if (c.key) aiCfg.keys[c.target] = c.key; else delete aiCfg.keys[c.target]; }
      if (c.target && c.model !== undefined) { if (c.model) aiCfg.models[c.target] = c.model; else delete aiCfg.models[c.target]; }
      await saveAI();
      console.log('KI-Anbindung geändert:', aiLabel() || 'aus');
      return json(res, 200, aiStatus());
    }
    if (url.pathname === '/api/ai/test' && req.method === 'POST') {
      // testet die (noch ungespeicherte) Auswahl; ohne neuen Key wird der gespeicherte genommen
      const c = aiInput(await readBody(req, 5000));
      let p = c.provider || aiCfg.provider;
      if (p === 'auto') p = aiConfig()?.provider;
      if (!p || p === 'off') throw Object.assign(new Error('KI ist ausgeschaltet.'), { status: 400 });
      if (p === 'ollama' && !OLLAMA_URL) throw Object.assign(new Error('Ollama ist nicht eingerichtet (OLLAMA_URL).'), { status: 400 });
      const cfg = { provider: p, key: c.key || keyOf(p), model: LEGACY_MODELS[c.model] || c.model || modelOf(p) };
      if (p !== 'ollama' && !cfg.key) throw Object.assign(new Error('Bitte einen API-Key eingeben.'), { status: 400 });
      const t0 = Date.now();
      const r = await askAI([{ type: 'text', text: 'Rezept "Test": 2 Zwiebeln, 200 g Reis' }], ITEM_SCHEMA, SYSTEM, cfg);
      return json(res, 200, { ok: true, label: aiLabel(cfg), ms: Date.now() - t0, items: (r.items || []).map(i => i.name) });
    }
    if (req.method === 'POST' && url.pathname === '/api/transcribe') {
      const audio = await readRaw(req, 15_000_000);
      const r = await transcribe(audio, String(req.headers['content-type'] || ''), { language: wantsEn(req) ? 'en' : 'de' });
      return json(res, 200, { ...r, why: trMsg(r.why, req) });
    }
    if (req.method === 'POST' && url.pathname === '/api/voice') {
      const body = await readBody(req, 20_000);
      return json(res, 200, await voiceItems(body.text));
    }
    m = /^\/api\/import\/job\/([\da-f]{12})$/.exec(url.pathname);
    if (m && req.method === 'GET') {
      const job = importJobs.get(m[1]);
      if (!job) return json(res, 404, { error: trMsg('Import nicht mehr vorhanden – bitte neu starten.', req) });
      if (!job.done) return json(res, 200, { done: false, stage: trMsg(job.stage, req), s: Math.round((Date.now() - job.t) / 1000) });
      return job.error ? json(res, job.status, { error: trMsg(job.error, req) }) : json(res, 200, { done: true, result: job.result });
    }
    if (req.method === 'POST' && url.pathname === '/api/import/queue') {
      const body = await readBody(req, 500_000);
      const urls = Array.isArray(body?.urls) ? body.urls.map(normalizeImportURL) : [];
      if (!urls.length || urls.length > 20 || urls.some(url => !url))
        return json(res, 400, { error: trMsg('Bis zu 20 gültige HTTP- oder HTTPS-Links eingeben.', req) });
      const unique = [...new Set(urls)];
      if (queuedImports + unique.length > MAX_PENDING_IMPORTS)
        return json(res, 429, { error: trMsg('Die Import-Warteschlange ist voll. Versuche es später erneut.', req) });
      return json(res, 202, { jobs: unique.map(url => ({ url, id: startImportJob(url) })) });
    }
    if (req.method === 'POST' && url.pathname === '/api/import') {
      const body = await readBody(req, 15_000_000);
      if (body.url && isVideoUrl(String(body.url))) return json(res, 202, { job: startImportJob(String(body.url)) });
      const result = body.url ? await importFromUrl(String(body.url)) : await importFromImage(body.image);
      return json(res, 200, result);
    }
    json(res, 404, { error: trMsg('Nicht gefunden', req) });
  } catch (e) {
    console.error(req.method, url.pathname, e);
    let msg = e.message || 'Fehler';
    if (e instanceof Anthropic.APIError) msg = e instanceof Anthropic.RateLimitError ? 'KI ist gerade ausgelastet, bitte gleich nochmal versuchen.' : e instanceof Anthropic.AuthenticationError ? 'Claude: API-Key ungültig.' : e instanceof Anthropic.NotFoundError ? 'Claude: Modell nicht gefunden.' : `KI-Fehler (${e.status ?? 'Verbindung'}).`;
    if (!res.headersSent) json(res, e.status && e.status < 500 && !(e instanceof Anthropic.APIError) ? e.status : 500, { error: trMsg(msg, req) });
  }
});

await loadState();
await loadDeviceKeys();
await loadAI();
await loadMealie();
await loadRecipes();
await picnic.start();
await loadPush();
updateYtdlp(); setInterval(updateYtdlp, 24 * 3600 * 1000).unref();
backup('start').catch(e => console.error('Sicherung fehlgeschlagen:', e.message));
setInterval(() => backup().catch(e => console.error('Sicherung fehlgeschlagen:', e.message)), 3600 * 1000).unref();
setTimeout(() => backfillPhotos().catch(e => console.error('Fotos nachladen:', e.message)).then(cleanImages), 20000).unref();
setInterval(() => cleanImages().catch(() => {}), 24 * 3600 * 1000).unref();
const sttLabel = STT_PROVIDER === 'openai' ? `OpenAI (${OPENAI_STT_MODEL})`
  : ['Whisper', WHISPER_GPU_URL && 'GPU', WHISPER_URL && 'CPU'].filter(Boolean).join(' ');
server.listen(PORT, () => console.log(`ReelMeal läuft auf Port ${PORT} (KI: ${aiLabel() || 'aus'}, Mealie: ${mealieUrl() || 'aus'}, Spracherkennung: ${sttAvailable() ? sttLabel : 'aus'})`));
