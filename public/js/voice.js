// Spracheingabe: Aufnahme im Browser → Mitschrift → Artikel erkennen → Bestätigung.
import { GROUPS, nameKey } from '../shared/groups.js';
import { $, $$, esc, vibrate, app, state, store, go } from './core.js';
import { t, tg, LANG, fmtNum } from './i18n.js';
import { addItems } from './list.js';

const voiceDlg = $('#voiceDlg'), voiceText = $('#voiceText');
const CAN_REC = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const MAX_REC = 60; // Sekunden
let lastStt = '', recorder = null, recStream = null, recChunks = [], recTimer = null, recStart = 0, recCancel = false, voiceItems = [];
const vmsg = (t, err) => { const m = $('#voiceMsg'); m.innerHTML = t || ''; m.className = 'msg' + (err ? ' err' : ''); };
const tabLabel = { lebensmittel: t('Lebensmittel'), haushalt: t('Haushalt'), sonstiges: t('Sonstiges') };
const groupOptions = Object.keys(GROUPS).map(tb => `<optgroup label="${tabLabel[tb]}">` + GROUPS[tb].map(g => `<option value="${tb}|${esc(g)}">${esc(tg(g))}</option>`).join('') + '</optgroup>').join('');
const recording = () => recorder && recorder.state === 'recording';

