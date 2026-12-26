import { $, esc, api, getJSON, onEnter, app, ask } from './core.js';
import { LANG, t } from './i18n.js';
import { parseNote } from '../shared/qty.js';

const endpoint = '/api/picnic';
const messages = {
  noProducts: 'Keine passenden Picnic-Produkte gefunden.',
  unavailable: 'Picnic benötigt Python 3.13 und das installierte Picnic-Paket.',
  auth: 'Picnic-Anmeldung fehlgeschlagen oder abgelaufen. Bitte erneut anmelden.',
  invalidCode: 'Der Bestätigungscode ist ungültig oder abgelaufen.',
  remote: 'Picnic konnte die Anfrage nicht abschließen.',
  rateLimited: 'Picnic hat zu viele Anfragen gemeldet. Warte vor dem nächsten Abgleich.',
  invalid: 'Bitte prüfe deine Picnic-Eingaben.',
  disabled: 'Aktiviere zuerst die Synchronisierung.',
  disconnectFirst: 'Trenne zuerst das aktuell verbundene Konto.',
  packageConflict: 'Für dieses Produkt ist bereits eine andere Packungsgröße gespeichert.',
  recipe: 'Ein Rezept im Essensplan konnte nicht geladen werden.',
  limit: 'Eine Menge im Essensplan überschreitet 99 Packungen.',
  cartChanged: 'Picnic hat eine andere Warenkorbmenge gemeldet.',
  storage: 'Die Picnic-Einstellungen konnten nicht gespeichert oder gelesen werden.'
};

let status = null, active = false, ingredient = null, matches = [], listsKey = '', localError = null;

function render(data) {
  status = data;
  $('#pcLogin').hidden = data.challenge || data.savePending || (data.connected && data.problem !== 'auth');
  $('#pcRetrySave').hidden = !data.savePending;
  $('#pcVerify').hidden = !data.challenge;
  $('#pcConnected').hidden = !data.connected || data.challenge || data.savePending;
  $('#pcEnabled').checked = data.enabled;
  $('#pcSync').disabled = active || data.busy || !data.connected;
  const statusText = data.savePending ? t('Anmeldung bestätigt. Speichere die Verbindung erneut.')
    : data.challenge ? t('Gib den von Picnic gesendeten Code ein.')
    : data.busy ? t('Picnic-Warenkorb wird synchronisiert …')
    : data.connected && data.enabled && data.autoPaused ? t('Automatische Synchronisierung nach Fehlern angehalten. Starte den Abgleich manuell.')
    : data.enabled && data.failureCount ? t('Synchronisierung fehlgeschlagen ({n}/3).', { n: data.failureCount })
    : data.enabled ? data.lastSync ? t('Zuletzt synchronisiert: {date}', { date: new Date(data.lastSync).toLocaleString(LANG) }) : t('Synchronisierung aktiv.')
    : data.connected ? t('Verbunden. Synchronisierung pausiert.') : t('Nicht eingerichtet.');
  if ($('#pcStatus').textContent !== statusText) $('#pcStatus').textContent = statusText;

  const matches = data.automaticMatches || [];
  const key = JSON.stringify([data.needs, data.mappings, matches]);
  if (key !== listsKey) {
    listsKey = key;
    $('#pcReview').hidden = !data.needs.length;
    $('#pcNeeded').innerHTML = data.needs.map(item =>
      `<button class="btn" type="button" data-need="${esc(item.key)}"><b>${esc(item.name)}</b><span>${esc(item.notes.filter(Boolean).join(' · '))}</span></button>`).join('');
    $('#pcAutomatic').hidden = !matches.length;
    $('#pcAutoSummary').textContent = t('Automatisch zugeordnet ({n})', { n: matches.length });
    $('#pcAutoMatches').innerHTML = matches.map(m => {
      const size = m.size && m.unit ? ` · ${new Intl.NumberFormat(LANG).format(m.size)} ${t(m.unit)}` : '';
      return `<button class="btn" type="button" data-need="${esc(m.key)}"><span><b>${esc(m.ingredient)}</b><br>${esc(m.name)}${esc(size)}</span><span>${m.count}×</span></button>`;
    }).join('');
    $('#pcAssignments').hidden = !data.mappings.length;
    $('#pcMapped').innerHTML = data.mappings.map(m =>
      `<button class="btn" type="button" data-unmap="${esc(m.key)}"><span>${esc(m.key)} → ${esc(m.name)}</span><span>${t('Entfernen')}</span></button>`).join('');
  }
  showError(localError?.code || data.problem, localError ? localError.diagnostic : data.diagnostic, data);
}

