// Alle Änderungen an der Liste – identisch auf Server (verbindlich) und in der App (sofort/offline).
import { GROUPS, DEFAULT_MARKETS, nameKey } from './groups.js';
import { mergeNotes, parseNote } from './qty.js';

export const clean = (s, max = 120) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const ID_RE = /^[\w-]{6,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TRIP_GAP = 2 * 3600 * 1000; // länger keine Häkchen → neuer Einkauf
const validTab = t => (Object.hasOwn(GROUPS, t) ? t : 'lebensmittel');
const validGroup = (tab, g) => (GROUPS[tab].includes(g) ? g : 'Sonstiges');

export function normalize(s) {
  s.version ||= 0;
  s.items ||= [];
  s.plan ||= {};
  s.markets ||= structuredClone(DEFAULT_MARKETS);
  s.history ||= {};
  s.devices ||= {};
  s.learn ||= {};
  s.settings ||= { servings: 2 };
  s.applied ||= [];
  s.sublists ||= [];
  return s;
}

// Unterlisten in „Sonstiges“: geteilt (alle Geräte) oder privat (nur das Gerät, das sie angelegt hat).
// viewer = das anfragende Gerät; der Server liefert jedem Gerät nur, was es sehen darf.
export const subOf = (s, id) => s.sublists.find(l => l.id === id) || null;
export const canSeeSub = (l, viewer) => !!l && (l.shared || (!!viewer && l.owner === viewer));
export const canSee = (s, item, viewer) => !item.sub || canSeeSub(subOf(s, item.sub), viewer);
const isPrivate = (s, item) => !!item.sub && !subOf(s, item.sub)?.shared;
// Unterliste für einen Eintrag: nur in „Sonstiges“ und nur, wenn das Gerät sie sehen darf
const validSub = (s, tab, sub, viewer) => (tab === 'sonstiges' && sub && canSeeSub(subOf(s, sub), viewer) ? sub : '');

function remember(s, item, now, count) {
  const k = nameKey(item.name);
  const h = s.history[k] || { name: item.name, count: 0 };
  Object.assign(h, { name: item.name, tab: item.tab, group: item.group, last: now });
  if (count) h.count++;
  s.history[k] = h;
  const keys = Object.keys(s.history);
  if (keys.length > 400) {
    keys.sort((a, b) => (s.history[a].last || 0) - (s.history[b].last || 0)).slice(0, keys.length - 400).forEach(k2 => delete s.history[k2]);
  }
}

// ctx: { now, newId }   Rückgabe: true, wenn sich etwas geändert hat
export function applyOp(s, op, ctx) {
  if (!op || typeof op !== 'object') return false;
  if (op.opId && s.applied.includes(op.opId)) return false; // schon verarbeitet (Wiederholung nach Verbindungsabbruch)
  const changed = run(s, op, ctx);
  if (op.opId && ID_RE.test(op.opId)) {
    s.applied.push(op.opId);
    if (s.applied.length > 300) s.applied.splice(0, s.applied.length - 300);
  }
  return changed;
}

function run(s, op, { now, newId, viewer = null }) {
  const vis = i => canSee(s, i, viewer);
  const find = id => s.items.find(i => i.id === id && vis(i));
  switch (op.type) {
    case 'toggle': {
      const it = find(op.id);
      if (!it || it.checked === !!op.checked) return false;
      it.checked = !!op.checked;
      if (it.checked && op.market && s.markets.some(m => m.id === op.market)) {
        const l = (s.learn[op.market] ||= { trips: [], cur: null });
        if (!l.cur || now - l.cur.at > TRIP_GAP) {
          if (l.cur && l.cur.groups.length >= 3) { l.trips.push(l.cur.groups); if (l.trips.length > 12) l.trips.shift(); }
          l.cur = { at: now, groups: [] };
        }
        const g = it.tab + '/' + it.group;
        if (!l.cur.groups.includes(g)) l.cur.groups.push(g);
        l.cur.at = now;
      }
      return true;
    }
    case 'add': {
      let n = 0;
      for (const raw of (Array.isArray(op.items) ? op.items : []).slice(0, 100)) {
        const name = clean(raw.name);
        if (!name) continue;
        const tab = validTab(raw.tab), group = validGroup(tab, raw.group), note = clean(raw.note, 200);
        const sub = validSub(s, tab, raw.sub, viewer);
        const recipeLabels = raw.recipeList === true && tab === 'lebensmittel' ? parseNote(note).labels : null;
        // Steht schon offen auf derselben Liste → nur Menge ergänzen
        const same = s.items.find(i => !i.checked && i.tab === tab && (i.sub || '') === sub && vis(i) && nameKey(i.name) === nameKey(name));
        if (same) {
          if (recipeLabels) same.recipeLabels = [...new Set([...(same.recipeLabels || parseNote(same.note).labels), ...recipeLabels])].slice(0, 60);
          same.note = clean(mergeNotes(same.note, note), 200);
        } else {
          const id = ID_RE.test(raw.id || '') && !s.items.some(i => i.id === raw.id) ? raw.id : newId();
          s.items.push({ id, tab, group, name, note, checked: false, ...(recipeLabels ? { recipeLabels } : {}), ...(sub ? { sub } : {}) });
        }
        if (!sub || subOf(s, sub).shared) remember(s, { name, tab, group }, now, true); // Privates taucht nicht in Vorschlägen anderer auf
        n++;
      }
      return n > 0;
    }
    case 'edit': {
      const it = find(op.id);
      if (!it) return false;
      const name = clean(op.name) || it.name, tab = validTab(op.tab || it.tab);
      const sub = validSub(s, tab, op.sub !== undefined ? op.sub : it.sub, viewer);
      Object.assign(it, { name, tab, group: validGroup(tab, op.group), note: clean(op.note, 200) });
      if (sub) it.sub = sub; else delete it.sub;
      if (!isPrivate(s, it)) remember(s, it, now, false);
      return true;
    }
    case 'delete': {
      const before = s.items.length;
      s.items = s.items.filter(i => i.id !== op.id || !vis(i));
      return s.items.length !== before;
    }
    case 'removeChecked': {
      const before = s.items.length;
      const only = op.tab && Object.hasOwn(GROUPS, op.tab) ? op.tab : null; // optional: nur eine Liste
      const inScope = i => (!only || i.tab === only) && (typeof op.sub !== 'string' || (i.sub || '') === op.sub) && vis(i);
      s.items = s.items.filter(i => !i.checked || !inScope(i));
      return s.items.length !== before;
    }
    case 'uncheckAll': {
      let n = 0;
      s.items.forEach(i => { if (i.checked && vis(i)) { i.checked = false; n++; } });
      return n > 0;
    }
    case 'setChecked': {
      let n = 0;
      const ids = new Set(Array.isArray(op.ids) ? op.ids : []);
      s.items.forEach(i => { if (ids.has(i.id) && vis(i) && i.checked !== !!op.checked) { i.checked = !!op.checked; n++; } });
      return n > 0;
    }
    case 'restore': { // Rückgängig nach Löschen
      let n = 0;
      for (const raw of (Array.isArray(op.items) ? op.items : []).slice(0, 300)) {
        if (!ID_RE.test(raw.id || '') || s.items.some(i => i.id === raw.id) || !clean(raw.name)) continue;
        const tab = validTab(raw.tab), sub = validSub(s, tab, raw.sub, viewer);
        if (raw.sub && !sub) continue; // Unterliste gibt es nicht (mehr)
        const item = { id: raw.id, tab, group: validGroup(tab, raw.group), name: clean(raw.name), note: clean(raw.note, 200), checked: !!raw.checked, ...(sub ? { sub } : {}) };
        if (tab === 'lebensmittel' && Array.isArray(raw.recipeLabels))
          item.recipeLabels = raw.recipeLabels.slice(0, 60).map(label => clean(label, 120)).filter(Boolean);
        s.items.splice(Math.min(Number(raw.index) || 0, s.items.length), 0, item);
        n++;
      }
      return n > 0;
    }
    case 'planSet': {
      if (!DATE_RE.test(op.date || '')) return false;
      const title = clean(op.title, 120);
      if (!title) return false;
      const r = op.recipe;
      const recipe = r && /^(saved|mealie)$/.test(r.kind) && ID_RE.test(r.id || '') ? { kind: r.kind, id: r.id } : null;
      const prev = s.plan[op.date];
      const sameRecipe = prev && JSON.stringify(prev.recipe) === JSON.stringify(recipe);
      s.plan[op.date] = {
        title, recipe,
        servings: Math.min(20, Math.max(1, Math.round(Number(op.servings) || s.settings.servings || 2))),
        onList: sameRecipe ? !!prev.onList : false
      };
      // alte Einträge (> 8 Wochen) aufräumen
      const limit = new Date(now - 56 * 864e5).toISOString().slice(0, 10);
      for (const d of Object.keys(s.plan)) if (d < limit) delete s.plan[d];
      return true;
    }
    case 'planDel': {
      if (!s.plan[op.date]) return false;
      delete s.plan[op.date];
      return true;
    }
    case 'planMark': {
      let n = 0;
      for (const d of Array.isArray(op.dates) ? op.dates : []) {
        if (s.plan[d] && s.plan[d].onList !== !!op.onList) { s.plan[d].onList = !!op.onList; n++; }
      }
      return n > 0;
    }
    case 'device': {
      if (!ID_RE.test(op.device || '')) return false;
      const name = clean(op.name, 30);
      if (name) s.devices[op.device] = name; else delete s.devices[op.device];
      return true;
    }
    case 'markets': {
      if (!Array.isArray(op.markets)) return false;
      s.markets = op.markets.slice(0, 12).map(m => ({
        id: ID_RE.test(m.id || '') ? m.id : newId(),
        name: clean(m.name, 30) || 'Markt',
        order: Object.fromEntries(Object.keys(GROUPS).map(tab => {
          const list = Array.isArray(m.order?.[tab]) ? m.order[tab].filter(g => GROUPS[tab].includes(g)) : [];
          return [tab, [...new Set(list), ...GROUPS[tab].filter(g => !list.includes(g))]];
        }))
      }));
      for (const id of Object.keys(s.learn)) if (!s.markets.some(m => m.id === id)) delete s.learn[id];
      return true;
    }
    case 'subAdd': { // neue Unterliste; privat nur mit bekanntem Gerät
      if (!ID_RE.test(op.id || '') || subOf(s, op.id) || s.sublists.length >= 30) return false;
      const name = clean(op.name, 40);
      if (!name || (!op.shared && !viewer)) return false;
      s.sublists.push({ id: op.id, name, shared: !!op.shared, owner: viewer || '' });
      return true;
    }
    case 'subEdit': {
      const l = subOf(s, op.id);
      if (!canSeeSub(l, viewer)) return false;
      let changed = false;
      const name = clean(op.name, 40);
      if (name && name !== l.name) { l.name = name; changed = true; }
      // privat machen darf nur das Gerät, das die Liste angelegt hat
      if (typeof op.shared === 'boolean' && op.shared !== l.shared && (op.shared || (viewer && l.owner === viewer))) { l.shared = op.shared; changed = true; }
      return changed;
    }
    case 'subDel': { // Liste samt Einträgen löschen
      const l = subOf(s, op.id);
      if (!canSeeSub(l, viewer)) return false;
      s.sublists = s.sublists.filter(x => x !== l);
      s.items = s.items.filter(i => i.sub !== l.id);
      return true;
    }
    case 'settings': {
      const servings = Math.min(20, Math.max(1, Math.round(Number(op.servings) || 2)));
      if (s.settings.servings === servings) return false;
      s.settings.servings = servings;
      return true;
    }
    default:
      return false;
  }
}