function voiceStage(stage) { // input | busy | confirm
  $('#voiceSrc').hidden = stage === 'confirm';
  $('#voiceGo').hidden = stage === 'confirm';
  $('#voiceAdd').hidden = $('#voiceBack').hidden = stage !== 'confirm';
  $('#voiceGo').disabled = stage === 'busy' || (!voiceText.value.trim() && !recording());
  $('#micBtn').disabled = stage === 'busy';
  if (stage !== 'confirm') $('#voicePreview').innerHTML = '';
}
function micLabel() {
  const on = recording();
  $('#micBtn').classList.toggle('rec', on);
  if (on) {
    const sec = Math.floor((Date.now() - recStart) / 1000);
    $('#micLabel').textContent = t('{t} · Fertig? Tippen', { t: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` });
  } else $('#micLabel').textContent = t(voiceText.value.trim() ? 'Weiter sprechen' : 'Tippen und sprechen');
}
async function startRecording() {
  vmsg('');
  try {
    recStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  } catch (e) {
    return vmsg(t(e.name === 'NotAllowedError'
      ? 'Kein Zugriff aufs Mikrofon. Erlaube es in den Browser-/App-Einstellungen – oder tippe den Text ein.'
      : 'Mikrofon konnte nicht geöffnet werden.'), true);
  }
  if (!voiceDlg.open) return releaseMic();
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported?.(t));
  recorder = new MediaRecorder(recStream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
  recChunks = []; recCancel = false;
  recorder.ondataavailable = e => { if (e.data.size) recChunks.push(e.data); };
  recorder.onstop = () => {
    releaseMic(); clearInterval(recTimer); micLabel();
    if (recCancel) return;
    sendAudio(new Blob(recChunks, { type: recorder.mimeType || type || 'audio/webm' }));
  };
  recorder.start(1000);
  recStart = Date.now(); vibrate();
  recTimer = setInterval(() => { micLabel(); if (Date.now() - recStart > MAX_REC * 1000) stopRecording(); }, 500);
  micLabel(); $('#voiceGo').disabled = false;
}
function releaseMic() { recStream?.getTracks().forEach(t => t.stop()); recStream = null; }
function stopRecording(cancel) {
  recCancel = !!cancel;
  if (recording()) recorder.stop(); else releaseMic();
}
async function sendAudio(blob) {
  if (!voiceDlg.open) return;
  if (Date.now() - recStart < 600 || blob.size < 1000) return vmsg(t('Aufnahme zu kurz – nochmal versuchen.'), true);
  voiceStage('busy');
  vmsg(`<span class="spinner"></span>${t('Wird verschriftet …')}`);
  try {
    const r = await fetch('/api/transcribe', { method: 'POST', headers: { 'content-type': blob.type || 'audio/webm', 'x-lang': LANG }, body: blob });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || t('Spracherkennung fehlgeschlagen.'));
    if (!j.text) { voiceStage('input'); micLabel(); return vmsg(t('Nichts verstanden – nochmal sprechen oder tippen.'), true); }
    voiceText.value = [voiceText.value.trim(), j.text].filter(Boolean).join(', ');
    const seconds = fmtNum(j.ms / 1000);
    lastStt = j.device === 'cloud' ? t('von OpenAI verschriftet in {s} s', { s: seconds })
      : t('verschriftet auf {dev} in {s} s', { dev: j.device === 'gpu' ? 'GPU' : 'CPU', s: seconds }) + (j.device === 'cpu' && j.why ? ` (${j.why})` : '');
    recognizeVoice();
  } catch (e) {
    voiceStage('input'); micLabel();
    vmsg(navigator.onLine ? esc(e.message) : t('Offline – zum Verschriften wird eine Verbindung gebraucht.'), true);
  }
}
export function openVoice() {
  voiceText.value = ''; voiceItems = []; vmsg(''); voiceStage('input');
  const mic = app.stt && CAN_REC;
  $('#micBtn').hidden = !mic; micLabel();
  $('#micHint').textContent = t(mic
    ? (app.sttCloud ? 'Deine Aufnahme wird zur Verschriftung an OpenAI gesendet.'
      : 'z. B. „zwei Liter Milch, 500 Gramm Hack und Spülmittel“ – wird auf deinem Server verschriftet')
    : app.stt ? 'Dieser Browser kann nicht aufnehmen – tippe die Artikel ein.' : 'Keine Spracherkennung eingerichtet – tippe die Artikel ein.');
  voiceDlg.showModal();
  if (mic) startRecording(); else voiceText.focus();
}
$('#voiceBtn').addEventListener('click', openVoice);
voiceDlg.addEventListener('close', () => stopRecording(true));
$('#micBtn').addEventListener('click', () => (recording() ? stopRecording() : startRecording()));
voiceText.addEventListener('input', () => { $('#voiceGo').disabled = !voiceText.value.trim(); });
$('#voiceGo').addEventListener('click', () => { if (recording()) stopRecording(); else recognizeVoice(); });
$('#voiceBack').addEventListener('click', () => { voiceStage('input'); vmsg(''); micLabel(); });

async function recognizeVoice() {
  const text = voiceText.value.trim();
  if (!text || !voiceDlg.open) return;
  voiceStage('busy');
  vmsg(`<span class="spinner"></span>${t('Artikel werden erkannt …')}`);
  try {
    const r = await fetch('/api/voice', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lang': LANG }, body: JSON.stringify({ text }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || t('Fehler'));
    voiceItems = j.items || [];
    if (!voiceItems.length) { voiceStage('input'); return vmsg(t('Keine Artikel erkannt – sag es nochmal oder korrigiere den Text.'), true); }
    showVoicePreview(text);
  } catch (e) {
    voiceStage('input');
    vmsg(navigator.onLine ? esc(e.message) : t('Offline – zum Erkennen wird eine Verbindung gebraucht.'), true);
  }
}
function showVoicePreview(text) {
  voiceStage('confirm');
  vmsg(`„${esc(text)}“${lastStt ? `<br><small>${esc(lastStt)}</small>` : ''}<br><b>${t('{n} Artikel erkannt', { n: voiceItems.length })}</b> – ${t('prüfen, korrigieren, dann hinzufügen:')}`);
  lastStt = '';
  $('#voicePreview').innerHTML = '<div class="group">' + voiceItems.map((it, n) => {
    const open = state.items.find(i => !i.checked && i.tab === it.tab && nameKey(i.name) === nameKey(it.name));
    return `<div class="vrow" data-v="${n}"><label class="cb"><input type="checkbox" checked aria-label="${esc(t('{name} übernehmen', { name: it.name }))}"></label>` +
      `<div class="fields"><input type="text" class="vname" value="${esc(it.name)}" maxlength="120" aria-label="${t('Name')}">` +
      `<input type="text" class="vnote" value="${esc(it.note)}" maxlength="200" placeholder="${t('Menge')}" aria-label="${t('Menge')}">` +
      `<select class="vgroup" aria-label="${t('Abteilung')}">${groupOptions}</select></div>` +
      `<span class="off">${esc(it.name)}</span>` +
      (open ? `<small>${t('steht schon drauf – Menge wird ergänzt')}</small>` : '') + '</div>';
  }).join('') + '</div>';
  voiceItems.forEach((it, n) => { $(`[data-v="${n}"] .vgroup`).value = `${it.tab}|${it.group}`; });
  updateVoiceAdd();
}
function updateVoiceAdd() {
  const n = $$('#voicePreview input[type=checkbox]:checked').length;
  $('#voiceAdd').textContent = n ? t('{n} hinzufügen', { n }) : t('Nichts ausgewählt');
  $('#voiceAdd').disabled = !n;
}
$('#voicePreview').addEventListener('change', updateVoiceAdd);
$('#voiceAdd').addEventListener('click', () => {
  const list = [];
  $$('#voicePreview .vrow').forEach(row => {
    if (!row.querySelector('input[type=checkbox]').checked) return;
    const name = row.querySelector('.vname').value.trim();
    if (!name) return;
    const [tab, group] = row.querySelector('.vgroup').value.split('|');
    list.push({ name, note: row.querySelector('.vnote').value.trim(), tab, group });
  });
  if (!list.length) return vmsg(t('Nichts ausgewählt.'), true);
  const added = addItems(list);
  voiceDlg.close();
  // in die Liste wechseln, in der die meisten gelandet sind
  app.list = added.filter(i => i.tab === 'haushalt').length > added.length / 2 ? 'haushalt' : 'lebensmittel';
  store.set('list', app.list);
  go('list');
});
