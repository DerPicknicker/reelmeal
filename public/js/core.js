// Kern der App: Zustand + Sync, Navigation, Toast, Dialoge, Icons und kleine Helfer.
// Änderungen laufen als "Ops" durch denselben Reducer wie auf dem Server: sofort lokal angewendet,
// in einer Warteschlange gespeichert und gesendet, sobald Verbindung besteht.
import { applyOp, normalize } from '../shared/ops.js';
import { t, LANG, LOCALE, translateDom } from './i18n.js';
import { store } from './store.js';

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export { store };
export const vibrate = () => { try { navigator.vibrate && navigator.vibrate(10); } catch {} };
export const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fmtDay = (d, o) => (typeof d === 'string' ? new Date(d + 'T12:00') : d).toLocaleDateString(LOCALE, o);

// ---------- Icons (Linien-Icons, 24er Raster) ----------
const ICONS = {
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  lock: '<rect x="4" y="11" width="16" height="11" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4M12 2v13"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  video: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m10 9 5 3-5 3z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/>',
  store: '<path d="M3 9h18l-1.6-5H4.6z"/><path d="M5 9v11h14V9M10 20v-5h4v5"/>',
  sparkles: '<path d="m12 3 1.9 4.6 4.6 1.9-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="m19 15 .8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  rotate: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'
};
export const icon = name => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
export function hydrateIcons(root = document) { $$('i[data-icon]', root).forEach(i => { i.outerHTML = icon(i.dataset.icon); }); }

// ---------- Zustand ----------
let server = normalize(store.get('state', {}));      // letzter bestätigter Serverstand
let queue = store.get('queue', []);                  // noch nicht bestätigte Änderungen
export let state = server;                           // Ansicht = Server + Warteschlange
export const queued = () => queue.length;

const oldTab = store.get('tab', 'lebensmittel');     // vor dem Redesign: ein Tab für alles
export const app = {
  ai: false, stt: store.get('stt', false), sttCloud: store.get('sttCloud', false), mealie: false, connected: false, shopping: false,
  view: store.get('view', oldTab === 'plan' ? 'plan' : 'list'),
  list: store.get('list', oldTab === 'haushalt' ? 'haushalt' : 'lebensmittel'),  // lebensmittel | haushalt | sonstiges
  market: store.get('market', ''),
  sub: store.get('sub', '')   // gewählte Unterliste in „Sonstiges“ ('' = Allgemein)
};
if (!['list', 'plan', 'recipes', 'more'].includes(app.view)) app.view = 'list';
export const device = (() => {
  let d = store.get('device', '');
  if (!/^[\w-]{8,64}$/.test(d)) { d = rid() + rid().slice(0, 8); store.set('device', d); }
  return d;
})();
// Geheimer Geräteschlüssel: nur damit bekommt dieses Gerät seine privaten Listen
const deviceKey = (() => {
  let k = store.get('deviceKey', '');
  if (!/^[\w-]{24,128}$/.test(k)) {
    k = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, '-').replace(/\//g, '_');
    store.set('deviceKey', k);
  }
  return k;
})();
const auth = { 'x-device': device, 'x-device-key': deviceKey };
// Der Live-Kanal (EventSource) kann keine Header schicken → Cookie statt Adresse (Adressen landen in Proxy-Logs)
document.cookie = `rmdev=${device}.${deviceKey}; path=/api/events; max-age=31536000; SameSite=Strict${location.protocol === 'https:' ? '; Secure' : ''}`;

// Module melden sich zum Neuzeichnen an, statt dass eine zentrale Funktion alles kennt
const renderers = [];
export const onRender = fn => renderers.push(fn);
export function render() { for (const fn of renderers) fn(); updateDot(); }

function recompute() {
  const s = structuredClone(server);
  for (const op of queue) applyOp(s, op, { now: Date.now(), newId: rid, viewer: device });
  state = s;
  render();
}
export function commit(op) {
  op.opId = rid();
  op.device = device;
  queue.push(op);
  store.set('queue', queue);
  recompute();
  flush();
}

let flushing = false, retryTimer = null;
async function flush() {
  if (flushing) return;
  flushing = true;
  clearTimeout(retryTimer);
  try {
    while (queue.length) {
      let res;
      try {
        res = await fetch('/api/op', { method: 'POST', headers: { 'content-type': 'application/json', ...auth }, body: JSON.stringify(queue[0]) });
      } catch {
        retryTimer = setTimeout(flush, 5000); // offline – später nochmal
        break;
      }
      if (res.status >= 500) { retryTimer = setTimeout(flush, 5000); break; }
      queue.shift();                       // erledigt (oder vom Server abgelehnt)
      store.set('queue', queue);
    }
  } finally {
    flushing = false;
    updateDot();
  }
}

function setServer(s) {
  if (s.version < server.version) return;
  const { groups, ai, mealie, stt, ...rest } = s;
  server = normalize(rest);
  store.set('state', server);
  recompute();
}

