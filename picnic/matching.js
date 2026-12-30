import { formatNote, parseNote } from '../public/shared/qty.js';

export const productID = id => typeof id === 'string' && /^[a-z0-9][\w-]{0,80}$/i.test(id);

const normal = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss');
const titleKey = title => normal(String(title || '').slice(0, 60).split(',')[0].trim());
const words = value => normal(value).match(/[\p{L}]+/gu) || [];
const stem = token => token.length >= 5 ? token.replace(/(?:ches|chen|en|er|e|n|s)$/, '') : token;
const preparations = ['aroma', 'aufschnitt', 'chips', 'essenz', 'essig', 'gewurz', 'marinade', 'mariniert', 'paste', 'pulver', 'saft', 'sauce', 'sirup'];
const forUnit = term => term.unit || 'Stück';

export function listedIngredient(item) {
  if (item.checked || item.tab !== 'lebensmittel') return null;
  const parsed = parseNote(item.note);
  const marked = Array.isArray(item.recipeLabels);
  if (!marked && !parsed.labels.length) return null;
  return { ...parsed, labels: [...new Set([...(item.recipeLabels || []), ...parsed.labels])] };
}

// A list entry can be the shopping copy of one or more planned meals. Deduct its
// quantities from those meals before combining the remaining plan and list amounts.
export function combineIngredient(planned, listed) {
  const plan = planned.map(({ title, note }) => ({ title: titleKey(title), ...parseNote(note) }));
  const independentLists = listed.filter(row => !plan.some(part => row.labels.some(label => titleKey(label) === part.title)));
  for (const row of listed) {
    const linked = plan.filter(part => row.labels.some(label => titleKey(label) === part.title));
    for (const term of row.terms) {
      let left = term.amount;
      for (const part of linked) for (const previous of part.terms) {
        if (forUnit(previous) !== forUnit(term)) continue;
        const overlap = Math.min(previous.amount, left);
        previous.amount -= overlap;
        left -= overlap;
      }
    }
    const emptyRow = !row.terms.length && !row.others.length;
    if (linked.length && emptyRow) row.coveredUnknown = true;
    if (linked.length && !emptyRow) {
      const blankPlan = linked.find(part => !part.terms.length && !part.others.length && !part.coveredUnknown);
      if (blankPlan) blankPlan.coveredUnknown = true;
      for (const part of linked) {
        part.others = part.others.filter(text => !row.others.includes(text));
      }
    }
  }
  const amounts = new Map(), notes = [];
  let hasUnmeasured = false, hasUnparsed = false;
  for (const part of [...plan, ...listed]) {
    const terms = part.terms.filter(term => term.amount > 1e-8);
    for (const term of terms) {
      const unit = forUnit(term);
      amounts.set(unit, (amounts.get(unit) || 0) + term.amount);
    }
    if (!part.coveredUnknown && !part.terms.length && !part.others.some(text => /\d/.test(text))) hasUnmeasured = true;
    if (part.others.some(text => /\d/.test(text))) hasUnparsed = true;
    const note = formatNote({ terms, others: part.others, labels: [] });
    if (note) notes.push(note);
  }
  return { amounts, hasUnmeasured, hasUnparsed, notes: [...new Set(notes)].slice(0, 7),
    fixedCount: planned.length + independentLists.length };
}

const measures = {
  kg: ['g', 1000], g: ['g', 1], gr: ['g', 1], gramm: ['g', 1],
  l: ['ml', 1000], liter: ['ml', 1000], litre: ['ml', 1000], litres: ['ml', 1000],
  ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100],
  stuck: ['Stück', 1], stk: ['Stück', 1], stuks: ['Stück', 1], stuk: ['Stück', 1],
  pieces: ['Stück', 1], piece: ['Stück', 1], pcs: ['Stück', 1], pc: ['Stück', 1]
};
const packagePattern = /^(?:ca\.?\s*|approx\.?\s*)?(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|gramm|gr|g|liter|litres?|ml|cl|dl|l|stuck|stuks?|stk|pieces?|pcs?)\b(?:\s*[x×]\s*(\d+))?\.?$/i;

