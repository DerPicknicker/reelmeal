// Einstellungen („Mehr“): Gerät + Push, Standard-Portionen, KI-Anbindung, Märkte & Laufweg, Verbindung.
import { GROUPS, orderedGroups, learnedOrder } from '../shared/groups.js';
import { $, $$, esc, rid, icon, app, state, device, commit, onEnter, toast, api, getJSON, updateDot, updateSttStatus, store, ask } from './core.js';
import './picnic.js';
import { invalidateKnown } from './recipes.js';
import { t, tg, LANG_PREF, fmtNum } from './i18n.js';

onEnter('more', () => {
  loadMealie();
  $('#langSel').value = LANG_PREF;
  $('#deviceName').value = state.devices[device] || '';
  $('#defServings').textContent = state.settings.servings || 2;
  mkDraft = structuredClone(state.markets);
  mkSel = Math.max(0, mkDraft.findIndex(m => m.id === app.market));
  renderMarketEditor();
  loadAIStatus();
  updateDot();
});

// Sprache: gilt nur für dieses Gerät, Neustart übersetzt alles
$('#langSel').addEventListener('change', function () {
  store.set('lang', this.value);
  location.reload();
});
$('#deviceName').addEventListener('change', function () { commit({ type: 'device', device, name: this.value.trim() }); toast(t('Gerätename gespeichert')); });
$('#view-more').addEventListener('click', e => {
  const s = e.target.closest('[data-sstep]'); if (!s) return;
  const n = Math.min(20, Math.max(1, (state.settings.servings || 2) + Number(s.dataset.sstep)));
  commit({ type: 'settings', servings: n });
  $('#defServings').textContent = n;
});

// ---------- KI-Anbindung – Keys bleiben auf dem Server, hier nur "gespeichert (…abcd)" ----------
let aiStatus = null;
const aiMsg = (t, err) => { const m = $('#aiMsg'); m.innerHTML = t || ''; m.className = 'msg' + (err ? ' err' : ''); };
async function loadAIStatus() {
  aiMsg(''); $('#aiKey').value = '';
  try { aiStatus = await getJSON('/api/ai'); } catch { aiStatus = null; $('#aiHint').textContent = t('Offline – KI-Einstellungen nicht verfügbar.'); return; }
  $('#aiProv').value = aiStatus.choice;
  renderAI();
}
function renderAI() {
  if (!aiStatus) return;
  const p = $('#aiProv').value, cloud = aiStatus.providers[p];
  $('#aiCloud').hidden = !cloud;
  if (cloud) {
    $('#aiKey').placeholder = cloud.keySet ? t('gespeichert ({hint})', { hint: cloud.hint }) + (cloud.fromEnv ? t(' – aus .env') : '') : { claude: 'sk-ant-…', openai: 'sk-…', deepseek: 'sk-…' }[p];
    $('#aiKeyDel').hidden = !cloud.keySet || cloud.fromEnv;
    $('#aiModel').placeholder = cloud.defaultModel;
    if (document.activeElement !== $('#aiModel')) $('#aiModel').value = cloud.model;
  }
  const now = aiStatus.label ? t('Aktiv: {label}.', { label: aiStatus.label }) : t('Aktiv: keine KI.');
  const extra = {
    auto: t('Automatisch: Ollama, falls eingerichtet, sonst der erste Anbieter mit Key.'),
    ollama: aiStatus.ollama ? t('Läuft auf deinem Server ({model}) – nichts verlässt das Haus.', { model: aiStatus.ollama.model }) : t('Ollama ist nicht eingerichtet (OLLAMA_URL).'),
    claude: t('Rezepte, Screenshots und Mitschriften gehen an Anthropic.'),
    openai: t('Rezepte, Screenshots und Mitschriften gehen an OpenAI.'),
    deepseek: t('Rezepte und Mitschriften gehen an DeepSeek (China). Kein Screenshot-Import – DeepSeek liest keine Bilder.'),
    off: t('Ohne KI: nur Rezeptseiten mit Rezept-Daten (z. B. Chefkoch), Spracheingabe per Regeln.')
  }[p];
  $('#aiHint').textContent = `${now} ${extra}${cloud ? t(' Der Key wird nur auf dem Server gespeichert.') : ''}`;
}
$('#aiProv').addEventListener('change', () => { aiMsg(''); $('#aiKey').value = ''; renderAI(); });
function aiForm() {
  const p = $('#aiProv').value, body = { provider: p };
  if (aiStatus?.providers[p]) {
    body.model = $('#aiModel').value.trim();
    if ($('#aiKey').value.trim()) body.key = $('#aiKey').value.trim();
  }
  return body;
}
$('#aiTest').addEventListener('click', async function () {
  this.disabled = true; aiMsg(`<span class="spinner"></span>${t('Teste …')}`);
  try {
    const r = await api('/api/ai/test', aiForm());
    aiMsg(esc(t('✓ {label} antwortet ({s} s): {items}', { label: r.label, s: fmtNum(r.ms / 1000), items: r.items.join(', ') || t('leer') })));
  } catch (e) { aiMsg(esc(e.message), true); }
  this.disabled = false;
});
$('#aiSave').addEventListener('click', async function () {
  this.disabled = true;
  try {
    aiStatus = await api('/api/ai', aiForm());
    app.ai = !!aiStatus.active; updateSttStatus(aiStatus); invalidateKnown();
    $('#aiKey').value = ''; renderAI();
    aiMsg(aiStatus.label ? esc(t('Gespeichert – {label}.', { label: aiStatus.label })) : t('Gespeichert – KI ist aus.'), !aiStatus.label && $('#aiProv').value !== 'off');
  } catch (e) { aiMsg(esc(e.message), true); }
  this.disabled = false;
});
$('#aiKeyDel').addEventListener('click', async () => {
  const p = $('#aiProv').value;
  if (!await ask({ title: t('Gespeicherten {name}-Key löschen?', { name: $('#aiProv').selectedOptions[0].text }), ok: t('Löschen'), danger: true })) return;
  try { aiStatus = await api('/api/ai', { target: p, key: '' }); app.ai = !!aiStatus.active; updateSttStatus(aiStatus); renderAI(); aiMsg(t('Key gelöscht.')); }
  catch (e) { aiMsg(esc(e.message), true); }
});

