import { $, esc } from './core.js';
import { LANG, t } from './i18n.js';

const printCSS = `
@page { size: A4; margin: 15mm 16mm; }
*, *::before { box-sizing: border-box; }
body { margin: 0; color: #242323; font: 10.5pt/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
header { border-top: 2pt solid #262525; padding-top: 4mm; }
.brand { margin: 0; color: #46594d; font-weight: 750; letter-spacing: .16em; font-size: 8pt; text-transform: uppercase; }
h1 { margin: 2mm 0 4mm; font: 36pt/1.02 Georgia, serif; letter-spacing: -.025em; }
.facts { display: flex; flex-wrap: wrap; gap: 2mm 8mm; padding: 2.5mm 0; border-top: 1px solid #aeb8af; border-bottom: 1px solid #aeb8af; font-weight: 650; }
header, h2 { break-after: avoid; }
img { display: block; max-width: 100%; }
.hero { width: 100%; height: 66mm; object-fit: cover; object-position: center; margin-top: 5mm; break-inside: avoid; }
.columns { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 7fr); gap: 8mm; margin-top: 6mm; align-items: start; }
.columns.single { grid-template-columns: minmax(0, 1fr); }
h2 { margin: 0 0 3mm; padding-bottom: 1.5mm; border-bottom: 1.5pt solid #51685b; font-size: 10pt; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: #384b40; }
ul, ol { margin: 0; padding: 0; }
li { break-inside: avoid; }
.ingredients { list-style: none; }
.ingredients li { padding: 1.5mm 0; border-bottom: 1px solid #d5dad6; }
.ingredients b { font-weight: 700; }
.directions { padding-left: 6mm; }
.directions li { padding: 0 0 2.5mm 1.5mm; white-space: pre-line; }
.directions li::marker { color: #40594a; font-weight: 800; }
.references { break-before: page; }
.references img { margin: 0 auto 5mm; width: auto; height: auto; max-height: 113mm; break-inside: avoid; border: 1px solid #d5dad6; }
`;

function printDocument(recipe, image, attachments) {
  const { title, servings, scale, items, steps } = recipe;
  const facts = [
    servings ? t('{n} Portionen', { n: servings }) : scale !== 1 ? `×${scale}` : '',
    t('{n} Zutaten im Rezept', { n: items.length }),
    steps.length ? t('{n} Schritte', { n: steps.length }) : ''
  ].filter(Boolean);
  return `<!doctype html><html lang="${LANG}"><meta charset="utf-8">
  <title>${esc(title)}</title><style>${printCSS}</style><body>
    <header><p class="brand">ReelMeal</p><h1>${esc(title)}</h1>
      <div class="facts">${facts.map(fact => `<span>${esc(fact)}</span>`).join('')}</div>
    </header>
    ${image ? `<img class="hero" src="${esc(image)}" alt="">` : ''}
    <div class="columns${steps.length ? '' : ' single'}">
      <section><h2>${t('Zutaten')}</h2><ul class="ingredients">
        ${items.map(({ name, note }) => `<li>${esc(name)}${note ? `<br><b>${esc(note)}</b>` : ''}</li>`).join('')}
      </ul></section>
      ${steps.length ? `<section><h2>${t('Zubereitung')}</h2>
        <ol class="directions">${steps.map(step => `<li>${step}</li>`).join('')}</ol></section>` : ''}
    </div>
    ${attachments.length ? `<section class="references"><h2>${t('Screenshots oder Fotos')}</h2>
      ${attachments.map(url => `<img src="${esc(url)}" alt="">`).join('')}</section>` : ''}
  </body></html>`;
}

function appPhoto(path) {
  if (!path) return '';
  const url = new URL(path, location.href);
  return url.origin === location.origin && url.pathname.startsWith('/img/') ? url.href : '';
}

export function setupRecipePDF(getRecipe) {
  const dialog = $('#pdfDlg'), button = $('#pdfPrint'), files = $('#pdfFiles'), error = $('#pdfError');
  let recipe, frame, attachmentURLs = [];
  function releasePrintView() {
    frame?.remove();
    attachmentURLs.forEach(url => URL.revokeObjectURL(url));
    attachmentURLs = [];
  }
  $('#rPdf').addEventListener('click', () => {
    if (button.disabled) return;
    releasePrintView();
    recipe = getRecipe();
    files.value = '';
    error.hidden = true;
    $('#pdfPhoto').checked = true;
    $('#pdfPhotoRow').hidden = !appPhoto(recipe.image);
    dialog.showModal();
  });
  button.addEventListener('click', async () => {
    const chosen = Array.from(files.files);
    error.hidden = true;
    if (chosen.length > 4 || chosen.some(file => file.size > 5_000_000 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type))) {
      error.textContent = t('Wähle bis zu 4 PNG-, JPEG-, WebP- oder GIF-Bilder mit je höchstens 5 MB.');
      error.hidden = false;
      return;
    }
    button.disabled = true;
    releasePrintView();
    const image = $('#pdfPhoto').checked ? appPhoto(recipe.image) : '';
    attachmentURLs = chosen.map(file => URL.createObjectURL(file));
    frame = document.createElement('iframe');
    frame.title = t('Rezept als PDF');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;bottom:0;right:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    frame.srcdoc = printDocument(recipe, image, attachmentURLs);
    try {
      await new Promise(resolve => {
        frame.addEventListener('load', resolve, { once: true });
        document.body.append(frame);
      });
      const hero = frame.contentDocument.querySelector('.hero');
      if (hero) await hero.decode().catch(() => hero.remove());
      await Promise.all([...frame.contentDocument.querySelectorAll('.references img')].map(img => img.decode()));
      if (dialog.open) frame.contentWindow.print();
    } catch {
      error.textContent = t('Die Druckansicht konnte nicht geladen werden. Prüfe die ausgewählten Bilder.');
      error.hidden = false;
    } finally { button.disabled = false; }
  });
}