export function updateDot() {
  const dot = $('#dot'), info = $('#connInfo');
  let cls, text;
  if (queue.length) { cls = 'wait'; text = t('{n} Änderung(en) warten auf Verbindung – werden automatisch gesendet.', { n: queue.length }); }
  else if (app.connected) { cls = 'on'; text = t('Verbunden – Änderungen erscheinen sofort auf allen Geräten.'); }
  else { cls = 'off'; text = t('Keine Verbindung – Änderungen werden auf dem Gerät gespeichert und später gesendet.'); }
  dot.className = 'dot ' + cls; dot.title = text; dot.setAttribute('aria-label', text);
  if (info) info.textContent = text;
}

let es;
function connect() {
  es = new EventSource('/api/events');
  es.onopen = () => { app.connected = true; updateDot(); flush(); };
  es.onmessage = e => setServer(JSON.parse(e.data));
  es.onerror = () => { app.connected = false; updateDot(); };
}
const visHooks = [];
export const onVisible = fn => visHooks.push(fn);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!es || es.readyState === 2) connect();
  flush();
  visHooks.forEach(fn => fn());
});
addEventListener('online', flush);

export function updateSttStatus({ stt, sttCloud }) {
  app.stt = !!stt;
  app.sttCloud = !!sttCloud;
  store.set('stt', app.stt);
  store.set('sttCloud', app.sttCloud);
}

// Startet Sync; das Promise erfüllt sich, wenn der erste Serverstand da ist (oder offline)
export function startSync() {
  recompute();
  const first = fetch('/api/state', { headers: auth }).then(r => r.json()).then(s => {
    app.ai = !!s.ai; app.mealie = !!s.mealie; updateSttStatus(s);
    setServer(s);
  }).catch(() => {});
  connect();
  flush();
  return first;
}

// ---------- Server-Aufrufe ----------
export async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lang': LANG }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || t('Fehler')), { diagnostic: j.diagnostic });
  return j;
}
export async function getJSON(path) {
  const r = await fetch(path, { headers: { 'x-lang': LANG } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || t('Fehler'));
  return j;
}

// ---------- Navigation ----------
const TITLES = { list: 'ReelMeal', plan: 'Essensplan', recipes: 'Rezepte', more: 'Einstellungen' };
const enterHooks = {};
export const onEnter = (view, fn) => (enterHooks[view] ||= []).push(fn);
export function go(view) {
  if (!TITLES[view]) view = 'list';
  const changed = app.view !== view;
  app.view = view; store.set('view', view);
  document.body.dataset.view = view;
  $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
  $$('#tabbar [data-view]').forEach(b => {
    b.classList.toggle('on', b.dataset.view === view);
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('#viewTitle').textContent = t(TITLES[view]);
  (enterHooks[view] || []).forEach(fn => fn());
  render();
  if (changed) scrollTo({ top: 0 });
}

// ---------- Hinweis mit Rückgängig ----------
let toastTimer = null, toastAction = null;
export function toast(text, action, label = t('Rückgängig')) {
  $('#toastText').textContent = text;
  $('#toastBtn').hidden = !action;
  $('#toastBtn').textContent = label;
  toastAction = action || null;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; toastAction = null; }, action ? 6000 : 3000);
}
export const snapshotItems = pred => state.items.map((it, index) => ({ ...it, index })).filter(pred);

// Text in die Zwischenablage – Clipboard-API, sonst klassisch (die App läuft oft ohne HTTPS im Heimnetz)
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select(); ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

// ---------- Rückfrage (statt confirm) ----------
export function ask({ title, text = '', ok, danger = false }) {
  const d = $('#askDlg');
  $('#askTitle').textContent = title;
  $('#askText').textContent = text; $('#askText').hidden = !text;
  $('#askYes').textContent = ok;
  $('#askYes').classList.toggle('danger', danger);
  return new Promise(resolve => {
    let answer = false;
    const yes = () => { answer = true; d.close(); };
    const no = () => d.close();
    $('#askYes').onclick = yes; $('#askNo').onclick = no;
    d.addEventListener('close', () => resolve(answer), { once: true });
    d.showModal();
  });
}

// ---------- Allgemeines Setup ----------
export function setupShell() {
  translateDom();
  hydrateIcons();
  $('#toastBtn').addEventListener('click', () => {
    const a = toastAction;
    $('#toast').hidden = true; toastAction = null;
    if (a) a();
  });
  // Dialoge schließen über Hintergrund und [data-close]
  $$('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); }));
  $('#tabbar').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) go(b.dataset.view); });
  // Tastatur (iOS ohne interactive-widget): Leiste unten über der Tastatur halten
  const vv = window.visualViewport;
  if (vv) {
    const fit = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty('--kb', kb > 40 ? kb + 'px' : '0px');
    };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
  }
}
