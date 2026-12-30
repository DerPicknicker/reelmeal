// Einstieg: Module laden, Oberfläche aufbauen, Sync starten.
// Aufbau: js/core.js (Zustand, Sync, Navigation, Toast) · js/list.js · js/recipes.js · js/plan.js · js/voice.js · js/settings.js
import { app, go, setupShell, startSync, toast } from './js/core.js';
import { t } from './js/i18n.js';
import { initList } from './js/list.js';
import { importSharedLink, openRecipeRef } from './js/recipes.js';
import './js/plan.js';
import './js/voice.js';
import './js/settings.js';

setupShell();
initList();
go(app.view);
startSync().finally(() => { sharedLink(); recipeLink(); });

// Aus Instagram/YouTube „Teilen → Einkauf“ (Android, installierte App): /?url=…&text=…
function sharedLink() {
  const p = new URLSearchParams(location.search);
  if (!p.has('url') && !p.has('text')) return;
  const link = [p.get('url'), p.get('text'), p.get('title')].join(' ').match(/https?:\/\/\S+/)?.[0];
  history.replaceState(null, '', '/');
  if (!link) return toast(t('Im geteilten Inhalt war kein Link.'));
  importSharedLink(link);
}

// Rezept direkt öffnen, z. B. per Sprache vom Küchen-Display: /?recipe=saved/<id> bzw. /?recipe=mealie/<slug>
// &cook=1: Kochansicht (Zubereitung oben und aufgeklappt) · &servings=4: Portionen
function recipeLink() {
  const p = new URLSearchParams(location.search), ref = p.get('recipe');
  if (!ref) return;
  history.replaceState(null, '', '/');
  const servings = Math.min(40, Number.parseInt(p.get('servings'), 10) || 0) || undefined;
  if (/^(saved|mealie)\/[\w-]{1,200}$/.test(ref)) openRecipeRef(ref, servings, { cook: p.get('cook') === '1' });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
