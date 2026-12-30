// Sprache der Oberfläche: Deutsch (Quelltexte) oder Englisch. Wahl unter „Mehr“, sonst nach Browsersprache.
// t('deutscher Text', {n}) liefert die Übersetzung; Abteilungen sind Daten (bleiben deutsch gespeichert) und werden
// nur für die Anzeige übersetzt (tg).
import { store } from './store.js';
const pref = store.get('lang', null);
export const LANG_PREF = pref === 'de' || pref === 'en' ? pref : 'auto';
export const LANG = LANG_PREF !== 'auto' ? LANG_PREF : /^de\b/i.test(navigator.language || '') ? 'de' : 'en';
export const LOCALE = LANG === 'de' ? 'de-DE' : 'en-GB';
document.documentElement.lang = LANG;

// Werte mit "||": Singular||Plural (gewählt über {n})
const EN = {
  'Zurück': 'Back', 'Weiter': 'Next',
  'Bild zum Kochschritt': 'Cooking step illustration', 'Videobild · {time}': 'Video still · {time}',
  'Vollbild kochen': 'Cook fullscreen', 'Vollbild verlassen': 'Exit fullscreen',
  'Schritt {n} von {total}': 'Step {n} of {total}', '{n} von {total} erledigt': '{n} of {total} done',
  'PDF exportieren': 'Export PDF', 'Rezept als PDF': 'Recipe PDF',
  'Rezeptfoto einfügen': 'Include recipe photo', 'Screenshots oder Fotos': 'Screenshots or photos',
  'Eine Seite · Hochformat': 'One page · Portrait',
  'Optional, bis zu 4 Bilder mit je 5 MB.': 'Optional, up to 4 images of 5 MB each.',
  'PDF herunterladen': 'Download PDF', 'PDF wird erstellt …': 'Creating PDF …',
  'Wähle bis zu 4 PNG-, JPEG-, WebP- oder GIF-Bilder mit je höchstens 5 MB.': 'Choose up to 4 PNG, JPEG, WebP or GIF images of 5 MB or less each.',
  'Code erneut senden': 'Resend code',
  'Neuer Code gesendet. Der vorherige Code ist ungültig.': 'New code sent. The previous code is invalid.',
  'Verbindung erneut speichern': 'Retry saving the connection',
  'Anmeldung bestätigt. Speichere die Verbindung erneut.': 'Sign-in verified. Retry saving the connection.',
  'Rezeptzutaten aus Einkaufsliste und Essensplan mit dem Picnic-Warenkorb synchronisieren.': 'Sync recipe ingredients from your shopping list and meal plan to Picnic.',
  'Land': 'Country', 'E-Mail': 'Email', 'Passwort': 'Password', 'Bestätigungscode per': 'Send verification code by',
  'Mit Picnic verbinden': 'Connect Picnic', 'Bestätigungscode': 'Verification code', 'Bestätigen': 'Verify',
  'Automatisch synchronisieren': 'Sync automatically', 'Jetzt synchronisieren': 'Sync now', 'Verbindung trennen': 'Disconnect',
  'Zutaten prüfen': 'Review ingredients', 'Automatisch zugeordnet': 'Automatically matched', 'Automatisch zugeordnet ({n})': 'Automatically matched ({n})', 'Picnic-Produkte suchen': 'Search Picnic products', 'Suchen': 'Search',
  'Produkt': 'Product', 'Menge pro Packung': 'Quantity per pack', 'Einheit': 'Unit', 'Stück': 'Pieces',
  'Packungen pro Mahlzeit': 'Packs per meal', 'Zuordnung speichern': 'Save match', 'Gespeicherte Zuordnungen': 'Saved matches',
  'Gib den von Picnic gesendeten Code ein.': 'Enter the code Picnic sent you.',
  'Picnic-Warenkorb wird synchronisiert …': 'Syncing your Picnic cart …',
  'Zuletzt synchronisiert: {date}': 'Last synced {date}', 'Synchronisierung aktiv.': 'Sync is on.',
  'Verbunden. Synchronisierung pausiert.': 'Connected. Sync is paused.',
  'Picnic benötigt Python 3.13 und das installierte Picnic-Paket.': 'Picnic requires Python 3.13 or later with the Picnic package installed.',
  'Picnic-Anmeldung fehlgeschlagen oder abgelaufen. Bitte erneut anmelden.': 'Picnic login failed or expired. Sign in again.',
  'Der Bestätigungscode ist ungültig oder abgelaufen.': 'The verification code is invalid or expired.',
  'Picnic konnte die Anfrage nicht abschließen.': 'Picnic could not complete the request.',
  'Picnic hat zu viele Anfragen gemeldet. Warte vor dem nächsten Abgleich.': 'Picnic reported too many requests. Wait before syncing again.',
  'Automatische Synchronisierung nach Fehlern angehalten. Starte den Abgleich manuell.': 'Automatic sync paused after errors. Start a manual sync.',
  'Synchronisierung fehlgeschlagen ({n}/3).': 'Sync failed ({n}/3).',
  'Automatische Synchronisierung angehalten. Nutze „Jetzt synchronisieren“, um sie wieder aufzunehmen.': 'Automatic sync paused. Use “Sync now” to resume it.',
  'Nächster Versuch frühestens: {date}': 'Next attempt no earlier than: {date}',
  'Kopiere den Fehlerbericht und teile ihn mit dem ReelMeal-Support.': 'Copy the error report and share it with ReelMeal support.',
  'Picnic-Fehlerbericht': 'Picnic error report', 'Fehlerbericht kopieren': 'Copy error report',
  'Fehlerbericht kopiert.': 'Error report copied.',
  'Bitte kopiere den markierten Fehlerbericht manuell.': 'Please copy the selected error report manually.',
  'Bitte prüfe deine Picnic-Eingaben.': 'Check the information you entered for Picnic.',
  'Aktiviere zuerst die Synchronisierung.': 'Turn on sync first.',
  'Trenne zuerst das aktuell verbundene Konto.': 'Disconnect the current account first.',
  'Für dieses Produkt ist bereits eine andere Packungsgröße gespeichert.': 'Another pack size is already saved for this product.',
  'Ein Rezept im Essensplan konnte nicht geladen werden.': 'A meal plan recipe could not be loaded.',
  'Eine Menge im Essensplan überschreitet 99 Packungen.': 'An amount in the meal plan exceeds 99 packs.',
  'Picnic hat eine andere Warenkorbmenge gemeldet.': 'Picnic reported a different cart quantity.',
  'Die Picnic-Einstellungen konnten nicht gespeichert oder gelesen werden.': 'Picnic settings could not be read or saved.',
  'Picnic-Verbindung trennen?': 'Disconnect Picnic?', 'Picnic-Zuordnung entfernen?': 'Remove this Picnic match?',
  'Picnic sucht beim nächsten Abgleich automatisch ein passendes Produkt.': 'ReelMeal will look for a matching product at the next sync.',
  'Keine passenden Picnic-Produkte gefunden.': 'No matching Picnic products found.',
  '{n} kcal pro Portion': '{n} kcal per serving', '{n} kcal für das ganze Rezept': '{n} kcal for the whole recipe',
  '{n} kcal pro 100 g': '{n} kcal per 100 g', '{n} kcal (Bezugsmenge unbekannt)': '{n} kcal (basis unspecified)',
  'Hoch': 'High', 'Mittel': 'Medium', 'Niedrig': 'Low', 'Quellensicherheit: {level}': 'Source confidence: {level}',
  'Videobeschreibung': 'Video caption', 'Video-Mitschrift': 'Video transcript', 'Rezepttext': 'Recipe text',
  'Nährwertangabe der Rezeptseite': 'Published nutrition data', 'Text im Screenshot': 'Screenshot text',
  'KI-Bewertung': 'AI assessment', 'Quellenangabe': 'Source declaration',
  'Umgerechnet auf {n} Portionen: {kcal} kcal': 'Scaled to {n} servings: {kcal} kcal',
  'Rezeptlinks': 'Recipe links', 'Rezeptseiten, Reels oder Shorts einfügen': 'Paste recipe sites, Reels, or Shorts',
  'Bis zu 20 Links auf einmal, jeweils in einer eigenen Zeile.': 'Add up to 20 links at once, one per line.',
  'Import starten': 'Start import', 'Import-Warteschlange': 'Import queue',
  'In Warteschlange': 'Queued', 'Bereit zur Prüfung': 'Ready to review', 'Import fehlgeschlagen': 'Import failed',
  'Erneut versuchen': 'Retry', 'Rezept prüfen': 'Review recipe',
  '{n} ausstehend · {ready} bereit · {errors} fehlgeschlagen': '{n} pending · {ready} ready · {errors} failed',
  'Bis zu 20 gültige HTTP- oder HTTPS-Links eingeben.': 'Enter up to 20 valid HTTP or HTTPS links.',
  'Diese Links sind bereits in der Warteschlange.': 'These links are already in the queue.',
  'Zu wenig Platz in der Warteschlange. Entferne zuerst fertige Einträge.': 'The queue is full. Remove completed entries to make room.',
  'Wartet auf Verbindung …': 'Waiting for connection …',
  'Das PDF konnte nicht erstellt werden. Prüfe die ausgewählten Bilder.': 'The PDF could not be created. Check the selected images.',
  // Navigation, Kopf
  'Einkaufsliste': 'Shopping list', 'Einkauf': 'List', 'Essensplan': 'Meal plan', 'Rezepte': 'Recipes', 'Einstellungen': 'Settings',
  'Liste': 'List', 'Plan': 'Plan', 'Mehr': 'More', 'Bereiche': 'Sections', 'Verbindung': 'Connection', 'Liste teilen': 'Share list', 'Welche Listen sollen geteilt werden?': 'Which lists do you want to share?', 'Mengen und Notizen mitschicken': 'Include quantities and notes', 'Vorschau': 'Preview', 'Kopieren': 'Copy', 'Teilen': 'Share', 'Einkaufen': 'Go shopping',
  'Lebensmittel': 'Groceries', 'Haushalt': 'Household', 'Sonstiges': 'Other', 'Standard': 'Default', 'Sortierung nach Laufweg im Markt': 'Sort by store layout', 'Markt (Sortierung)': 'Store (sort order)',
  // Liste
  '{n} offen': '{n} open', '{n} erledigt': '{n} done', 'Erledigt': 'Done', 'Alle zurücksetzen': 'Untick all', 'Löschen': 'Delete',
  'Noch nichts auf der {list}-Liste': 'Nothing on the {list} list yet', 'Unten eintippen – z. B. „2 l Milch, Butter“ – oder {mic} sprechen.': 'Type below – e.g. “2 l milk, butter” – or {mic} speak.',
  'Alles erledigt!': 'All done!', '{n} Artikel abgehakt.': 'One item ticked off.||{n} items ticked off.',
  'erledigte Artikel gelöscht': 'done items deleted', 'erledigte Artikel entfernt': 'done items removed', '{n} {label}': '{n} {label}',
  '{n} Häkchen entfernt': 'Unticked one item||Unticked {n} items', '„{name}“ stand schon drauf – Menge ergänzt': '“{name}” was already on the list – quantity added',
  '„{name}“ → {where}{group}': '“{name}” → {where}{group}', '{n} Artikel hinzugefügt': 'One item added||{n} items added', ' ({n} ergänzt)': ' ({n} merged)',
  '„{name}“ gelöscht': '“{name}” deleted', 'Artikel hinzufügen …': 'Add items …', 'Artikel hinzufügen': 'Add items', 'Per Sprache hinzufügen': 'Add by voice', 'Hinzufügen': 'Add',
  'Allgemein': 'General', 'Liste': 'List', 'Neue Liste': 'New list', 'Liste bearbeiten': 'Edit list', 'z. B. Geschenkideen': 'e.g. Gift ideas',
  'Wer sieht die Liste?': 'Who can see the list?', 'Geteilt': 'Shared', 'Privat': 'Private', 'Anlegen': 'Create', 'Unterliste': 'Sub-list',
  'Alle Geräte sehen und bearbeiten sie.': 'All devices can see and edit it.', 'Nur auf diesem Gerät sichtbar.': 'Only visible on this device.',
  'Privat machen kann nur das Gerät, das die Liste angelegt hat.': 'Only the device that created the list can make it private.',
  'Die Liste verschwindet dann von den anderen Geräten.': 'The list will then disappear from the other devices.',
  'Alle Geräte sehen die Liste dann mit allen Einträgen.': 'All devices will then see the list with all its entries.',
  'Privat heißt: nur dieses Gerät. Auf einem anderen Handy oder nach dem Löschen der App-Daten ist die Liste nicht zu sehen.': 'Private means this device only. The list won’t show up on another phone or after clearing the app’s data.',
  'Liste „{name}“ angelegt – alle Geräte sehen sie': 'Created list “{name}” – all devices can see it', 'Private Liste „{name}“ angelegt': 'Created private list “{name}”',
  'Liste „{name}“ löschen?': 'Delete list “{name}”?', 'Ein Eintrag wird mit gelöscht.||{n} Einträge werden mit gelöscht.': 'One entry will be deleted with it.||{n} entries will be deleted with it.',
  'Liste „{name}“ gelöscht': 'Deleted list “{name}”', '„{name}“ ist noch leer': '“{name}” is still empty',
  'Unten eintippen – alle Geräte sehen die Einträge.': 'Type below – all devices see the entries.', 'Unten eintippen – nur dieses Gerät sieht die Einträge.': 'Type below – only this device sees the entries.',
  'Vorschläge': 'Suggestions', 'Notiz hinzufügen …': 'Add a note …', 'Noch keine Notizen': 'No notes yet',
  'Unten eintippen – z. B. „Paket abholen“ oder „Geschenk für Oma“.': 'Type below – e.g. “pick up parcel” or “gift for grandma”.', '„{name}“ notiert': '“{name}” noted', '{n} Notizen hinzugefügt': 'One note added||{n} notes added', '{name} bearbeiten': 'Edit {name}',
  'Im Markt': 'In the store', 'Im {name}': 'At {name}', 'noch {n} {list}': '{n} left', '{list} komplett': 'all done', 'Abschließen ({n})': 'Finish ({n})', 'Beenden': 'Stop',
  'Abschließen': 'Finish', 'Einkaufsmodus verlassen': 'Leave shopping mode', 'Tipp: oben den Markt wählen – die Liste sortiert sich nach dem Laufweg.': 'Tip: pick the store above – the list sorts itself by aisle.',
  'Die Liste ist leer.': 'The list is empty.', 'Liste in die Zwischenablage kopiert': 'List copied to clipboard', 'Teilen nicht möglich': 'Sharing not possible',
  'Rückgängig': 'Undo', 'Artikel bearbeiten': 'Edit item', 'Schließen': 'Close', 'Name': 'Name', 'Menge / Notiz': 'Quantity / note', 'z. B. 500 g': 'e.g. 500 g',
  'Abteilung': 'Aisle', 'Speichern': 'Save', 'Gerätename gespeichert': 'Device name saved',
  // Plan
  'Vorherige Woche': 'Previous week', 'Nächste Woche': 'Next week', 'Diese Woche': 'This week', 'Letzte Woche': 'Last week', 'KW {n}': 'Week {n}',
  'Auf die Liste': 'Add to list', 'Auf die Liste ({n})': 'Add to list ({n})', 'Vorschlagen': 'Suggest',
  'Tag antippen zum Planen · Zutaten werden auf die Portionen umgerechnet.': 'Tap a day to plan · ingredients are scaled to the servings.',
  'Essen planen': 'Plan a meal', '{n} Portionen': 'One serving||{n} servings', 'ohne Rezept': 'no recipe', 'Rezept': 'Recipe', 'Rezept ansehen': 'View recipe', 'oder': 'or',
  'Eigener Eintrag': 'Own entry', 'z. B. Pizza bestellen, Reste …': 'e.g. order pizza, leftovers …', 'Portionen': 'Servings', 'Entfernen': 'Remove',
  'Die Zutaten stehen schon auf der Einkaufsliste.': 'The ingredients are already on the shopping list.', 'Zutaten nochmal auf die Liste': 'Add ingredients again',
  'Zutaten dieses Tages auf die Liste': 'Add this day’s ingredients', 'Rezepte werden geladen …': 'Loading recipes …', '– kein Rezept –': '– no recipe –',
  'Offline – keine Rezepte': 'Offline – no recipes', 'Rezept wählen oder Eintrag schreiben': 'Pick a recipe or write an entry', '„{title}“ entfernt': '“{title}” removed',
  'Vorschlag für die Woche': 'Suggestion for the week', 'Neu würfeln': 'Shuffle again', 'Übernehmen': 'Apply', 'Die KI stellt eine Woche zusammen …': 'The AI is putting a week together …',
  'Wird zusammengestellt …': 'Putting it together …', 'Keine freien Tage in dieser Woche.': 'No free days this week.', 'Vorschlag der KI aus deinen Rezepten:': 'AI suggestion from your recipes:',
  'Zufällige Auswahl aus deinen Rezepten (zuletzt Gegessenes kommt zuletzt dran):': 'Random pick from your recipes (recently eaten ones come last):',
  // Rezepte
  'Neues Rezept': 'New recipe', 'Link zu einer Rezeptseite, einem Instagram-Reel oder YouTube-Short – oder ein Foto vom Rezept.': 'Link to a recipe page, an Instagram Reel or a YouTube Short – or a photo of the recipe.',
  'Link einfügen': 'Paste link', 'Laden': 'Load', 'Foto oder Screenshot wählen': 'Choose photo or screenshot', 'Rezepte durchsuchen': 'Search recipes',
  'Meine Rezepte': 'My recipes', '{n} Port.': '{n} serv.', '{n} Zutaten': 'One ingredient||{n} ingredients', '{n} Schritte': 'One step||{n} steps',
  'Offline – Rezepte nicht verfügbar.': 'Offline – recipes not available.', 'Kein Rezept mit „{q}“.': 'No recipe matching “{q}”.', 'Noch keine Rezepte': 'No recipes yet',
  'Oben einen Link einfügen – oder aus Instagram/YouTube teilen.': 'Paste a link above – or share from Instagram/YouTube.',
  'Noch keine Rezepte – unter „Rezepte“ einen Link einfügen.': 'No recipes yet – paste a link under “Recipes”.',
  'Video wird geladen …': 'Loading video …', 'Foto wird gelesen …': 'Reading photo …', 'Rezept wird gelesen …': 'Reading recipe …', 'Video wird verarbeitet …': 'Processing video …',
  'Im Video „{title}“ wurde kein Rezept erkannt – weder in der Beschreibung noch im Gesprochenen.': 'No recipe found in the video “{title}” – neither in the description nor in what is said.',
  'Keine Zutaten gefunden.': 'No ingredients found.', 'Offline – zum Importieren wird eine Verbindung gebraucht.': 'Offline – importing needs a connection.',
  'Bild konnte nicht geladen werden.': 'Could not load the image.', 'Gemerkt': 'Saved', 'Video': 'Video', '(Rezept für {n})': '(recipe for {n})',
  '({n} Schritte)': '(one step)||({n} steps)', 'Menge': 'Amount', '(Portionen im Rezept unbekannt)': '(servings not given in the recipe)', 'Zutaten': 'Ingredients', 'Zubereitung': 'Method', 'Mitschrift des Videos': 'Video transcript',
  'Abgewählt: Vorräte und was schon auf der Liste steht.': 'Unticked: pantry staples and what is already on the list.',
  'In meinen Rezepten speichern': 'Save to my recipes', 'Beim Hinzufügen zur Liste auch speichern': 'Also save when adding to the list', '„{title}“ in deinen Rezepten gespeichert': 'Saved “{title}” to your recipes', 'Auch in meinen Rezepten speichern (mit meiner Auswahl)': 'Also save to my recipes (with my selection)',
  'Rezept löschen': 'Delete recipe', 'Planen': 'Plan', 'Keine': 'None', 'Alle': 'All', 'steht schon drauf': 'already on list', 'Vorrat': 'pantry',
  '{n} auf die Liste': 'Add one to list||Add {n} to list', 'Nichts ausgewählt': 'Nothing selected', '{n} Zutaten auf die Liste gesetzt': 'Added one ingredient to the list||Added {n} ingredients to the list',
  '„{title}“ aus deinen Rezepten löschen?': 'Delete “{title}” from your recipes?', '„{title}“ gelöscht': '“{title}” deleted', 'Löschen hat nicht geklappt.': 'Deleting failed.',
  'Für welchen Tag?': 'Which day?', '„{title}“ – an welchem Tag?': '“{title}” – which day?', 'Heute': 'Today', 'Morgen': 'Tomorrow', 'frei': 'free', 'wird ersetzt': 'will be replaced',
  '„{title}“ für {day} geplant': '“{title}” planned for {day}', 'Rezept wird geladen …': 'Loading recipe …', 'Wird geladen …': 'Loading …',
  'Rezept teilen': 'Share recipe', 'Einkaufsliste (Zutaten)': 'Shopping list (ingredients)', 'Zubereitung (Schritte)': 'Method (steps)',
  'Quelle/Link mitschicken': 'Include source link', 'Foto im PDF': 'Photo in the PDF', 'Quelle': 'Source',
  'Mengen für {n} Portionen.': 'Quantities for one serving.||Quantities for {n} servings.', 'Für {n} Portionen': 'For one serving||For {n} servings',
  'Rezept als Text kopiert': 'Recipe copied as text', 'PDF wird erstellt …': 'Creating PDF …', 'PDF konnte nicht erstellt werden.': 'Could not create the PDF.',
  'PDF gespeichert – „{name}“': 'PDF saved – “{name}”', 'PDF teilen': 'Share PDF',
  'Zutaten für den Plan': 'Ingredients for the plan', 'Zutaten werden zusammengestellt …': 'Collecting ingredients …', 'Nicht geladen: {list}': 'Not loaded: {list}',
  // Einstellungen
  'Dieses Gerät': 'This device', 'Name – erscheint in Benachrichtigungen': 'Name – shown in notifications', 'z. B. Kim': 'e.g. Kim',
  'Sprache': 'Language', 'Automatisch': 'Automatic', 'Standard-Portionen': 'Default servings', 'weniger': 'fewer', 'mehr': 'more',
  'KI-Anbindung': 'AI provider', 'Für Rezept-Import, Videos, Screenshots, Wochenvorschlag und Spracheingabe.': 'For recipe import, videos, screenshots, weekly suggestions and voice input.',
  'Anbieter': 'Provider', 'Lokal (Ollama)': 'Local (Ollama)', 'Aus': 'Off', 'API-Key': 'API key', 'Gespeicherten Key löschen': 'Delete saved key',
  'Modell (leer = Standard)': 'Model (empty = default)', 'Testen': 'Test', 'Teste …': 'Testing …', 'Offline – KI-Einstellungen nicht verfügbar.': 'Offline – AI settings not available.',
  'Aktiv: {label}.': 'Active: {label}.', 'Aktiv: keine KI.': 'Active: no AI.', 'gespeichert ({hint})': 'saved ({hint})', ' – aus .env': ' – from .env',
  'Automatisch: Ollama, falls eingerichtet, sonst der erste Anbieter mit Key.': 'Automatic: Ollama if configured, otherwise the first provider with a key.',
  'Läuft auf deinem Server ({model}) – nichts verlässt das Haus.': 'Runs on your server ({model}) – nothing leaves the house.',
  'Ollama ist nicht eingerichtet (OLLAMA_URL).': 'Ollama is not configured (OLLAMA_URL).',
  'Rezepte, Screenshots und Mitschriften gehen an Anthropic.': 'Recipes, screenshots and transcripts are sent to Anthropic.',
  'Rezepte, Screenshots und Mitschriften gehen an OpenAI.': 'Recipes, screenshots and transcripts are sent to OpenAI.',
  'Rezepte und Mitschriften gehen an DeepSeek (China). Kein Screenshot-Import – DeepSeek liest keine Bilder.': 'Recipes and transcripts are sent to DeepSeek (China). No screenshot import – DeepSeek cannot read images.',
  'Ohne KI: nur Rezeptseiten mit Rezept-Daten (z. B. Chefkoch), Spracheingabe per Regeln.': 'Without AI: only recipe pages with structured data, voice input via rules.',
  ' Der Key wird nur auf dem Server gespeichert.': ' The key is stored on the server only.', '✓ {label} antwortet ({s} s): {items}': '✓ {label} answers ({s} s): {items}', 'leer': 'empty',
  'Gespeichert – {label}.': 'Saved – {label}.', 'Gespeichert – KI ist aus.': 'Saved – AI is off.', 'Gespeicherten {name}-Key löschen?': 'Delete the saved {name} key?', 'Key gelöscht.': 'Key deleted.',
  'Märkte & Laufweg': 'Stores & aisle order', 'Abbrechen': 'Cancel', 'Erledigte löschen?': 'Delete done items?',
  'Ein abgehakter Eintrag in „{list}“ wird entfernt.||{n} abgehakte Einträge in „{list}“ werden entfernt.': 'One ticked item in “{list}” will be removed.||{n} ticked items in “{list}” will be removed.',
  'Einkauf abschließen?': 'Finish shopping?', 'Ein abgehakter Eintrag wird von der Liste entfernt.||{n} abgehakte Einträge werden von der Liste entfernt.': 'One ticked item will be removed from the list.||{n} ticked items will be removed from the list.',
  'Rezepte aus deiner Mealie-Instanz unter „Rezepte“ anzeigen. Den Token in Mealie unter Profil → API-Tokens erzeugen.': 'Show recipes from your Mealie instance under “Recipes”. Create the token in Mealie under Profile → API Tokens.',
  'Adresse': 'Address', 'API-Token': 'API token', 'Gespeicherten Token löschen': 'Delete saved token', 'Prüfen und speichern': 'Check and save', 'Token einfügen': 'Paste token',
  'Nicht eingerichtet.': 'Not set up.', 'Eingerichtet.': 'Set up.', 'Ohne Token – nur öffentliche Rezepte.': 'No token – public recipes only.', ' Der Token wird nur auf dem Server gespeichert.': ' The token is stored on the server only.',
  '✓ Verbunden – {n} Rezepte in Mealie.': '✓ Connected – one recipe in Mealie.||✓ Connected – {n} recipes in Mealie.', 'Gespeichert – Mealie ist aus.': 'Saved – Mealie is off.', 'Token gelöscht.': 'Token deleted.',
  'Gespeicherten Mealie-Token löschen?': 'Delete the saved Mealie token?', 'Markt wählen': 'Choose store', 'Neu': 'New', 'Reihenfolge so, wie du durch den Markt läufst:': 'Order in which you walk through the store:',
  'Markt löschen': 'Delete store', 'Noch kein Markt angelegt.': 'No store yet.', '{g} nach oben': 'Move {g} up', '{g} nach unten': 'Move {g} down',
  'Gelernte Reihenfolge übernehmen (aus {n} Einkäufen)': 'Use learned order (from {n} trips)', 'Neuer Markt': 'New store', 'Markt „{name}“ löschen?': 'Delete store “{name}”?', 'Märkte gespeichert': 'Stores saved',
  'Benachrichtigungen': 'Notifications', 'An': 'On',
  'Benachrichtigungen sind für diese Seite blockiert – in den Browser- bzw. App-Einstellungen erlauben.': 'Notifications are blocked for this site – allow them in the browser or app settings.',
  'Du bekommst eine Nachricht, wenn andere etwas ändern – gesammelt, sobald 30 Sekunden nichts mehr passiert.': 'You get a message when others change something – batched once nothing has happened for 30 seconds.',
  'Für Benachrichtigungen die Seite zum Home-Bildschirm hinzufügen und von dort öffnen.': 'For notifications, add the page to the home screen and open it from there.',
  '{n} Änderung(en) warten auf Verbindung – werden automatisch gesendet.': 'One change is waiting for a connection – it will be sent automatically.||{n} changes are waiting for a connection – they will be sent automatically.',
  'Verbunden – Änderungen erscheinen sofort auf allen Geräten.': 'Connected – changes appear on all devices right away.',
  'Keine Verbindung – Änderungen werden auf dem Gerät gespeichert und später gesendet.': 'Offline – changes are kept on this device and sent later.',
  // Sprache
  'Tippen und sprechen': 'Tap and speak', 'Weiter sprechen': 'Keep talking', '{t} · Fertig? Tippen': '{t} · Done? Tap',
  'Hier erscheint, was du gesagt hast – du kannst auch tippen oder korrigieren': 'What you said appears here – you can also type or correct it',
  'Neu sprechen': 'Speak again', 'Artikel erkennen': 'Recognise items',
  'Kein Zugriff aufs Mikrofon. Erlaube es in den Browser-/App-Einstellungen – oder tippe den Text ein.': 'No microphone access. Allow it in the browser/app settings – or type the text.',
  'Mikrofon konnte nicht geöffnet werden.': 'Could not open the microphone.', 'Aufnahme zu kurz – nochmal versuchen.': 'Recording too short – try again.',
  'Wird verschriftet …': 'Transcribing …', 'Spracherkennung fehlgeschlagen.': 'Speech recognition failed.', 'Nichts verstanden – nochmal sprechen oder tippen.': 'Didn’t catch that – speak again or type.',
  'verschriftet auf {dev} in {s} s': 'transcribed on {dev} in {s} s', 'Offline – zum Verschriften wird eine Verbindung gebraucht.': 'Offline – transcription needs a connection.',
  'z. B. „zwei Liter Milch, 500 Gramm Hack und Spülmittel“ – wird auf deinem Server verschriftet': 'e.g. “two litres of milk, 500 grams of mince and washing-up liquid” – transcribed on your server',
  'Dieser Browser kann nicht aufnehmen – tippe die Artikel ein.': 'This browser cannot record – type the items.', 'Keine Spracherkennung eingerichtet – tippe die Artikel ein.': 'No speech recognition set up – type the items.',
  'Artikel werden erkannt …': 'Recognising items …', 'Keine Artikel erkannt – sag es nochmal oder korrigiere den Text.': 'No items recognised – say it again or correct the text.',
  'Offline – zum Erkennen wird eine Verbindung gebraucht.': 'Offline – recognition needs a connection.', '{n} Artikel erkannt': 'One item recognised||{n} items recognised',
  'prüfen, korrigieren, dann hinzufügen:': 'check, correct, then add:', 'steht schon drauf – Menge wird ergänzt': 'already on the list – quantity will be added',
  '{n} hinzufügen': 'Add one||Add {n}', 'Nichts ausgewählt.': 'Nothing selected.', 'Menge': 'Quantity', '{name} übernehmen': 'Take {name}',
  'Im geteilten Inhalt war kein Link.': 'The shared content had no link.', 'Fehler': 'Error'
};

