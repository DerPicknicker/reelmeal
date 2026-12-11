// Rezept teilen: Text mit Einkaufsliste und Zubereitung kopieren/weitergeben oder als PDF speichern.
// Die Mengen sind bereits auf die im Rezept-Blatt gewählten Portionen umgerechnet.
import { $, toast, copyText } from './core.js';
import { t } from './i18n.js';
import { recipePdf } from './recipe-pdf.js';

const dlg = $('#recipeShareDlg');
let data = null;

const yes = id => !!$(id)?.checked;

export function recipeShareText(d) {
  const ing = d.withIngredients !== false && d.items.length;
  const steps = d.withSteps !== false && d.steps.length;
  if (!ing && !steps) return '';
  const lines = [d.title];
  if (d.servings) lines.push(t('Für {n} Portionen', { n: d.servings }));
  if (d.intro) lines.push('', d.intro);
  if (ing) {
    lines.push('', t('Einkaufsliste').toUpperCase());
    for (const it of d.items) lines.push(`☐ ${it.name}${it.note ? ` – ${it.note}` : ''}`);
  }
  if (steps) {
    lines.push('', t('Zubereitung').toUpperCase());
    d.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  }
  if (d.withSource && d.source) lines.push('', `${t('Quelle')}: ${d.source}`);
  return lines.join('\n');
}

function currentData() {
  return {
    ...data,
    withIngredients: yes('#rsIngredients'),
    withSteps: yes('#rsSteps'),
    withSource: yes('#rsSource'),
    withPhoto: yes('#rsPhoto')
  };
}

function render() {
  const d = currentData();
  const text = recipeShareText(d);
  const anything = d.withIngredients || d.withSteps;
  $('#rsPrev').textContent = text || (anything ? '' : t('Nichts ausgewählt'));
  $('#rsPrevBox').hidden = !text;
  $('#rsCopy').disabled = $('#rsGo').disabled = !text;
  $('#rsMsg').textContent = anything ? '' : t('Nichts ausgewählt');
  $('#rsMsg').className = 'msg';
}

function canSharePdf() {
  try {
    return typeof File === 'function' && !!navigator.canShare && !!navigator.share &&
      navigator.canShare({ files: [new File([''], 'rezept.pdf', { type: 'application/pdf' })] });
  } catch { return false; }
}

export function openRecipeShare(d) {
  data = d;
  $('#rsTitle').textContent = d.title || t('Rezept');
  const hasItems = d.items.length > 0, hasSteps = d.steps.length > 0;
  $('#rsIngRow').hidden = !hasItems;
  $('#rsStepsRow').hidden = !hasSteps;
  $('#rsSourceRow').hidden = !d.source;
  $('#rsPhotoRow').hidden = !d.image;
  $('#rsIngredients').checked = hasItems;
  $('#rsSteps').checked = hasSteps;
  $('#rsSource').checked = !!d.source;
  $('#rsPhoto').checked = !!d.image;
  const serv = d.servings ? t('Mengen für {n} Portionen.', { n: d.servings }) : '';
  $('#rsHint').textContent = serv;
  $('#rsHint').hidden = !serv;
  $('#rsPdfShare').hidden = !canSharePdf();
  render();
  if (!dlg.open) dlg.showModal();
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function makePdf(button) {
  const d = currentData();
  button.disabled = true;
  $('#rsMsg').textContent = t('PDF wird erstellt …');
  $('#rsMsg').className = 'msg';
  try {
    return await recipePdf(d);
  } catch (e) {
    $('#rsMsg').textContent = e.message || t('PDF konnte nicht erstellt werden.');
    $('#rsMsg').className = 'msg err';
    return null;
  } finally {
    button.disabled = false;
  }
}

$('#rsIngredients').addEventListener('change', render);
$('#rsSteps').addEventListener('change', render);
$('#rsSource').addEventListener('change', render);
$('#rsPhoto').addEventListener('change', render);

$('#rsCopy').addEventListener('click', async () => {
  const text = recipeShareText(currentData());
  if (!text) return;
  if (await copyText(text)) { dlg.close(); toast(t('Rezept als Text kopiert')); }
  else { $('#rsMsg').textContent = t('Teilen nicht möglich'); $('#rsMsg').className = 'msg err'; }
});

$('#rsGo').addEventListener('click', async () => {
  const d = currentData(), text = recipeShareText(d);
  if (!text) return;
  if (!navigator.share) {
    if (await copyText(text)) { dlg.close(); toast(t('Rezept als Text kopiert')); }
    else { $('#rsMsg').textContent = t('Teilen nicht möglich'); $('#rsMsg').className = 'msg err'; }
    return;
  }
  try { await navigator.share({ title: d.title, text }); dlg.close(); }
  catch (e) {
    if (e.name !== 'AbortError') {
      if (await copyText(text)) { dlg.close(); toast(t('Rezept als Text kopiert')); }
    }
  }
});

$('#rsPdf').addEventListener('click', async () => {
  const out = await makePdf($('#rsPdf'));
  if (!out) return;
  download(out.blob, out.name);
  dlg.close();
  toast(t('PDF gespeichert – „{name}“', { name: out.name }));
});

$('#rsPdfShare').addEventListener('click', async () => {
  const out = await makePdf($('#rsPdfShare'));
  if (!out) return;
  const file = new File([out.blob], out.name, { type: 'application/pdf' });
  if (!navigator.canShare || !navigator.canShare({ files: [file] })) {
    download(out.blob, out.name);
    dlg.close();
    toast(t('PDF gespeichert – „{name}“', { name: out.name }));
    return;
  }
  try { await navigator.share({ files: [file], title: data.title }); dlg.close(); }
  catch (e) {
    if (e.name !== 'AbortError') { download(out.blob, out.name); toast(t('PDF gespeichert – „{name}“', { name: out.name })); }
  }
});
