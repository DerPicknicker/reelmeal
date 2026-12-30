const ratings = ['low', 'medium', 'high'];
const scopes = ['unknown', 'serving', 'recipe', '100g'];
const sourceKinds = ['caption', 'transcript', 'text', 'structured', 'screenshot'];

const unit = '(?:kcal|kilocalories?|kilokalorien|calories?|kalorien)';
const number = '(\\d{1,6}(?:[.,]\\d{1,3})?)';
const mentions = new RegExp(`(?<![\\d.,+−–-])\\b${number}\\s*${unit}\\b|\\b${unit}(?:\\s*[:=]\\s*|\\s+)${number}\\b`, 'giu');
const leadIn = /(?:\d|\bbetween|\bzwischen)\s*(?:[-–−/]|to|bis|and|und)\s*$/i;

export const CALORIE_PROPERTY = {
  type: 'object',
  properties: {
    kcal: { type: ['number', 'null'] },
    confidence: { type: 'string', enum: ratings },
    quote: { type: 'string' }
  },
  required: ['kcal', 'confidence', 'quote'],
  additionalProperties: false
};

export const CALORIE_PROMPT = `
If the source explicitly states a food calorie value for this recipe, extract it as kcal.
Use food calories (kcal) only, and never calculate missing values from portions, macros or ingredients.
Copy a single short quote from the source verbatim, including the unit and the basis if stated
(e.g. "350 kcal per serving", "240 kcal pro 100 g"). Avoid ranges, comparisons, other dishes,
ad claims or diet targets. If the caption and transcript disagree, rate confidence low.
Rate confidence high when value, scope and recipe are explicit; medium for a plausible but less clear
or approximate statement; low for ambiguous wording or attribution. This rates the evidence,
not whether the author measured it correctly. If absent or unsuitable, return null kcal and an empty quote.`;

const compact = input => String(input ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();

function energyNumber(value) {
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(value)) return Number(value.replace(/[.,]/g, ''));
  return Number(value.replace(',', '.'));
}

function claims(text) {
  const values = [];
  for (const match of text.matchAll(mentions)) {
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    if (leadIn.test(before) || /^(?:\s*[/−–-]\s*\d|\s*(?:to|bis)\s+\d)/i.test(after)) continue;
    const value = energyNumber(match[1] || match[2]);
    if (Number.isFinite(value) && value >= 0 && value <= 100000) values.push({ value, index: match.index, length: match[0].length });
  }
  return values;
}

function readScope(quote) {
  if (/(?:pro|je|per|pour|por|\/)\s*100\s*g\b|\b100\s*g\s*(?:enthalten|contains?|:)/i.test(quote)) return '100g';
  if (/\b(?:pro|je|per|pour|por)\s+(?:serving|portion|portie|porci[oó]n)\b|\b(?:one|a|eine)\s+(?:serving|portion)\s+(?:has|contains|hat|enth[aä]lt)\b/i.test(quote))
    return 'serving';
  if (/\b(?:whole|entire)\s+(?:recipe|batch)\b|\b(?:gesamte[nms]?|ganze[nms]?)\s+rezept\b|\binsgesamt\b|\btotal\s+(?:recipe|batch)\b/i.test(quote))
    return 'recipe';
  return 'unknown';
}

function quoteClaims(quote, kcal) {
  const candidates = new Set(claims(quote).map(claim => claim.value));
  return candidates.size === 1 && candidates.has(kcal);
}

const lower = (a, b) => ratings[Math.min(ratings.indexOf(a), ratings.indexOf(b))];

export function validateCalories(input) {
  if (!input || !ratings.includes(input.confidence) || !scopes.includes(input.scope) ||
      !sourceKinds.includes(input.source) || !['model', 'source'].includes(input.method) || !Number.isFinite(input.kcal)) return null;
  const quote = compact(input.quote);
  if (!quote || quote.length > 240 || !quoteClaims(quote, input.kcal)) return null;
  const stated = readScope(quote);
  const scope = input.source === 'structured' && input.scope === 'serving' && stated === 'unknown' ? 'serving' : stated;
  let confidence = input.confidence;
  if (scope === 'unknown' || input.source === 'screenshot') confidence = lower(confidence, 'low');
  else if (input.source === 'transcript' || /\b(?:ca|about|approx(?:imately)?|rund|ungef[aä]hr|etwa)\b/i.test(quote))
    confidence = lower(confidence, 'medium');
  return { kcal: input.kcal, confidence, scope, quote, source: input.source, method: input.method };
}

export function structuredCalories(nutrition, yieldText) {
  if (typeof nutrition?.calories !== 'string') return null;
  const quoted = compact([nutrition.servingSize, nutrition.calories].filter(Boolean).join(' · '));
  const evidence = claims(quoted);
  if (evidence.length !== 1) return null;
  const yields = Array.isArray(yieldText) ? yieldText : [yieldText];
  const count = yields.some(value => /^\s*[1-9]\d*\s*(?:(?:servings?|portion(?:s|en)?)\s*)?$/i.test(String(value ?? '')));
  return validateCalories({ kcal: evidence[0].value, quote: quoted, source: 'structured', method: 'source',
    scope: count ? 'serving' : 'unknown', confidence: 'high' });
}

function extractSources(sources) {
  const candidates = [];
  for (const [source, raw] of sources) {
    for (const line of String(raw || '').split(/\n+/)) {
      const text = compact(line);
      for (const { value, index, length } of claims(text)) {
        const quote = text.slice(Math.max(0, index - 34), index + length + 28).trim();
        if (!quoteClaims(quote, value)) continue;
        candidates.push({ kcal: value, quote, scope: readScope(quote), source });
      }
    }
  }
  return candidates;
}

export function recipeCalories(model, sources, structured = null, screenshot = false) {
  const quote = compact(model?.quote);
  const alternatives = extractSources(sources);
  if (structured) alternatives.push(structured);
  if (quote && Number.isFinite(model?.kcal) && ratings.includes(model.confidence) && quoteClaims(quote, model.kcal)) {
    const exact = sources.find(([, text]) => compact(text).toLocaleLowerCase().includes(quote.toLocaleLowerCase()));
    const fromStructured = structured && structured.kcal === model.kcal && structured.quote.toLocaleLowerCase().includes(quote.toLocaleLowerCase());
    const source = exact?.[0] || (fromStructured ? 'structured' : screenshot ? 'screenshot' : null);
    if (source) {
      const scope = source === 'structured' ? structured.scope : readScope(quote);
      const conflict = alternatives.some(other => other.scope === scope && other.kcal !== model.kcal);
      return validateCalories({ kcal: model.kcal, quote, source, scope, method: 'model', confidence: conflict ? 'low' : model.confidence });
    }
  }
  if (structured) {
    const conflict = alternatives.some(other => other.scope === structured.scope && other.kcal !== structured.kcal);
    return { ...structured, confidence: conflict ? 'low' : structured.confidence };
  }
  const explicit = alternatives.filter(candidate => candidate.scope !== 'unknown');
  const list = explicit.length ? explicit : alternatives;
  const [first] = list;
  if (!first || list.some(candidate => candidate.kcal !== first.kcal || candidate.scope !== first.scope)) return null;
  return validateCalories({ ...first, confidence: 'medium', method: 'source' });
}