// ---------- Mealie – Token bleibt auf dem Server, hier nur "gespeichert (…abcd)" ----------
let mlStatus = null;
const mlMsg = (txt, err) => { const m = $('#mlMsg'); m.textContent = txt || ''; m.className = 'msg' + (err ? ' err' : ''); };
async function loadMealie() {
  mlMsg(''); $('#mlToken').value = '';
  try { mlStatus = await getJSON('/api/mealie'); } catch { $('#mlHint').textContent = t('Offline – KI-Einstellungen nicht verfügbar.'); return; }
  renderMealie();
}
function renderMealie() {
  const s = mlStatus;
  if (document.activeElement !== $('#mlUrl')) $('#mlUrl').value = s.url || '';
  $('#mlToken').placeholder = s.tokenSet ? t('gespeichert ({hint})', { hint: s.hint }) + (s.tokenFromEnv ? t(' – aus .env') : '') : t('Token einfügen');
  $('#mlTokenDel').hidden = !s.tokenSet || s.tokenFromEnv;
  $('#mlHint').textContent = !s.url ? t('Nicht eingerichtet.') : (s.tokenSet ? t('Eingerichtet.') : t('Ohne Token – nur öffentliche Rezepte.')) + t(' Der Token wird nur auf dem Server gespeichert.');
}
async function saveMealieCfg(body, done) {
  $('#mlSave').disabled = true; mlMsg(t('Teste …'));
  try {
    mlStatus = await api('/api/mealie', body);
    invalidateKnown(); app.mealie = !!mlStatus.url; $('#mlToken').value = '';
    renderMealie();
    mlMsg(mlStatus.url ? t('✓ Verbunden – {n} Rezepte in Mealie.', { n: mlStatus.total ?? 0 }) : done);
  } catch (e) { mlMsg(e.message, true); }
  $('#mlSave').disabled = false;
}
$('#mlSave').addEventListener('click', () => {
  const body = { url: $('#mlUrl').value.trim() };
  if ($('#mlToken').value.trim()) body.token = $('#mlToken').value.trim();
  saveMealieCfg(body, t('Gespeichert – Mealie ist aus.'));
});
$('#mlTokenDel').addEventListener('click', async () => {
  if (!await ask({ title: t('Gespeicherten Mealie-Token löschen?'), ok: t('Löschen'), danger: true })) return;
  saveMealieCfg({ token: '' }, t('Token gelöscht.'));
});

