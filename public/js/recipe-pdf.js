// Rezept als PDF: ein kleines, eigenständiges PDF (A4, Helvetica) ohne zusätzliche Bibliothek.
// Das Foto wird im Browser auf 16:9 beschnitten und als JPEG eingebettet; Text in WinAnsi (ä ö ü ß € …).
import { t } from './i18n.js';

const PAGE_W = 595.28, PAGE_H = 841.89, MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM = MARGIN + 24;
const INK = [0.14, 0.1, 0.16], MUTED = [0.46, 0.41, 0.49], ACCENT = [0.79, 0.5, 0], LINE = [0.9, 0.87, 0.92];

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
class Layout {
  constructor(photo) {
    this.photo = photo;
    this.pages = [];
    this.newPage();
  }
  newPage() {
    this.ops = [];
    this.pages.push(this.ops);
    this.top = PAGE_H - MARGIN;
    if (this.pages.length === 1 && this.photo) this.drawPhoto();
  }
  ensure(h) { if (this.top - h < BOTTOM) this.newPage(); }
  drawPhoto() {
    const ph = Math.min(CONTENT_W * 9 / 16, 250);
    this.ops.push(`q ${CONTENT_W.toFixed(2)} 0 0 ${ph.toFixed(2)} ${MARGIN} ${(this.top - ph).toFixed(2)} cm /Im0 Do Q`);
    this.top -= ph + 22;
  }
  textAt(str, x, baseline, size, bold, color) {
    this.ops.push(`BT ${rgb(color)} rg /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${baseline.toFixed(2)} Tm (${literal(str)}) Tj ET`);
  }
  text(str, x, size, bold, color, lineH = size * 1.38) {
    const baseline = this.top - size * 0.8;
    this.textAt(str, x, baseline, size, bold, color);
    this.top -= lineH;
    return baseline;
  }
  paragraph(text, { size = 11, bold = false, color = INK, x = MARGIN, width = CONTENT_W, lineH } = {}) {
    const clean = sanitize(text);
    if (!clean.trim()) return;
    for (const line of wrap(clean, size, bold, width)) {
      this.ensure(lineH || size * 1.38);
      this.text(line, x, size, bold, color, lineH || size * 1.38);
    }
  }
  heading(text, gap = 20) {
    this.ensure(gap + 34);
    this.top -= gap;
    this.text(sanitize(text.toUpperCase()), MARGIN, 12.5, true, INK, 26);
    this.ops.push(`${rgb(ACCENT)} rg ${MARGIN} ${(this.top + 14).toFixed(2)} ${CONTENT_W.toFixed(2)} 1.2 re f`);
    this.top -= 4;
  }
  rule() {
    this.ensure(14);
    this.top -= 4;
    this.ops.push(`${rgb(LINE)} RG 0.8 w ${MARGIN} ${this.top.toFixed(2)} m ${(PAGE_W - MARGIN).toFixed(2)} ${this.top.toFixed(2)} l S`);
    this.top -= 8;
  }
  item(name, note) {
    const size = 11, lineH = 16, x = MARGIN + 18, width = CONTENT_W - 18;
    const text = sanitize(name) + (note ? `  ·  ${sanitize(note)}` : '');
    const lines = wrap(text, size, false, width);
    lines.forEach((line, n) => {
      this.ensure(lineH);
      if (n === 0) {
        const baseline = this.top - size * 0.8;
        this.ops.push(`${rgb(MUTED)} RG 0.9 w ${(MARGIN + 1).toFixed(2)} ${(baseline - 1.5).toFixed(2)} 7.5 7.5 re S`);
      }
      this.text(line, x, size, false, INK, lineH);
    });
  }
  step(n, text) {
    const size = 11, lineH = 16, x = MARGIN + 22, width = CONTENT_W - 22;
    const lines = wrap(sanitize(text), size, false, width);
    lines.forEach((line, i) => {
      this.ensure(lineH);
      if (i === 0) this.textAt(`${n}.`, MARGIN, this.top - size * 0.8, size, true, ACCENT);
      this.text(line, x, size, false, INK, lineH);
    });
    this.top -= 3;
  }
  footer() {
    this.pages.forEach((ops, i) => {
      const n = `${i + 1} / ${this.pages.length}`;
      const y = 30;
      ops.push(`BT ${rgb(MUTED)} rg /F1 8 Tf 1 0 0 1 ${MARGIN} ${y} Tm (ReelMeal) Tj ET`);
      ops.push(`BT ${rgb(MUTED)} rg /F1 8 Tf 1 0 0 1 ${(PAGE_W - MARGIN - textWidth(n, 8, false)).toFixed(2)} ${y} Tm (${literal(n)}) Tj ET`);
    });
  }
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
    const target = 16 / 9;
    let sw = iw, sh = iw / target;
    if (sh > ih) { sh = ih; sw = ih * target; }
    const cw = Math.min(1000, Math.round(sw)), ch = Math.round(cw / target);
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

// data: { title, servings, intro, items:[{name,note}], steps:[], source, withIngredients, withSteps, withSource, withPhoto }
export async function recipePdf(data) {
  const photo = data.withPhoto === false ? null : await loadPhoto(data.image);
  const L = new Layout(photo);
  L.paragraph(data.title || t('Rezept'), { size: 22, bold: true, color: INK, lineH: 29 });
  if (data.servings) L.paragraph(t('Für {n} Portionen', { n: data.servings }), { size: 11, color: MUTED, lineH: 17 });
  if (data.intro) { L.top -= 4; L.paragraph(data.intro, { size: 10.5, color: MUTED }); }
  L.rule();
  if (data.withIngredients && data.items.length) {
    L.heading(t('Einkaufsliste'), 10);
    for (const it of data.items) L.item(it.name, it.note);
  }
  if (data.withSteps && data.steps.length) {
    L.heading(t('Zubereitung'), 22);
    data.steps.forEach((s, i) => L.step(i + 1, s));
  }
  if (data.withSource && data.source) {
    L.heading(t('Quelle'), 22);
    L.paragraph(data.source, { size: 9.5, color: MUTED });
  }
  L.footer();
  return { blob: buildPdf({ pages: L.pages, photo, title: data.title || t('Rezept') }), name: fileName(data.title) };
}
