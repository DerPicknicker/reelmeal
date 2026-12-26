// Rezepte: Bibliothek (gemerkt + Mealie), Import (Link, Video, Foto) und EIN Rezept-Blatt für alles –
// Import, gemerkt, Mealie und die Zutaten aus dem Essensplan.
import { GROUPS, classify, nameKey } from '../shared/groups.js';
import { scaleNote, addLabel, parseNote } from '../shared/qty.js';
import { $, $$, esc, rid, icon, app, state, commit, onEnter, toast, api, getJSON, go, isoDate, fmtDay, store, ask } from './core.js';
import { t, LANG } from './i18n.js';
import { setupImportQueue } from './importqueue.js';
import { openRecipeShare } from './recipe-share.js';

// ---------- Bekannte Rezepte (zwischengespeichert) ----------
let known = null, knownAt = 0;
export function fetchKnown(force) {
  if (!force && known && Date.now() - knownAt < 60000) return Promise.resolve(known);
  return getJSON('/api/recipes').then(d => { known = d; knownAt = Date.now(); return d; });
}
export const invalidateKnown = () => { known = null; };
export function knownOptions(d, placeholder) {
  const grp = (label, kind, list) => list && list.length
    ? `<optgroup label="${esc(label)}">${list.map(r => `<option value="${kind}/${esc(r.id)}">${esc(r.title)}</option>`).join('')}</optgroup>` : '';
  return `<option value="">${placeholder}</option>` + grp(t('Meine Rezepte'), 'saved', d.saved) + grp('Mealie', 'mealie', d.mealie);
}
export function knownInfo(d) {
  const none = !(d.saved && d.saved.length) && !(d.mealie && d.mealie.length);
  return d.mealieError || (none ? t('Noch keine Rezepte – unter „Rezepte“ einen Link einfügen.') : '');
}

function sourceInfo(src) {
  if (!src) return null;
  if (/^mealie:/.test(src)) return { label: 'Mealie', icon: 'book' };
  try {
    const h = new URL(src).hostname.replace(/^www\./, '');
    if (/instagram\./.test(h)) return { label: 'Instagram', icon: 'video', url: src };
    if (/youtu/.test(h)) return { label: 'YouTube', icon: 'video', url: src };
    if (/tiktok\./.test(h)) return { label: 'TikTok', icon: 'video', url: src };
    return { label: h, icon: 'globe', url: src };
  } catch { return null; }
}

// ---------- Bibliothek ----------
// Foto des Gerichts, darunter das Symbol – lädt das Bild nicht, bleibt das Symbol stehen
const pic = (src, ic) => `<span class="rec-ic">${icon(ic)}${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : ''}</span>`;
$('#recList').addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
async function renderLibrary(force) {
  const box = $('#recList');
  if (!known) box.innerHTML = `<p class="msg"><span class="spinner"></span>${t('Rezepte werden geladen …')}</p>`;
  let d;
  try { d = await fetchKnown(force); } catch { box.innerHTML = `<p class="msg err">${t('Offline – Rezepte nicht verfügbar.')}</p>`; return; }
  const q = $('#recSearch').value.trim().toLowerCase();
  const match = r => !q || r.title.toLowerCase().includes(q);
  const saved = (d.saved || []).filter(match), mealie = (d.mealie || []).filter(match);
  let html = '';
  if (saved.length) {
    html += `<h3 class="sec">${t('Meine Rezepte')} <small>${saved.length}</small></h3><div class="group">` + saved.map(r => {
      const s = sourceInfo(r.source);
      const meta = [r.servings ? t('{n} Port.', { n: r.servings }) : '', t('{n} Zutaten', { n: r.count }), r.steps ? t('{n} Schritte', { n: r.steps }) : ''].filter(Boolean).join(' · ');
      return `<button class="rec" data-rec="saved/${esc(r.id)}">${pic(r.thumb || r.image, s?.icon || 'book')}` +
        `<span class="txt">${esc(r.title)}<small>${esc(meta)}${s ? ` · ${esc(s.label)}` : ''}</small></span>${icon('right')}</button>`;
    }).join('') + '</div>';
  }
  if (mealie.length) {
    html += `<h3 class="sec">Mealie <small>${mealie.length}</small></h3><div class="group">` + mealie.map(r =>
      `<button class="rec" data-rec="mealie/${esc(r.id)}">${pic(r.thumb, 'book')}<span class="txt">${esc(r.title)}</span>${icon('right')}</button>`
    ).join('') + '</div>';
  }
  if (d.mealieError) html += `<p class="hint center">${esc(d.mealieError)}</p>`;
  if (!html) html = q ? `<p class="empty-s">${esc(t('Kein Rezept mit „{q}“.', { q }))}</p>` : `<div class="empty">${icon('book')}<b>${t('Noch keine Rezepte')}</b><span>${t('Oben einen Link einfügen – oder aus Instagram/YouTube teilen.')}</span></div>`;
  box.innerHTML = html;
}
onEnter('recipes', () => renderLibrary(true));
$('#recSearch').addEventListener('input', () => renderLibrary());
$('#recList').addEventListener('click', e => { const b = e.target.closest('[data-rec]'); if (b) openRecipeRef(b.dataset.rec); });

