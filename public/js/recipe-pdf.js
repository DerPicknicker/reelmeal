// Rezept als PDF: ein kleines, eigenständiges PDF (A4, Helvetica) ohne zusätzliche Bibliothek.
// Das Foto wird im Browser als JPEG eingebettet; Text in WinAnsi (ä ö ü ß € …).
import { LANG, t } from './i18n.js';

const PAGE_W = 595.28, PAGE_H = 841.89, MARGIN = 32;
const CONTENT_W = PAGE_W - MARGIN * 2;
const CONTENT_H = PAGE_H - MARGIN * 2;
const PHOTO_H = 158;
const INK = [0.14, 0.20, 0.16], MUTED = [0.28, 0.38, 0.33], RULE = [0.72, 0.77, 0.74];

const labels = {
  en: {
    servings: n => n === 1 ? '1 serving' : `${n} servings`,
    ingredients: n => n === 1 ? '1 ingredient' : `${n} ingredients`,
    steps: n => n === 1 ? '1 step' : `${n} steps`,
    ingredientHeading: 'Ingredients', method: 'Directions'
  },
  de: {
    servings: n => n === 1 ? '1 Portion' : `${n} Portionen`,
    ingredients: n => n === 1 ? '1 Zutat' : `${n} Zutaten`,
    steps: n => n === 1 ? '1 Schritt' : `${n} Schritte`,
    ingredientHeading: 'Zutaten', method: 'Zubereitung'
  }
};

// ---------- Zeichen für WinAnsi ----------
const WIN = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89,
  'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
  '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f
};
function sanitize(s) {
  let out = '';
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0);
    if (ch === '\n' || ch === '\t') { out += ' '; continue; }
    if (c === 0xa0) { out += ' '; continue; }
    if (WIN[ch] != null) { out += String.fromCharCode(WIN[ch]); continue; }
    if (c <= 0xff && !(c >= 0x80 && c <= 0x9f)) { out += ch; continue; }
    if (c > 0xffff) continue; // Emoji & Co. passen nicht in die Standardschrift
    out += '?';
  }
  return out;
}
const literal = s => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const rgb = c => c.map(v => v.toFixed(2)).join(' ');

let measureCtx;
function textWidth(text, size, bold) {
  try {
    measureCtx ||= document.createElement('canvas').getContext('2d');
    measureCtx.font = `${bold ? '700' : '400'} ${size * 96 / 72}px Helvetica, Arial, sans-serif`;
    return measureCtx.measureText(text).width * 72 / 96;
  } catch {
    let w = 0;
    for (const ch of text) w += (/[ilI.,:;'|!]/.test(ch) ? .3 : /[mwMW]/.test(ch) ? .82 : .52) * size;
    return w;
  }
}

// Zeilenumbruch; sehr lange Wörter (Links) werden zeichenweise getrennt
function wrap(text, size, bold, maxW) {
  const out = [];
  for (const para of String(text).split(/\n/)) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = '';
    const flush = () => { if (line) { out.push(line); line = ''; } };
    for (let word of words) {
      while (textWidth(word, size, bold) > maxW) {
        let n = 1;
        while (n < word.length && textWidth(word.slice(0, n + 1), size, bold) <= maxW) n++;
        if (line) { flush(); continue; }
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      const test = line ? line + ' ' + word : word;
      if (textWidth(test, size, bold) <= maxW) line = test;
      else { flush(); line = word; }
    }
    flush();
  }
  return out;
}

// ---------- Seitenaufbau ----------
function recipeLayout(data, photo, width) {
  const ops = [];
  const locale = labels[LANG];
  const items = data.withIngredients ? data.items : [];
  const steps = data.withSteps ? data.steps : [];

  const block = (text, x, y, w, size, { bold = false, color = INK, spacing = 0, right = false } = {}) => {
    const clean = sanitize(text);
    if (!clean.trim()) return 0;
    const lineH = size * 1.2 + 1.7;
    const lines = wrap(clean, size, bold, w);
    lines.forEach((line, i) => {
      const left = right ? x + w - textWidth(line, size, bold) : x;
      const baseline = -(y + size + i * lineH);
      ops.push(`BT ${rgb(color)} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${spacing} Tc 1 0 0 1 ${left.toFixed(2)} ${baseline.toFixed(2)} Tm (${literal(line)}) Tj ET`);
    });
    return lines.length * lineH;
  };
  const rule = (x, y, w, color = RULE, weight = 0.6) => {
    ops.push(`${rgb(color)} RG ${weight} w ${x} ${-y} m ${(x + w).toFixed(2)} ${-y} l S`);
  };
  const heading = (title, x, y, w) => {
    const height = block(title.toUpperCase(), x, y, w, 9.5, { color: MUTED, spacing: 1 });
    rule(x, y + height + 3, w, MUTED);
    return y + height + 8;
  };

  let y = 0;
  rule(0, y, width, INK, 1.5);
  y += 11;
  y += block('REELMEAL', 0, y, width, 8, { color: MUTED, spacing: 1.7 }) + 5;
  y += block(data.title || t('Rezept'), 0, y, width, 30) + 10;

  const facts = [
    data.servings > 0 ? locale.servings(data.servings) : data.scale > 0 && data.scale !== 1 ? `×${data.scale}` : '',
    items.length ? locale.ingredients(items.length) : '',
    steps.length ? locale.steps(steps.length) : ''
  ].filter(Boolean);
  if (facts.length) {
    rule(0, y, width);
    y += 5;
    y += block(facts.join('   ·   '), 0, y, width, 10, { color: MUTED }) + 5;
  }
  rule(0, y, width);
  y += 12;

  if (photo) {
    const height = width * PHOTO_H / CONTENT_W;
    ops.push(`q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} 0 ${(-(y + height)).toFixed(2)} cm /Im0 Do Q`);
    y += height + 14;
  }
  if (data.intro) y += block(data.intro, 0, y, width, 10.5, { color: MUTED }) + 12;

  const gap = 20;
  const ingredientWidth = items.length && steps.length ? (width - gap) * 0.4 : width;
  let left = y;
  if (items.length) {
    left = heading(locale.ingredientHeading, 0, left, ingredientWidth);
    for (const { name, note } of items) {
      const noteWidth = note ? ingredientWidth * 0.37 : 0;
      const nameHeight = block(name, 0, left, ingredientWidth - noteWidth - (note ? 8 : 0), 10);
      const noteHeight = note ? block(note, ingredientWidth - noteWidth, left, noteWidth, 9.5, { color: MUTED, right: true }) : 0;
      left += Math.max(nameHeight, noteHeight) + 4;
      rule(0, left, ingredientWidth);
      left += 5;
    }
  }

  let right = y;
  if (steps.length) {
    const x = items.length ? ingredientWidth + gap : 0;
    const columnWidth = width - x;
    const indent = Math.max(24, textWidth(`${steps.length}.`, 10, false) + 6);
    right = heading(locale.method, x, right, columnWidth);
    steps.forEach((step, index) => {
      const numberHeight = block(`${index + 1}.`, x, right, indent, 10, { color: MUTED });
      const stepHeight = block(step, x + indent, right, columnWidth - indent, 10.5);
      right += Math.max(numberHeight, stepHeight) + 7;
    });
  }

  y = Math.max(left, right);
  if (data.withSource && data.source) {
    y = heading(t('Quelle'), 0, y + 9, width);
    y += block(data.source, 0, y, width, 9.5, { color: MUTED });
  }
  return { ops, height: y };
}

// ---------- Foto ----------
async function loadPhoto(src) {
  if (!src) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Foto'));
      img.src = src;
    });
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) return null;
    const target = CONTENT_W / PHOTO_H;
    let sw = iw, sh = iw / target;
    if (sh > ih) { sh = ih; sw = ih * target; }
    const cw = Math.max(1, Math.min(1000, Math.round(sw))), ch = Math.max(1, Math.round(cw / target));
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, cw, ch);
    const b64 = c.toDataURL('image/jpeg', 0.82).split(',')[1];
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { bytes, width: cw, height: ch };
  } catch { return null; }
}