function showError(code, diagnostic, data = status) {
  const box = $('#pcError');
  box.hidden = !code;
  const messagesToShow = code ? [t(messages[code] || 'Picnic konnte die Anfrage nicht abschließen.')] : [];
  if (code && data?.autoPaused) messagesToShow.push(t('Automatische Synchronisierung angehalten. Nutze „Jetzt synchronisieren“, um sie wieder aufzunehmen.'));
  if (code && Date.now() < (data?.cooldownUntil || 0)) messagesToShow.push(t('Nächster Versuch frühestens: {date}', { date: new Date(data.cooldownUntil).toLocaleString(LANG) }));
  box.textContent = messagesToShow.join(' ');
  $('#pcDiagnostic').hidden = !code || !diagnostic;
  const details = $('#pcErrorDetails');
  const value = diagnostic ? ['ReelMeal / Picnic', ...Object.entries(diagnostic).map(([key, value]) => `${key}: ${value}`)].join('\n') : '';
  if (details.value !== value) {
    details.value = value;
    $('#pcCopyStatus').textContent = '';
  }
}

$('#pcCopyError').addEventListener('click', async () => {
  const details = $('#pcErrorDetails');
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(details.value);
    else {
      details.focus();
      details.select();
      if (!document.execCommand('copy')) throw new Error('copy');
    }
    $('#pcCopyStatus').textContent = t('Fehlerbericht kopiert.');
  } catch {
    details.focus();
    details.select();
    $('#pcCopyStatus').textContent = t('Bitte kopiere den markierten Fehlerbericht manuell.');
  }
});

async function submit(input) {
  if (active) return null;
  active = true;
  localError = null;
  showError('');
  const panel = $('#picnicSettings');
  panel.setAttribute('aria-busy', 'true');
  panel.querySelectorAll('button, input, select').forEach(el => { el.disabled = true; });
  try {
    const next = await api(endpoint, input);
    render(next);
    return next;
  } catch (error) {
    const current = await getJSON(endpoint).catch(() => status);
    const code = Object.hasOwn(messages, error.message) ? error.message : 'remote';
    const diagnostic = error.diagnostic || (code === 'remote' ? { time: new Date().toISOString(), operation: input.action, code, reason: 'No Picnic diagnostic received from ReelMeal' } : null);
    localError = { code, diagnostic };
    if (current) render(current);
    else showError(code, diagnostic);
    return null;
  } finally {
    active = false;
    panel.removeAttribute('aria-busy');
    panel.querySelectorAll('button, input, select').forEach(el => { el.disabled = false; });
    $('#pcSync').disabled = !status?.connected || status.busy;
  }
}

function resetProduct() {
  ingredient = null;
  matches = [];
  $('#pcSearch').hidden = $('#pcMapping').hidden = true;
}

function formValues(form) { return Object.fromEntries(new FormData(form)); }

onEnter('more', () => { if (!active) submit({ action: 'review' }); });
setInterval(async () => {
  if (app.view !== 'more' || active || !status?.connected) return;
  try {
    const next = await getJSON(endpoint);
    if (!active) render(next);
  } catch { /* The next visit can refresh the settings. */ }
}, 3500);