// ---------- Import ----------
const impMsg = (message, error = false) => {
  const box = $('#impMsg');
  box.textContent = message;
  box.className = 'msg' + (error ? ' err' : '');
};
const queue = setupImportQueue({
  review: (recipe, entry) => showRecipe(recipe, { kind: 'import', source: entry.url, queueId: entry.id }),
  report: impMsg,
  canAutoOpen: () => !document.querySelector('dialog[open]')
});
$('#impForm').addEventListener('submit', async e => {
  e.preventDefault();
  const field = $('#impUrl'), text = field.value;
  if (!text.trim()) { field.focus(); return; }
  if (await queue.enqueue(text, { open: true }) && field.value === text) field.value = '';
});
$('#impShot').addEventListener('click', () => $('#impFile').click());
$('#impFile').addEventListener('change', async function () {
  const file = this.files?.[0];
  this.value = '';
  if (!file) return;
  const button = $('#impShot');
  button.disabled = true;
  impMsg(t('Foto wird gelesen …'));
  try {
    const image = await shrink(file).catch(() => { throw new Error(t('Bild konnte nicht geladen werden.')); });
    const result = await api('/api/import', { image });
    if (!result.items?.length) throw new Error(t('Keine Zutaten gefunden.'));
    impMsg('');
    const open = () => showRecipe(result, { kind: 'import' });
    const currentDialog = document.querySelector('dialog[open]');
    if (currentDialog) currentDialog.addEventListener('close', open, { once: true });
    else open();
  } catch (error) {
    impMsg(navigator.onLine ? error.message : t('Offline – zum Importieren wird eine Verbindung gebraucht.'), true);
  } finally { button.disabled = false; }
});
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(); };
    img.src = url;
  });
}
export function importSharedLink(link) {
  go('recipes');
  queue.enqueue(link, { open: true });
}

// ---------- Rezept-Blatt ----------
// from.kind: import | saved | mealie | week
const dlg = $('#recipeDlg');
let cur = null;
const rMsg = (t, err) => { const m = $('#rMsg'); m.innerHTML = t || ''; m.className = 'msg' + (err ? ' err' : ''); };
const onListNow = name => state.items.some(i => !i.checked && i.tab === 'lebensmittel' && nameKey(i.name) === nameKey(name));

