import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';

const FONT = readFileSync(new URL('./public/fonts/recipe-print.ttf', import.meta.url));
const INK = '#24322a';
const MUTED = '#486254';
const RULE = '#b7c5bc';
const MARGIN = 32;

const labels = {
  en: {
    servings: n => n === 1 ? '1 serving' : `${n} servings`,
    ingredients: n => n === 1 ? '1 ingredient' : `${n} ingredients`,
    steps: n => n === 1 ? '1 step' : `${n} steps`,
    ingredientHeading: 'Ingredients', method: 'Directions', images: 'Screenshots and photos'
  },
  de: {
    servings: n => n === 1 ? '1 Portion' : `${n} Portionen`,
    ingredients: n => n === 1 ? '1 Zutat' : `${n} Zutaten`,
    steps: n => n === 1 ? '1 Schritt' : `${n} Schritte`,
    ingredientHeading: 'Zutaten', method: 'Zubereitung', images: 'Screenshots und Fotos'
  }
};

function imageFrom(input) {
  if (typeof input !== 'string' || input.length > 1_500_000 ||
      !/^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(input)) return null;
  const bytes = Buffer.from(input.slice(input.indexOf(',') + 1), 'base64');
  return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? bytes : null;
}

function readRecipe(input) {
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  if (!title || !Array.isArray(input.items) || !Array.isArray(input.steps) ||
      !input.items.every(item => typeof item?.name === 'string' && typeof item.note === 'string') ||
      !input.steps.every(step => typeof step === 'string') ||
      !Array.isArray(input.attachments) || input.attachments.length > 4)
    throw Object.assign(new Error('Invalid recipe data'), { status: 400 });
  const image = imageFrom(input.image);
  const attachments = input.attachments.map(imageFrom);
  if ((input.image && !image) || attachments.some(photo => !photo))
    throw Object.assign(new Error('Invalid recipe image'), { status: 400 });
  return { title, items: input.items, steps: input.steps, servings: input.servings, scale: input.scale, image, attachments };
}

function recipeLayout(pdf, recipe, locale, width, paint) {
  const block = (text, x, y, w, size, options = {}) => {
    const { color = INK, ...style } = options;
    pdf.font('Jakarta').fontSize(size);
    const config = { width: w, lineGap: 1.7, ...style };
    const h = pdf.heightOfString(text, config);
    if (paint) pdf.fillColor(color).text(text, x, y, { ...config, height: h + 1 });
    return h;
  };
  const line = (x, y, w, color = RULE, weight = 0.6) => {
    if (paint) pdf.lineWidth(weight).strokeColor(color).moveTo(x, y).lineTo(x + w, y).stroke();
  };
  const heading = (title, x, y, w) => {
    const height = block(title.toUpperCase(), x, y, w, 9.5, { color: MUTED, characterSpacing: 1 });
    line(x, y + height + 3, w, MUTED);
    return y + height + 8;
  };
  const picture = (image, x, y, w, h, cover) => {
    if (!paint) return;
    pdf.save().rect(x, y, w, h).clip();
    pdf.image(image, x, y, { ...(cover ? { cover: [w, h] } : { fit: [w, h] }), align: 'center', valign: 'center' });
    pdf.restore();
  };

  let y = 0;
  line(0, y, width, INK, 1.5);
  y += 11;
  y += block('REELMEAL', 0, y, width, 8, { color: MUTED, characterSpacing: 1.7 }) + 5;
  y += block(recipe.title, 0, y, width, 30) + 10;
  line(0, y, width);
  const facts = [
    Number.isFinite(recipe.servings) && recipe.servings > 0 ? locale.servings(recipe.servings)
      : Number.isFinite(recipe.scale) && recipe.scale > 0 && recipe.scale !== 1 ? `×${recipe.scale}` : '',
    locale.ingredients(recipe.items.length),
    recipe.steps.length ? locale.steps(recipe.steps.length) : ''
  ].filter(Boolean);
  y += 5;
  y += block(facts.join('   ·   '), 0, y, width, 10, { color: MUTED }) + 5;
  line(0, y, width);
  y += 12;

  if (recipe.image) {
    const photoHeight = recipe.attachments.length ? 126 : 158;
    picture(recipe.image, 0, y, width, photoHeight, true);
    y += photoHeight + 14;
  }

  const gap = 20;
  const ingredientWidth = recipe.steps.length ? (width - gap) * 0.40 : width;
  let left = heading(locale.ingredientHeading, 0, y, ingredientWidth);
  for (const { name, note } of recipe.items) {
    const noteWidth = note ? ingredientWidth * 0.37 : 0;
    const nameHeight = block(name, 0, left, ingredientWidth - noteWidth - (note ? 8 : 0), 10);
    const noteHeight = note ? block(note, ingredientWidth - noteWidth, left, noteWidth, 9.5, { align: 'right', color: MUTED }) : 0;
    left += Math.max(nameHeight, noteHeight) + 4;
    line(0, left, ingredientWidth);
    left += 5;
  }
  let right = y;
  if (recipe.steps.length) {
    const directionsX = ingredientWidth + gap;
    const directionsWidth = width - directionsX;
    right = heading(locale.method, directionsX, y, directionsWidth);
    recipe.steps.forEach((step, index) => {
      block(`${index + 1}.`, directionsX, right, 23, 10, { color: MUTED });
      right += block(step, directionsX + 24, right, directionsWidth - 24, 10.5) + 7;
    });
  }
  y = Math.max(left, right);
  if (recipe.attachments.length) {
    y = heading(locale.images, 0, y + 9, width);
    const stripGap = 8;
    const slot = Math.min(196, (width - (recipe.attachments.length - 1) * stripGap) / recipe.attachments.length);
    recipe.attachments.forEach((image, index) => picture(image, index * (slot + stripGap), y, slot, 106, false));
    y += 106;
  }
  return y;
}

export function renderRecipePDF(input, language) {
  const recipe = readRecipe(input), locale = labels[language] || labels.en;
  const pdf = new PDFDocument({ autoFirstPage: false, bufferPages: true, info: { Title: recipe.title } });
  const chunks = [];
  const output = new Promise((resolve, reject) => {
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
  try {
    pdf.addPage({ size: 'A4', margin: 0 });
    pdf.registerFont('Jakarta', FONT);
    const availableWidth = pdf.page.width - 2 * MARGIN;
    const availableHeight = pdf.page.height - 2 * MARGIN - 2;
    let width = availableWidth;
    let height = recipeLayout(pdf, recipe, locale, width, false);
    // Widen the virtual layout before scaling so dense recipes use the entire A4 width.
    for (let attempt = 0; height * availableWidth / width > availableHeight && attempt < 8; attempt++) {
      width *= Math.min(2, Math.max(1.05, height * availableWidth / (width * availableHeight)));
      height = recipeLayout(pdf, recipe, locale, width, false);
    }
    const scale = Math.min(availableWidth / width, availableHeight / height);
    pdf.save().translate(MARGIN, MARGIN).scale(scale);
    recipeLayout(pdf, recipe, locale, width, true);
    pdf.restore();
    if (pdf.bufferedPageRange().count !== 1) throw new Error('Recipe PDF exceeded one page');
    pdf.end();
  } catch (error) {
    pdf.destroy(error);
  }
  return output;
}
