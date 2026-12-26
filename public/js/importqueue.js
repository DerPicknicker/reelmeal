import { $, esc, app, api, getJSON, icon } from './core.js';
import { t } from './i18n.js';

const STORAGE = 'reelmeal-recipe-imports';
const BATCH_SIZE = 20;
const MAX_ENTRIES = 40;

function parseLinks(text) {
  return text.trim().split(/\s+/).filter(Boolean).map(raw => {
    try {
      if (raw.length > 4096) return null;
      const link = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
      if (!/^https?:$/.test(link.protocol) || !link.hostname.includes('.') || link.username || link.password) return null;
      link.hash = '';
      return link.href;
    } catch { return null; }
  });
}

function restore() {
  try {
    const values = JSON.parse(sessionStorage.getItem(STORAGE) || '[]');
    return Array.isArray(values) ? values.filter(item => item && /^[\da-f]{12}$/.test(item.id) && item.url).slice(0, MAX_ENTRIES) : [];
  } catch { return []; }
}

export function setupImportQueue({ review, report, canAutoOpen }) {
  const panel = $('#impQueue'), list = $('#impQueueList');
  let entries = restore(), autoOpen = null, timer = null, polling = false, submitting = false;
  function persist() {
    try { sessionStorage.setItem(STORAGE, JSON.stringify(entries)); } catch {}
  }

  function render() {
    panel.hidden = !entries.length;
    const pending = entries.filter(entry => entry.status === 'pending').length;
    const ready = entries.filter(entry => entry.status === 'ready').length;
    const summary = t('{n} ausstehend · {ready} bereit · {errors} fehlgeschlagen', { n: pending, ready, errors: entries.length - pending - ready });
    if ($('#impQueueSummary').textContent !== summary) $('#impQueueSummary').textContent = summary;
    const priorFocus = list.contains(document.activeElement) ? document.activeElement.dataset : null;
    list.innerHTML = entries.map(({ id, url, status, result, detail }) => {
      const title = result?.title || url;
      const description = status === 'pending' ? detail || t('In Warteschlange')
        : status === 'ready' ? t('Bereit zur Prüfung') : detail || t('Import fehlgeschlagen');
      return `<li><div class="imp-info"><b>${esc(title)}</b><small class="${status === 'failed' ? 'imp-error' : ''}">${esc(description)}</small></div>
        <div class="imp-controls">
          ${status === 'ready' ? `<button class="btn" type="button" data-id="${id}" data-act="review">${t('Rezept prüfen')}</button>`
            : status === 'failed' ? `<button class="btn" type="button" data-id="${id}" data-act="retry">${t('Erneut versuchen')}</button>` : ''}
          ${status !== 'pending' ? `<button class="icon-btn" type="button" data-id="${id}" data-act="remove" aria-label="${t('Entfernen')}">${icon('x')}</button>` : ''}
        </div></li>`;
    }).join('');
    if (priorFocus) list.querySelector(`[data-id="${priorFocus.id}"][data-act="${priorFocus.act}"]`)?.focus({ preventScroll: true });
  }

  function notify() {
    persist();
    render();
  }

  function schedule(ms = 1500) {
    if (timer || polling || !entries.some(entry => entry.status === 'pending')) return;
    timer = setTimeout(() => { timer = null; poll(); }, ms);
  }

  async function poll() {
    const entry = entries.find(candidate => candidate.status === 'pending');
    if (!entry || polling) return;
    polling = true;
    try {
      const job = await getJSON(`/api/import/job/${entry.id}`);
      if (job.done) {
        const { result } = job;
        if (!result?.items?.length) throw new Error(t('Keine Zutaten gefunden.'));
        Object.assign(entry, { status: 'ready', result, detail: '' });
        notify();
        if (entry.id === autoOpen && app.view === 'recipes' && canAutoOpen()) review(result, entry);
      } else if (entry.detail !== job.stage) {
        entry.detail = job.stage;
        notify();
      }
    } catch (error) {
      const offline = !navigator.onLine || error instanceof TypeError;
      const detail = offline ? t('Wartet auf Verbindung …') : error.message;
      if (!offline || entry.detail !== detail) {
        Object.assign(entry, { status: offline ? 'pending' : 'failed', detail });
        notify();
      }
    } finally {
      if (entry.id === autoOpen && entry.status !== 'pending') autoOpen = null;
      polling = false;
      schedule(entry.status === 'pending' ? 1500 : 0);
    }
  }

  async function enqueue(text, { open = false, replace = null, rescan = false, onReport = report } = {}) {
    if (submitting) {
      if (rescan) onReport(t('Ein Import wird gerade angelegt. Versuche es gleich erneut.'), true);
      return false;
    }
    const parsed = parseLinks(text);
    if (!parsed.length || parsed.length > BATCH_SIZE || parsed.some(url => !url)) {
      onReport(t('Bis zu 20 gültige HTTP- oder HTTPS-Links eingeben.'), true);
      return false;
    }
    if (rescan) replace = entries.find(entry => entry.url === parsed[0] && entry.status !== 'pending')?.id;
    const urls = [...new Set(parsed)].filter(url => !entries.some(entry => entry.id !== replace && entry.url === url));
    if (!urls.length) { onReport(t('Diese Links sind bereits in der Warteschlange.'), true); return false; }
    if (entries.length + urls.length - (replace ? 1 : 0) > MAX_ENTRIES) {
      onReport(t('Zu wenig Platz in der Warteschlange. Entferne zuerst fertige Einträge.'), true);
      return false;
    }
    submitting = true;
    $('#impGo').disabled = true;
    onReport('');
    try {
      const result = await api('/api/import/queue', { urls });
      if (replace) entries = entries.filter(entry => entry.id !== replace);
      const added = result.jobs.map(job => ({ ...job, status: 'pending', detail: '' }));
      entries.push(...added);
      if (open && added.length === 1 && (rescan || entries.filter(entry => entry.status === 'pending').length === 1)) autoOpen = added[0].id;
      notify();
      schedule(0);
      return true;
    } catch (error) {
      onReport(navigator.onLine ? error.message : t('Offline – zum Importieren wird eine Verbindung gebraucht.'), true);
      return false;
    } finally {
      submitting = false;
      $('#impGo').disabled = false;
    }
  }

  function remove(id) {
    entries = entries.filter(entry => entry.id !== id);
    notify();
  }
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-act]');
    const entry = entries.find(candidate => candidate.id === button?.dataset.id);
    if (!entry) return;
    if (button.dataset.act === 'review' && entry.status === 'ready') review(entry.result, entry);
    if (button.dataset.act === 'retry' && entry.status === 'failed') enqueue(entry.url, { replace: entry.id });
    if (button.dataset.act === 'remove' && entry.status !== 'pending') remove(entry.id);
  });
  addEventListener('online', () => schedule(0));
  render();
  schedule(0);
  return { enqueue, saved: remove };
}