function readPack(text) {
  const match = packagePattern.exec(normal(text).trim());
  if (!match) return null;
  const [unit, factor] = measures[match[3]];
  const size = Number(match[2].replace(',', '.')) * factor * Number(match[1] || match[4] || 1);
  return Number.isFinite(size) && size > 0 ? { unit, size } : null;
}

const lightTerms = new Set(['light', 'leicht', 'leichte', 'fettreduziert', 'fettreduzierte']);

function lightCreamScore(product, candidate) {
  const cream = candidate.some(token => token === 'sahne' || token === 'kochsahne' || token === 'cremefine');
  const fat = normal(product).match(/(\d+(?:[.,]\d+)?)\s*%/);
  const lowFat = candidate.some(token => lightTerms.has(token)) || (fat && Number(fat[1].replace(',', '.')) <= 20);
  if (!cream || !lowFat || candidate.some(token => /^(?:schlagen|schlagsahne|vegan|pflanzlich|soja|soya|kokos)/.test(token))) return -1;
  return candidate.includes('cremefine') ? 3 : 4;
}

function identityScore(ingredient, product) {
  const target = words(ingredient), candidate = words(product);
  if (!target.length || !candidate.length) return -1;
  if (target.length === 2 && target.some(token => token === 'sahne' || token === 'kochsahne') &&
      target.some(token => lightTerms.has(token))) return lightCreamScore(product, candidate);
  if (preparations.some(form => candidate.some(word => word.includes(form)) && !target.some(word => word.includes(form)))) return -1;
  let score = 0;
  for (const term of target) {
    if (candidate.some(token => token === term || stem(token) === stem(term) || token.replace(/filets?$/, '') === term)) score += 2;
    else if (term.length >= 4 && candidate.some(token => token.startsWith(stem(term)) || token.endsWith(term) || stem(token).endsWith(stem(term)))) score += 1;
    else return -1;
  }
  return score;
}

const smallAmount = { EL: 8, TL: 12, Prise: 12, Msp: 12, Handvoll: 3, Zehe: 6, Scheibe: 4, Tasse: 2, Stück: 1 };

export function chooseProduct(name, need, products) {
  if (need.hasUnparsed || need.amounts.size > 1) return null;
  const [[unit, amount] = []] = need.amounts;
  if (!unit && !need.hasUnmeasured) return null;
  const stock = [...new Map(products.filter(product => productID(product.id)).map(product => [product.id, product])).values()];
  const ranked = [];
  stock.forEach((product, index) => {
    const score = identityScore(name, product.name);
    const available = Number.isInteger(product.maxCount) ? product.maxCount : 99;
    if (score < 0 || product.available === false || available < 1) return;
    const packs = [readPack(product.size), readPack(product.sizeHint)].filter(Boolean);
    const compatible = unit ? packs.find(candidate => candidate.unit === unit) : null;
    if (unit && !compatible && !(amount <= (smallAmount[unit] || 0))) return;
    const pack = compatible || packs[0];
    const count = compatible ? Math.ceil(amount / pack.size - 1e-8) : 1;
    if (count < 1 || count > Math.min(available, 99)) return;
    ranked.push({ id: product.id, name: product.name, score, index, unit: pack?.unit, size: pack?.size,
      count, amount: compatible ? amount : null, extra: compatible ? Math.max(0, count * pack.size - amount) : 0 });
  });
  const chosen = ranked.sort((a, b) => b.score - a.score || Number(b.amount !== null) - Number(a.amount !== null) || a.extra - b.extra || a.count - b.count || a.index - b.index)[0];
  return chosen ? { id: chosen.id, name: chosen.name, unit: chosen.unit || null, size: chosen.size || null,
    count: chosen.count, amount: chosen.amount } : null;
}