export function showRecipe(r, from) {
  const week = from.kind === 'week';
  const base = !week && Number(r.servings) > 0 ? Number(r.servings) : null;
  cur = {
    r, from, base,
    servings: base ? (from.servings || base) : null,
    mult: 1, // ohne Portionsangabe im Rezept: Faktor (×½ … ×10)
    sel: r.items.map(it => !it.pantry && !(it.onList ?? onListNow(it.name))),
    done: restoreDone(from, r.steps?.length || 0)
  };
  $('#rTitle').textContent = r.title || t('Rezept');
  const img = $('#rImg');
  img.hidden = !r.image;
  if (r.image) img.src = r.image; else img.removeAttribute('src');
  // Herkunft
  const meta = [];
  const s = sourceInfo(r.source || from.source);
  if (from.kind === 'saved') meta.push(`<span class="tag">${t('Gemerkt')}</span>`);
  if (from.kind === 'mealie') meta.push('<span class="tag">Mealie</span>');
  if (r.video) {
    const v = r.video, dur = v.duration ? ` · ${Math.floor(v.duration / 60)}:${String(Math.round(v.duration % 60)).padStart(2, '0')} min` : '';
    meta.push(`${icon('video')}<span>${esc(v.uploader || t('Video'))}${dur}</span>`);
  }
  if (s?.url) meta.push(`<a href="${esc(s.url)}" target="_blank" rel="noopener">${icon(s.icon)}${esc(s.label)}${icon('external')}</a>`);
  $('#rMeta').innerHTML = meta.join('');
  $('#rMeta').hidden = !meta.length;
  $('#rIntro').innerHTML = r.intro || '';
  $('#rCalories').open = false;
  $('#rServRow').hidden = week;
  $('#rServLabel').textContent = t(base ? 'Portionen' : 'Menge');
  $('#rServBase').textContent = base ? t('(Rezept für {n})', { n: base }) : t('(Portionen im Rezept unbekannt)');
  // Zubereitung + Mitschrift
  const steps = r.steps || [];
  $('#rStepsBox').hidden = !steps.length;
  $('#rStepsN').textContent = steps.length ? t('({n} Schritte)', { n: steps.length }) : '';
  // Kochansicht per Link (z. B. Küchen-Display): Zubereitung gleich unter den Portionen und aufgeklappt
  const cook = !!from.cook && steps.length > 0;
  dlg.classList.toggle('cook-list', cook);
  if (cook) $('#rServRow').after($('#rStepsBox')); else $('#rItemsHint').after($('#rStepsBox'));
  $('#rStepsBox').open = cook;
  setCookMode(false);
  $('#rTransBox').hidden = !r.video?.transcript;
  $('#rTrans').textContent = r.video?.transcript || '';
  $('#rRescan').hidden = week || !/^https?:\/\//i.test(s?.url || '');
  $('#rRescan').disabled = false;
  // Merken / Löschen
  $('#rSaveRow').hidden = !(from.kind === 'import' || from.kind === 'mealie');
  $('#rSave').checked = from.kind === 'import';
  $('#rSaveLabel').textContent = t(from.kind === 'mealie' ? 'Auch in meinen Rezepten speichern (mit meiner Auswahl)' : 'Beim Hinzufügen zur Liste auch speichern');
  $('#rSaveOnly').hidden = from.kind !== 'import';
  $('#rDelete').hidden = from.kind !== 'saved';
  $('#rShare').hidden = week || (!r.items?.length && !r.steps?.length);
  $('#rPlan').hidden = week;
  $('#rItemsHint').hidden = week;
  rMsg('');
  renderIngredients();
  if (!dlg.open) dlg.showModal();
  $('#rTitle').focus();
  $('#recipeDlg .dlg-body').scrollTop = 0;
}

$('#rRescan').addEventListener('click', async () => {
  const current = cur, button = $('#rRescan');
  if (!current || button.hidden || button.disabled) return;
  button.disabled = true;
  rMsg('');
  try {
    const queued = await queue.enqueue(current.r.source || current.from.source, {
      open: true,
      rescan: true,
      onReport: (message, error) => { if (cur === current && dlg.open) rMsg(esc(message), error); }
    });
    if (queued && cur === current && dlg.open) {
      dlg.close();
      go('recipes');
    }
  } finally { if (cur === current) button.disabled = false; }
});