// ---------- Märkte & Laufweg ----------
let mkDraft = [], mkSel = 0, mkTab = 'lebensmittel';
function renderMarketEditor() {
  $('#mkSel').innerHTML = mkDraft.map((m, i) => `<option value="${i}">${esc(m.name)}</option>`).join('');
  const m = mkDraft[mkSel];
  $('#mkSel').disabled = $('#mkName').disabled = $('#mkDel').disabled = !m;
  $$('#mkTabs button').forEach(b => b.classList.toggle('on', b.dataset.mtab === mkTab));
  if (!m) { $('#mkOrder').innerHTML = `<li><span>${t('Noch kein Markt angelegt.')}</span></li>`; $('#mkLearn').hidden = true; return; }
  $('#mkSel').value = mkSel; $('#mkName').value = m.name;
  const order = orderedGroups(mkTab, m);
  $('#mkOrder').innerHTML = order.map((g, i) =>
    `<li><span>${esc(tg(g))}</span><button type="button" class="icon-btn" data-mv="${i}" data-d="-1" aria-label="${esc(t('{g} nach oben', { g: tg(g) }))}"${i ? '' : ' disabled'}>${icon('up')}</button>` +
    `<button type="button" class="icon-btn" data-mv="${i}" data-d="1" aria-label="${esc(t('{g} nach unten', { g: tg(g) }))}"${i < order.length - 1 ? '' : ' disabled'}>${icon('chevron')}</button></li>`
  ).join('');
  const l = learnedOrder(state.learn[m.id], mkTab);
  $('#mkLearn').hidden = !(l.order && l.trips >= 2 && l.order.join() !== order.join());
  $('#mkLearn').textContent = t('Gelernte Reihenfolge übernehmen (aus {n} Einkäufen)', { n: l.trips });
  $('#mkLearn').dataset.order = JSON.stringify(l.order || []);
}
$('#mkSel').addEventListener('change', function () { mkSel = +this.value; renderMarketEditor(); });
$('#mkName').addEventListener('input', function () { if (mkDraft[mkSel]) { mkDraft[mkSel].name = this.value; $('#mkSel').options[mkSel].text = this.value || 'Markt'; } });
$('#mkTabs').addEventListener('click', e => { const b = e.target.closest('[data-mtab]'); if (b) { mkTab = b.dataset.mtab; renderMarketEditor(); } });
$('#mkOrder').addEventListener('click', e => {
  const b = e.target.closest('[data-mv]'); if (!b) return;
  const m = mkDraft[mkSel], order = orderedGroups(mkTab, m), i = +b.dataset.mv, j = i + Number(b.dataset.d);
  [order[i], order[j]] = [order[j], order[i]];
  m.order = { ...m.order, [mkTab]: order };
  renderMarketEditor();
});
$('#mkLearn').addEventListener('click', function () {
  const m = mkDraft[mkSel];
  m.order = { ...m.order, [mkTab]: JSON.parse(this.dataset.order) };
  renderMarketEditor();
});
$('#mkAdd').addEventListener('click', () => {
  mkDraft.push({ id: rid(), name: t('Neuer Markt'), order: { lebensmittel: [...GROUPS.lebensmittel], haushalt: [...GROUPS.haushalt] } });
  mkSel = mkDraft.length - 1; renderMarketEditor(); $('#mkName').select();
});
$('#mkDel').addEventListener('click', async () => {
  if (!mkDraft[mkSel] || !await ask({ title: t('Markt „{name}“ löschen?', { name: mkDraft[mkSel].name }), ok: t('Löschen'), danger: true })) return;
  mkDraft.splice(mkSel, 1); mkSel = 0; renderMarketEditor();
});
$('#mkSave').addEventListener('click', () => {
  commit({ type: 'markets', markets: mkDraft });
  toast(t('Märkte gespeichert'));
});

// ---------- Push-Benachrichtigungen ----------
const pushBtn = $('#pushBtn'), pushHint = $('#pushHint');
function keyBytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
function showPush(on) {
  pushBtn.hidden = false;
  pushBtn.setAttribute('aria-checked', on);
  $('#pushState').textContent = t(on ? 'An' : 'Aus');
  pushBtn.dataset.on = on ? '1' : '';
}
const sendSub = sub => api('/api/push/subscribe', { subscription: sub.toJSON(), device });
if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
  navigator.serviceWorker.ready.then(reg => reg.pushManager.getSubscription()).then(sub => {
    showPush(!!sub && Notification.permission === 'granted');
    if (sub) sendSub(sub).catch(() => {});
  });
  pushBtn.addEventListener('click', async () => {
    pushBtn.disabled = true;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      let on;
      if (pushBtn.dataset.on) {
        if (sub) { await api('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
        on = false;
      } else {
        if (await Notification.requestPermission() !== 'granted') throw new Error(t('Benachrichtigungen sind für diese Seite blockiert – in den Browser- bzw. App-Einstellungen erlauben.'));
        const s = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes((await getJSON('/api/push/key')).key) });
        await sendSub(s);
        on = true;
      }
      showPush(on);
      pushHint.hidden = !on;
      pushHint.textContent = on ? t('Du bekommst eine Nachricht, wenn andere etwas ändern – gesammelt, sobald 30 Sekunden nichts mehr passiert.') : '';
    } catch (e) { pushHint.hidden = false; pushHint.textContent = e.message; }
    pushBtn.disabled = false;
  });
} else if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) {
  pushHint.hidden = false;
  pushHint.textContent = t('Für Benachrichtigungen die Seite zum Home-Bildschirm hinzufügen und von dort öffnen.');
}
