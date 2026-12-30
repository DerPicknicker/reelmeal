import { $ } from './core.js';
import { LANG, t } from './i18n.js';

function appPhoto(path) {
  if (!path) return '';
  const url = new URL(path, location.href);
  return url.origin === location.origin && url.pathname.startsWith('/img/') ? url.href : '';
}

async function smallJPEG(source) {
  const img = new Image();
  img.src = source;
  await img.decode();
  const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.86);
}

export function setupRecipePDF(getRecipe) {
  const dialog = $('#pdfDlg'), button = $('#pdfPrint'), files = $('#pdfFiles'), error = $('#pdfError');
  let recipe;
  files.addEventListener('change', () => {
    $('#pdfSelection').textContent = Array.from(files.files, file => file.name).join(' · ');
    error.hidden = true;
  });
  $('#rPdf').addEventListener('click', () => {
    if (button.disabled) return;
    recipe = getRecipe();
    files.value = '';
    $('#pdfSelection').textContent = '';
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
    button.textContent = t('PDF wird erstellt …');
    const urls = chosen.map(file => URL.createObjectURL(file));
    try {
      const photo = $('#pdfPhoto').checked ? appPhoto(recipe.image) : '';
      const image = photo ? await smallJPEG(photo).catch(() => null) : null;
      const attachments = await Promise.all(urls.map(smallJPEG));
      const response = await fetch('/api/recipe-pdf', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-lang': LANG },
        body: JSON.stringify({ ...recipe, image, attachments })
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) throw new Error('PDF generation failed');
      const download = document.createElement('a');
      download.href = URL.createObjectURL(await response.blob());
      download.download = `${recipe.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 100)}.pdf`;
      if (dialog.open) {
        document.body.append(download);
        download.click();
        download.remove();
        dialog.close();
      }
      setTimeout(() => URL.revokeObjectURL(download.href), 60000);
    } catch {
      error.textContent = t('Das PDF konnte nicht erstellt werden. Prüfe die ausgewählten Bilder.');
      error.hidden = false;
    } finally {
      urls.forEach(url => URL.revokeObjectURL(url));
      button.disabled = false;
      button.textContent = t('PDF herunterladen');
    }
  });
}