// A viewport-sized recipe view also works in installed apps and browsers without the Fullscreen API.
let cookIndex = 0;
function setCookMode(active) {
  dlg.classList.toggle('cook', active);
  $('#cookWorkspace').hidden = $('#cookControls').hidden = !active;
  $('#rCook').hidden = !cur?.r.steps?.length;
  $('#rCookLabel').textContent = t(active ? 'Vollbild verlassen' : 'Vollbild kochen');
  if (!active && cur) $('#rDelete').hidden = cur.from.kind !== 'saved';
  if (!active) return;
  $('#rDelete').hidden = true;
  const first = cur.r.steps.findIndex((_, i) => !cur.done.has(i));
  cookIndex = first < 0 ? 0 : first;
  const photo = $('#cookImage');
  // Handy: gibt es Videobilder zu den Schritten, bekommen die den Platz statt des Rezeptfotos
  photo.hidden = !cur.r.image || (cur.r.frames?.length > 0 && !matchMedia('(min-width: 760px)').matches);
  if (cur.r.image) photo.src = cur.r.image; else photo.removeAttribute('src');
  $('#cookIngredients').open = matchMedia('(min-width: 760px)').matches;
  $('#cookServings').textContent = cur.base ? t('{n} Portionen', { n: cur.servings }) : fmtMult(cur.mult);
  $('#cookItems').innerHTML = cur.r.items.map(it =>
    `<li><span>${esc(it.name)}</span><b>${esc(scaleNote(it.note, factor()))}</b></li>`).join('');
  renderCookStep(true);
}
function renderCookStep(focus = false) {
  const count = cur.r.steps.length, title = $('#cookStepTitle');
  $('#cookProgress').textContent = t('Schritt {n} von {total}', { n: cookIndex + 1, total: count });
  $('#cookCompleted').textContent = t('{n} von {total} erledigt', { n: cur.done.size, total: count });
  $('#cookBar').max = count;
  $('#cookBar').value = cur.done.size;
  title.innerHTML = stepHtml(cur.r.steps[cookIndex], factor());
  const chips = stepChips(cur.r.steps[cookIndex], stepKeys());
  $('#cookStepIngs').innerHTML = chips;
  $('#cookStepIngs').hidden = !chips;
  const frame = cur.r.frames?.find(frame => frame.step === cookIndex);
  $('#cookFrame').hidden = !frame;
  const image = $('#cookFrameImage');
  if (frame) {
    if (image.getAttribute('src') !== frame.image) image.src = frame.image;
    const seconds = Math.floor(frame.time);
    $('#cookFrameCaption').textContent = t('Videobild · {time}', {
      time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    });
  } else image.removeAttribute('src');
  $('#cookBack').disabled = cookIndex === 0;
  $('#cookNext').disabled = cookIndex === count - 1;
  $('#cookDone').setAttribute('aria-pressed', cur.done.has(cookIndex));
  if (focus) { title.focus({ preventScroll: true }); $('.cook-panel').scrollIntoView({ block: 'nearest' }); }
}
function moveCookStep(delta) {
  const next = cookIndex + delta;
  if (next < 0 || next >= cur.r.steps.length) return;
  cookIndex = next;
  renderCookStep(true);
}
$('#rCook').addEventListener('click', () => setCookMode(!dlg.classList.contains('cook')));
$('#cookFrameImage').addEventListener('error', () => { $('#cookFrame').hidden = true; });
$('#cookImage').addEventListener('error', e => { e.target.hidden = true; });
$('#cookBack').addEventListener('click', () => moveCookStep(-1));
$('#cookNext').addEventListener('click', () => moveCookStep(1));
$('#cookDone').addEventListener('click', () => {
  const done = !cur.done.has(cookIndex);
  if (done) cur.done.add(cookIndex); else cur.done.delete(cookIndex);
  saveDone();
  renderSteps();
  // Abgehakt: gleich weiter zum nächsten Schritt (beim letzten stehen bleiben)
  if (done && cookIndex < cur.r.steps.length - 1) moveCookStep(1); else renderCookStep();
});
dlg.addEventListener('cancel', e => {
  if (!dlg.classList.contains('cook')) return;
  e.preventDefault();
  setCookMode(false);
  $('#rCook').focus();
});
dlg.addEventListener('keydown', e => {
  if (!dlg.classList.contains('cook') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  moveCookStep(e.key === 'ArrowRight' ? 1 : -1);
});

$('#rImg').addEventListener('error', e => { e.target.hidden = true; });

function factor() { return cur.base && cur.servings ? cur.servings / cur.base : cur.mult || 1; }
const fmtMult = m => '×' + (Math.floor(m) || '') + (m % 1 ? '½' : ''); // ×½, ×1, ×1½ …
const calorieScope = {
  serving: '{n} kcal pro Portion', recipe: '{n} kcal für das ganze Rezept',
  '100g': '{n} kcal pro 100 g', unknown: '{n} kcal (Bezugsmenge unbekannt)'
};
const calorieConfidence = { high: 'Hoch', medium: 'Mittel', low: 'Niedrig' };
const calorieSource = {
  caption: 'Videobeschreibung', transcript: 'Video-Mitschrift', text: 'Rezepttext',
  structured: 'Nährwertangabe der Rezeptseite', screenshot: 'Text im Screenshot'
};
const caloriesFormat = n => new Intl.NumberFormat(LANG, { maximumFractionDigits: 1 }).format(n);
function renderCalories() {
  const cal = cur.r.calories;
  const scope = calorieScope[cal?.scope], source = calorieSource[cal?.source];
  const confidence = calorieConfidence[cal?.confidence];
  $('#rCalories').hidden = !(cal && scope && source && confidence && Number.isFinite(cal.kcal));
  if ($('#rCalories').hidden) return;
  $('#rCalValue').textContent = t(scope, { n: caloriesFormat(cal.kcal) });
  $('#rCalConfidence').textContent = t('Quellensicherheit: {level}', { level: t(confidence) });
  const assessment = t(cal.method === 'model' ? 'KI-Bewertung' : 'Quellenangabe');
  $('#rCalSource').textContent = `${t(source)} · ${assessment}`;
  $('#rCalQuote').textContent = cal.quote;
  const scaled = $('#rCalScaled');
  const scaleTotal = cal.scope === 'recipe' && cur.base && cur.servings !== cur.base;
  scaled.hidden = !scaleTotal;
  if (scaleTotal) scaled.textContent = t('Umgerechnet auf {n} Portionen: {kcal} kcal', {
    n: cur.servings, kcal: caloriesFormat(cal.kcal * factor())
  });
}
function renderIngredients() {
  const f = factor();
  $('#rServ').textContent = cur.base ? cur.servings || '' : fmtMult(cur.mult);
  $('#rItems').innerHTML = cur.r.items.map((it, n) => {
    const on = it.onList ?? onListNow(it.name);
    const note = scaleNote(it.note, f);
    const sub = [note ? esc(note) : '', on ? `<span class="onlist">${t('steht schon drauf')}</span>` : '', it.pantry && !on ? `<span class="pantry">${t('Vorrat')}</span>` : ''].filter(Boolean).join(' · ');
    return `<div class="row${cur.sel[n] ? '' : ' off'}"><label class="item"><input type="checkbox" data-n="${n}"${cur.sel[n] ? ' checked' : ''}>` +
      `<span class="box">${icon('check')}</span><span class="txt">${esc(it.name)}${sub ? `<small>${sub}</small>` : ''}</span></label></div>`;
  }).join('');
  updateAdd();
  renderSteps();
  renderCalories();
}
function updateAdd() {
  const n = cur.sel.filter(Boolean).length;
  $('#rAdd').textContent = n ? t('{n} auf die Liste', { n }) : t('Nichts ausgewählt');
  $('#rAdd').disabled = !n;
  $('#rToggleAll').textContent = t(n === cur.sel.length ? 'Keine' : 'Alle');
}
$('#rItems').addEventListener('change', e => {
  const n = e.target.dataset.n; if (n == null) return;
  cur.sel[+n] = e.target.checked;
  e.target.closest('.row').classList.toggle('off', !e.target.checked);
  updateAdd();
});
$('#rToggleAll').addEventListener('click', () => {
  if (!cur) return; // Rezept lädt noch
  const all = cur.sel.every(Boolean);
  cur.sel = cur.sel.map(() => !all);
  renderIngredients();
});
dlg.addEventListener('click', e => {
  const s = e.target.closest('[data-rstep]'); if (!s || !cur) return;
  if (cur.base && cur.servings) cur.servings = Math.min(40, Math.max(1, cur.servings + Number(s.dataset.rstep)));
  else cur.mult = Math.min(10, Math.max(0.5, cur.mult + Number(s.dataset.rstep) / 2));
  renderIngredients();
});

// ---------- Zubereitung: Schritte abhaken, Zutaten mit Menge je Schritt ----------
// Erledigte Schritte merkt sich das Gerät pro Rezept für 12 Stunden (übersteht ein Neuladen beim Kochen).
const refOf = from => (from.kind === 'saved' || from.kind === 'mealie') && from.id ? `${from.kind}/${from.id}` : null;
function restoreDone(from, stepCount) {
  const c = store.get('cook', null), ref = refOf(from);
  return new Set(ref && c && c.ref === ref && Date.now() - c.at < 12 * 3600e3 && Array.isArray(c.done)
    ? c.done.filter(n => Number.isInteger(n) && n >= 0 && n < stepCount) : []);
}
function saveDone() {
  const ref = refOf(cur.from);
  if (ref) store.set('cook', { ref, done: [...cur.done], at: Date.now() });
}

// Mengen im Schritttext ("300 g Wasser") mitrechnen – nur Gewicht, Volumen und Löffel, nie Zeit oder Temperatur
const AMOUNT_RE = /(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|[½¼¾⅓⅔⅛])\s*(kg|g|ml|l|cl|dl|EL|TL)(?![A-Za-zÄÖÜäöüß])/g;
function stepHtml(text, f) {
  if (f === 1) return esc(text);
  let out = '', last = 0;
  for (const m of text.matchAll(AMOUNT_RE)) {
    out += esc(text.slice(last, m.index)) + `<b class="amt">${esc(scaleNote(`${m[1]} ${m[2]}`, f))}</b>`;
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}
// Dasselbe als reiner Text (für Teilen und PDF)
function stepPlain(text, f) {
  return f === 1 ? text : text.replace(AMOUNT_RE, (m, amount, unit) => scaleNote(`${amount} ${unit}`, f));
}

// ---------- Rezept teilen ----------
function introText(html) {
  if (!html) return '';
  const div = document.createElement('div');
  div.innerHTML = html;
  return (div.textContent || '').replace(/\s+/g, ' ').trim();
}
function shareData() {
  const f = factor(), r = cur.r, src = sourceInfo(r.source || cur.from.source);
  return {
    title: r.title || t('Rezept'),
    servings: cur.base ? cur.servings : null,
    intro: introText(r.intro),
    items: r.items.map(it => ({ name: it.name, note: it.note ? scaleNote(it.note, f) : '' })),
    steps: (r.steps || []).map(s => stepPlain(s, f)),
    source: src?.url || '',
    image: r.image || ''
  };
}
$('#rShare').addEventListener('click', () => { if (cur) openRecipeShare(shareData()); });

// Welche Zutaten nennt ein Schritt? Über das längste Wort des Zutatennamens, mit einfacher Beugung
// ("Zwiebel" ↔ "Zwiebeln") und zusammengesetzten Wörtern ("Hähnchenschenkel" ↔ "Hähnchen").
const SKIP = /^(frisch\w*|gehackt\w*|gemahlen\w*|getrocknet\w*|gerieben\w*|groß\w*|gross\w*|klein\w*|optional|etwas|nach|geschmack|oder|ohne|liter|gramm|stück|packung\w*|dosen?|becher|bund|prisen?|esslöffel|teelöffel)$/;
const stem = w => (w.length > 5 ? w.replace(/(en|er|e|n|s)$/, '') : w);
function ingKey(name) {
  const words = name.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-zäöüß]+/).filter(w => w && !SKIP.test(w));
  if (!words.length) return null;
  const w = words.sort((a, b) => b.length - a.length)[0];
  return w.length >= 4 ? { w, s: stem(w) } : { w, short: true };
}
function stepIngredients(text, keys) {
  // Zutaten sind Substantive: nur großgeschriebene Wörter ("backen" ist kein "Backpulver")
  const words = text.split(/[^A-Za-zÄÖÜäöüß]+/).filter(w => /^[A-ZÄÖÜ]/.test(w)).map(w => w.toLowerCase());
  const hits = new Set(), loose = [];
  for (const w of words) {
    let strong = false;
    keys.forEach((k, n) => {
      if (!k) return;
      const ok = k.short ? [k.w, k.w + 'er', k.w + 'ern'].includes(w)
        : w.startsWith(k.s) || (w.length >= 5 && k.w.startsWith(stem(w)));
      if (ok) { hits.add(n); strong = true; }
    });
    if (!strong && w.length >= 5) loose.push(w);
  }
  // Wortende nur, wenn sonst nichts passt ("Wasser" → "Mineralwasser")
  for (const w of loose) keys.forEach((k, n) => { if (k && !k.short && k.w.endsWith(w)) hits.add(n); });
  return [...hits].sort((a, b) => a - b);
}