const GROUP_EN = {
  'Obst & Gemüse': 'Fruit & veg', 'Brot & Backwaren': 'Bread & bakery', 'Kühlregal': 'Chilled', 'Fleisch & Fisch': 'Meat & fish', 'Tiefkühl': 'Frozen',
  'Nudeln, Reis & Konserven': 'Pasta, rice & tins', 'Backen & Gewürze': 'Baking & spices', 'Frühstück': 'Breakfast', 'Süßes & Snacks': 'Sweets & snacks',
  'Getränke': 'Drinks', 'Sonstiges': 'Other', 'Mitnehmen': 'To pick up', 'Haushalt & Putzen': 'Household & cleaning', 'Drogerie': 'Toiletries'
};

export function t(de, vars = {}) {
  let s = LANG === 'en' && EN[de] != null ? EN[de] : de;
  if (s.includes('||')) { const [one, many] = s.split('||'); s = Number(vars.n) === 1 ? one : many; }
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
export const tg = g => (LANG === 'en' && GROUP_EN[g]) || g;
export const fmtNum = (n, d = 1) => n.toFixed(d).replace('.', LANG === 'de' ? ',' : '.');

// Statisches HTML übersetzen: Textknoten und Attribute, deren Text genau einem Schlüssel entspricht
export function translateDom(root = document.body) {
  document.title = t(document.title);
  if (LANG === 'de') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const key = n.nodeValue.trim();
    if (key && EN[key] != null) n.nodeValue = n.nodeValue.replace(key, t(key));
  }
  for (const el of root.querySelectorAll('[placeholder],[aria-label],[title]')) {
    for (const a of ['placeholder', 'aria-label', 'title']) {
      const v = el.getAttribute(a);
      if (v && EN[v] != null) el.setAttribute(a, t(v));
    }
  }
}