$('#pcLogin').addEventListener('submit', event => {
  event.preventDefault();
  const values = formValues(event.target);
  event.target.elements.password.value = '';
  submit({ action: 'login', ...values });
});
$('#pcVerify').addEventListener('submit', event => {
  event.preventDefault();
  const values = formValues(event.target);
  event.target.reset();
  submit({ action: 'verify', ...values });
});
$('#pcResend').addEventListener('click', async () => {
  if (!await submit({ action: 'resend' })) return;
  const form = $('#pcVerify');
  form.reset();
  $('#pcStatus').textContent = t('Neuer Code gesendet. Der vorherige Code ist ungültig.');
  form.elements.code.focus();
});
$('#pcRetrySave').addEventListener('click', () => submit({ action: 'retrySave' }));
$('#pcCancel').addEventListener('click', () => submit({ action: 'cancel' }));
$('#pcEnabled').addEventListener('change', event => submit({ action: 'toggle', enabled: event.target.checked }));
$('#pcSync').addEventListener('click', () => submit({ action: 'sync' }));
$('#pcDisconnect').addEventListener('click', async () => {
  if (await ask({ title: t('Picnic-Verbindung trennen?'), ok: t('Verbindung trennen') })) {
    if (await submit({ action: 'disconnect' })) resetProduct();
  }
});
function chooseIngredient(event) {
  const button = event.target.closest('[data-need]');
  if (!button) return;
  const key = button.dataset.need;
  const need = status.needs.find(item => item.key === key);
  const automatic = status.automaticMatches?.find(item => item.key === key);
  ingredient = need || (automatic && { key, name: automatic.ingredient });
  if (!ingredient) return;
  $('#pcMatchName').textContent = ingredient.name;
  $('#pcSearch').hidden = false;
  $('#pcMapping').hidden = true;
  const query = $('#pcSearch').elements.query;
  query.value = ingredient.name;
  query.focus();
}
$('#pcNeeded').addEventListener('click', chooseIngredient);
$('#pcAutoMatches').addEventListener('click', chooseIngredient);
$('#pcMapped').addEventListener('click', async event => {
  const button = event.target.closest('[data-unmap]');
  if (button && await ask({ title: t('Picnic-Zuordnung entfernen?'), text: t('Picnic sucht beim nächsten Abgleich automatisch ein passendes Produkt.'), ok: t('Entfernen') }))
    submit({ action: 'unmap', key: button.dataset.unmap });
});

$('#pcSearch').addEventListener('submit', async event => {
  event.preventDefault();
  const result = await submit({ action: 'search', ...formValues(event.target) });
  if (!result) return;
  matches = result.products;
  $('#pcMapping').hidden = !matches.length;
  if (!matches.length) return showError('noProducts');
  $('#pcProduct').innerHTML = matches.map(p =>
    `<option value="${esc(p.id)}">${esc([p.name, p.size, Number.isInteger(p.price)
      ? new Intl.NumberFormat(LANG, { style: 'currency', currency: 'EUR' }).format(p.price / 100) : ''].filter(Boolean).join(' · '))}</option>`).join('');
  suggestSize();
  $('#pcProduct').focus();
});
function suggestSize() {
  const product = matches.find(item => item.id === $('#pcProduct').value);
  const size = product?.size || product?.sizeHint;
  const pkg = parseNote(size?.replace(/\b(stuks?|pièces?|pcs?)\b/i, 'Stück')).terms;
  const term = pkg[0];
  const unit = term?.unit || 'Stück';
  const unitFits = pkg.length === 1 && Number.isInteger(term.amount) && term.amount > 0 && ['g', 'ml', 'Stück'].includes(unit);
  $('#pcUnit').value = unitFits ? unit : 'fixed';
  $('#pcSize').value = unitFits ? term.amount : 1;
  updateSizeLabel();
}

function updateSizeLabel() {
  const fixed = $('#pcUnit').value === 'fixed';
  $('#pcSizeLabel').firstChild.textContent = t(fixed ? 'Packungen pro Mahlzeit' : 'Menge pro Packung');
  $('#pcSize').max = fixed ? 99 : 100000;
}
$('#pcProduct').addEventListener('change', suggestSize);
$('#pcUnit').addEventListener('change', updateSizeLabel);
$('#pcMapping').addEventListener('submit', async event => {
  event.preventDefault();
  if (ingredient && await submit({ action: 'map', key: ingredient.key, ...formValues(event.target) })) resetProduct();
});