// nur Zutaten mit echter Menge ("etwas", "optional" … lassen sich nicht umrechnen)
const stepKeys = () => cur.r.items.map(it => (it.note && parseNote(it.note).terms.length ? ingKey(it.name) : null));
const stepChips = (text, keys) => stepIngredients(text, keys).map(i =>
  `<span class="r-ing">${esc(cur.r.items[i].name)} <b>${esc(scaleNote(cur.r.items[i].note, factor()))}</b></span>`).join('');
function renderSteps() {
  const steps = cur.r.steps || [];
  if (!steps.length) return;
  const f = factor(), keys = stepKeys();
  $('#rSteps').innerHTML = steps.map((x, n) => {
    const ings = stepChips(x, keys);
    const done = cur.done.has(n);
    return `<li class="step${done ? ' done' : ''}" data-step="${n}" role="checkbox" aria-checked="${done}" tabindex="0">` +
      `<span class="st">${stepHtml(x, f)}</span>${ings ? `<span class="r-ings">${ings}</span>` : ''}</li>`;
  }).join('');
  $('#rStepsDone').textContent = cur.done.size ? ' · ' + t('{n} erledigt', { n: cur.done.size }) : '';
}
function toggleStep(li) {
  const n = Number(li.dataset.step);
  if (cur.done.has(n)) cur.done.delete(n); else cur.done.add(n);
  saveDone();
  renderSteps();
}
$('#rSteps').addEventListener('click', e => { const li = e.target.closest('[data-step]'); if (li && cur) toggleStep(li); });
$('#rSteps').addEventListener('keydown', e => {
  const li = e.target.closest('[data-step]');
  if (li && cur && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const n = li.dataset.step; toggleStep(li); $(`#rSteps [data-step="${n}"]`)?.focus(); }
});