// ---------- PDF schreiben ----------
export function buildPdf({ pages, photo = null, title = 'Rezept' }) {
  const objs = [];
  const add = o => (objs.push(o), objs.length);
  const catalogId = add(null), pagesId = add(null), infoId = add(null);
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const boldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const imageId = photo ? add(null) : null;
  const pageIds = [];
  pages.forEach((ops, i) => {
    const pageId = objs.length + 1;
    const contentId = pageId + 1;
    pageIds.push(pageId);
    const content = ops.filter(Boolean).join('\n');
    objs.push(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontId} 0 R /F2 ${boldId} 0 R >>${photo ? ` /XObject << /Im0 ${imageId} 0 R >>` : ''} >> /Contents ${contentId} 0 R >>`);
    objs.push({ stream: content });
  });
  objs[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  objs[infoId - 1] = `<< /Title (${literal(sanitize(title))}) /Producer (ReelMeal) >>`;
  if (photo) {
    objs[imageId - 1] = {
      stream: photo.bytes,
      dict: `<< /Type /XObject /Subtype /Image /Width ${photo.width} /Height ${photo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${photo.bytes.length} >>`
    };
  }

  const chunks = [];
  let length = 0;
  const push = part => {
    const b = typeof part === 'string' ? Uint8Array.from(part, ch => ch.charCodeAt(0) & 0xff) : part;
    chunks.push(b); length += b.length;
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offsets = [];
  objs.forEach((obj, i) => {
    offsets[i + 1] = length;
    push(`${i + 1} 0 obj\n`);
    if (obj && obj.stream !== undefined && typeof obj.stream !== 'string') {
      push(`${obj.dict}\nstream\n`); push(obj.stream); push('\nendstream');
    } else if (obj && obj.stream !== undefined) {
      const content = obj.stream;
      push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    } else push(obj);
    push('\nendobj\n');
  });
  const xref = length;
  let table = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) table += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

function fileName(title) {
  const s = String(title || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return (s || 'rezept') + '.pdf';
}

export async function recipePdf(data) {
  const photo = data.withPhoto === false ? null : await loadPhoto(data.image);
  let width = CONTENT_W;
  let layout = recipeLayout(data, photo, width);
  // Widen before scaling so dense recipes use the available A4 width.
  for (let attempt = 0; layout.height * CONTENT_W / width > CONTENT_H && attempt < 8; attempt++) {
    width *= Math.min(2, Math.max(1.05, layout.height * CONTENT_W / (width * CONTENT_H)));
    layout = recipeLayout(data, photo, width);
  }
  const scale = Math.min(CONTENT_W / width, CONTENT_H / layout.height);
  const page = [`q ${scale} 0 0 ${scale} ${MARGIN} ${PAGE_H - MARGIN} cm`, ...layout.ops, 'Q'];
  return {
    blob: buildPdf({ pages: [page], photo, title: data.title || t('Rezept') }),
    name: fileName(data.title)
  };
}