// Gemerkte Rezepte speichern (abgewählte Zutaten gelten künftig als Vorrat) – gibt die ID zurück.
// Was nur abgewählt ist, weil es gerade auf der Liste steht, wird dadurch nicht zum Vorrat.
async function saveRecipe() {
  const { r, from } = cur;
  const pantry = (it, n) => cur.sel[n] ? false : (it.onList ?? onListNow(it.name)) ? !!it.pantry : true;
  const res = await api('/api/recipes', {
    title: r.title, servings: cur.base, steps: r.steps, frames: r.frames, calories: r.calories || null, image: r.image || undefined,
    source: from.source || (r.source && !/^mealie:/.test(r.source) ? r.source : ''),
    items: r.items.map((it, n) => ({ name: it.name, note: it.note, group: it.group, pantry: pantry(it, n) }))
  });
  invalidateKnown();
  if (from.queueId) queue.saved(from.queueId);
  return res.id;
}
const wantsSave = () => cur.from.kind === 'saved' || (!$('#rSaveRow').hidden && $('#rSave').checked);

$('#rAdd').addEventListener('click', () => {
  if (!cur) return;
  const { r, from } = cur, week = from.kind === 'week', f = factor();
  const label = week ? '' : (r.title || '').slice(0, 60);
  const items = [];
  r.items.forEach((it, n) => {
    if (!cur.sel[n]) return;
    const group = GROUPS.lebensmittel.includes(it.group) && it.group !== 'Sonstiges' ? it.group : classify(it.name, state.history) || 'Sonstiges';
    items.push({ id: rid(), name: state.history[nameKey(it.name)]?.name || it.name, tab: 'lebensmittel', group, recipeList: true, note: week ? it.note : addLabel(scaleNote(it.note, f), label) });
  });
  if (!items.length) return;
  if (!week && r.title && wantsSave()) saveRecipe().catch(() => {});
  commit({ type: 'add', items });
  if (week && r.dates?.length) commit({ type: 'planMark', dates: r.dates, onList: true });
  toast(t('{n} Zutaten auf die Liste gesetzt', { n: items.length }), () => items.forEach(i => commit({ type: 'delete', id: i.id })));
  dlg.close();
  app.list = 'lebensmittel'; store.set('list', 'lebensmittel');
  go('list');
});

// Nur speichern – ohne Liste oder Plan
$('#rSaveOnly').addEventListener('click', async () => {
  if (!cur || cur.from.kind !== 'import') return;
  const b = $('#rSaveOnly'); b.disabled = true;
  try {
    await saveRecipe();
    dlg.close();
    toast(t('„{title}“ in deinen Rezepten gespeichert', { title: cur.r.title || t('Rezept') }));
    if (app.view === 'recipes') renderLibrary(true);
  } catch (e) { rMsg(esc(e.message), true); }
  finally { b.disabled = false; }
});

$('#rDelete').addEventListener('click', async () => {
  if (!cur || cur.from.kind !== 'saved') return;
  if (!await ask({ title: t('„{title}“ aus deinen Rezepten löschen?', { title: cur.r.title }), ok: t('Löschen'), danger: true })) return;
  try {
    const r = await fetch('/api/recipes/saved/' + cur.from.id, { method: 'DELETE', headers: { 'x-lang': LANG } });
    if (!r.ok) throw new Error();
    invalidateKnown(); dlg.close();
    toast(t('„{title}“ gelöscht', { title: cur.r.title }));
    if (app.view === 'recipes') renderLibrary(true);
  } catch { rMsg(t('Löschen hat nicht geklappt.'), true); }
});

// Planen: Rezept auf einen Tag legen (importierte werden dafür gespeichert)
$('#rPlan').addEventListener('click', async () => {
  if (!cur) return;
  let ref;
  try {
    if (cur.from.kind === 'saved') ref = { kind: 'saved', id: cur.from.id };
    else if (cur.from.kind === 'mealie' && !$('#rSave').checked) ref = { kind: 'mealie', id: cur.from.id };
    else {
      ref = { kind: 'saved', id: await saveRecipe() };
      cur.from = { ...cur.from, kind: 'saved', id: ref.id };
      $('#rSaveRow').hidden = true; $('#rSaveOnly').hidden = true; $('#rDelete').hidden = false; // ist jetzt gemerkt – Auswahl bleibt
    }
  } catch (e) { return rMsg(esc(e.message), true); }
  openDayPicker(ref, cur.r.title, cur.servings || state.settings.servings || 2);
});

const dayDlg = $('#dayDlg');
let dayPick = null;
function openDayPicker(recipe, title, servings) {
  dayPick = { recipe, title, servings };
  $('#dayTitle').textContent = t('„{title}“ – an welchem Tag?', { title });
  const today = new Date(); today.setHours(12, 0, 0, 0);
  $('#dayList').innerHTML = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today); d.setDate(today.getDate() + i);
    const key = isoDate(d), p = state.plan[key];
    const wd = `<span class="wd">${i === 0 ? t('Heute') : i === 1 ? t('Morgen') : fmtDay(d, { weekday: 'short' })}<small>${fmtDay(d, { day: 'numeric', month: 'numeric' })}</small></span>`;
    return `<button class="day${p ? '' : ' free'}" data-pick="${key}">${wd}<span class="meal${p ? '' : ' none'}">${p ? esc(p.title) + `<small>${t('wird ersetzt')}</small>` : t('frei')}</span></button>`;
  }).join('');
  dayDlg.showModal();
}
$('#dayList').addEventListener('click', e => {
  const b = e.target.closest('[data-pick]'); if (!b || !dayPick) return;
  const date = b.dataset.pick, prev = state.plan[date];
  commit({ type: 'planSet', date, title: dayPick.title, recipe: dayPick.recipe, servings: dayPick.servings });
  dayDlg.close(); dlg.close();
  toast(t('„{title}“ für {day} geplant', { title: dayPick.title, day: fmtDay(date, { weekday: 'long', day: 'numeric', month: 'numeric' }) }), () => {
    if (prev) commit({ type: 'planSet', date, title: prev.title, recipe: prev.recipe, servings: prev.servings });
    else commit({ type: 'planDel', date });
  });
});

// Rezept aus der Bibliothek oder dem Plan öffnen ("saved/id" bzw. "mealie/slug")
export async function openRecipeRef(ref, servings, opts = {}) {
  const [kind, id] = ref.split('/');
  cur = null;
  setCookMode(false);
  $('#rImg').hidden = true;
  $('#rTitle').textContent = t('Rezept wird geladen …');
  $('#rMeta').hidden = true; $('#rCalories').hidden = true; $('#rIntro').innerHTML = ''; $('#rItems').innerHTML = ''; $('#rServRow').hidden = true;
  $('#rStepsBox').hidden = $('#rTransBox').hidden = $('#rRescan').hidden = $('#rSaveRow').hidden = $('#rDelete').hidden = $('#rShare').hidden = true;
  $('#rAdd').disabled = true; $('#rPlan').hidden = true;
  rMsg(`<span class="spinner"></span>${t('Wird geladen …')}`);
  if (!dlg.open) dlg.showModal();
  try {
    const r = await getJSON('/api/recipes/' + ref);
    showRecipe(r, { kind, id, servings, cook: !!opts.cook });
  } catch (e) { rMsg(esc(e.message), true); }
}

// Zutaten mehrerer geplanter Tage (vom Server zusammengerechnet)
export async function showPlanIngredients(dates) {
  cur = null;
  setCookMode(false);
  $('#rImg').hidden = true;
  $('#rTitle').textContent = t('Zutaten für den Plan');
  $('#rMeta').hidden = true; $('#rCalories').hidden = true; $('#rIntro').innerHTML = ''; $('#rItems').innerHTML = ''; $('#rServRow').hidden = true;
  $('#rStepsBox').hidden = $('#rTransBox').hidden = $('#rRescan').hidden = $('#rSaveRow').hidden = $('#rDelete').hidden = $('#rShare').hidden = true;
  $('#rAdd').disabled = true; $('#rPlan').hidden = true;
  rMsg(`<span class="spinner"></span>${t('Zutaten werden zusammengestellt …')}`);
  if (!dlg.open) dlg.showModal();
  try {
    const r = await api('/api/plan/ingredients', { dates });
    const ok = r.meals.filter(m => !m.error), bad = r.meals.filter(m => m.error);
    const day = ds => fmtDay(ds, { weekday: 'short' });
    let intro = `<ul class="meals">${ok.map(m => `<li><b>${day(m.date)}</b> ${esc(m.title)} <small>${t('{n} Port.', { n: m.servings })}${m.base && m.base !== m.servings ? ' ' + t('(Rezept für {n})', { n: m.base }) : ''}</small></li>`).join('')}</ul>`;
    if (bad.length) intro += `<p class="msg err">${t('Nicht geladen: {list}', { list: bad.map(m => `${esc(m.title)} – ${esc(m.error)}`).join('; ') })}</p>`;
    if (!r.items.length) { rMsg(t('Keine Zutaten gefunden.'), true); $('#rIntro').innerHTML = intro; return; }
    showRecipe({ title: t('Zutaten für den Plan'), items: r.items, dates: ok.map(m => m.date), intro }, { kind: 'week' });
  } catch (e) { rMsg(esc(e.message), true); }
}
