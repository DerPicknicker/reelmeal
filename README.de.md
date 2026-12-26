<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.png">
    <img src="docs/brand/logo.png" alt="ReelMeal – From reel to meal" width="460">
  </picture>
</p>

<p align="center"><i>Eine gemeinsame Einkaufsliste, die aus Rezeptvideos, Links und Fotos Einkäufe macht.</i></p>

[English](README.md) · **Deutsch**

Gemeinsame Einkaufsliste zum Abhaken – mit Essensplan und Rezepten. Navigation unten: **Liste · Plan · Rezepte · Mehr**.

- **Liste:** drei Listen – Lebensmittel, Haushalt und **Sonstiges** für freie Notizen („Paket abholen“), die nie umsortiert werden;
  in „Sonstiges“ eigene Unterlisten (z. B. Geschenkideen), jeweils mit allen Geräten geteilt oder privat für das Gerät, das sie anlegt –, Markt-Sortierung, Eingabezeile unten („2 l Milch, Butter, 500 g Hack“ →
  drei Artikel mit Menge, Liste und Abteilung), 🎤 Spracheingabe. Antippen = abhaken, ✎ = bearbeiten/löschen.
  Abgehaktes wandert nach einer Sekunde in „Erledigt“ (dort Zurücksetzen/Löschen).
- **Plan:** Woche mit einem Essen pro Tag, Zutaten auf die Portionen umgerechnet auf die Liste, Wochenvorschlag.
- **Rezepte:** Import per Link, Reel/Short oder Foto; Bibliothek (gemerkt + Mealie) mit Suche und Foto des Gerichts. Ein Rezept-Blatt für
  alles: Portionen umrechnen, Zutaten abwählen (Vorräte und was schon drauf steht sind abgewählt), Zubereitung,
  „Auf die Liste“, „Planen“ (Tag wählen), Löschen.
- **Teilen:** Rezept als Text mit Einkaufsliste und Zubereitung kopieren, über den Teilen-Dialog an einen Kontakt schicken
  oder als PDF speichern – die Mengen gelten für die gerade gewählten Portionen.
- **Mehr:** Sprache (Deutsch/Englisch, sonst nach Browsersprache), Gerätename, Benachrichtigungen, Standard-Portionen, KI-Anbindung, Märkte & Laufweg, Verbindung.
- Alles wird zwischen den Geräten live synchronisiert und funktioniert offline (Änderungen werden nachgesendet).

<table>
  <tr>
    <td><img src="docs/screenshots/de/list.png" width="200" alt="Einkaufsliste"></td>
    <td><img src="docs/screenshots/de/add.png" width="200" alt="Hinzufügen mit Vorschlägen"></td>
    <td><img src="docs/screenshots/de/recipe.png" width="200" alt="Rezept-Blatt"></td>
    <td><img src="docs/screenshots/de/plan.png" width="200" alt="Essensplan"></td>
  </tr>
  <tr>
    <td align="center">Liste</td><td align="center">Tippen mit Vorschlägen</td><td align="center">Rezept-Blatt</td><td align="center">Essensplan</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/de/recipes.png" width="200" alt="Rezepte"></td>
    <td><img src="docs/screenshots/de/shopping.png" width="200" alt="Einkaufsmodus"></td>
    <td><img src="docs/screenshots/de/list-dark.png" width="200" alt="Liste dunkel"></td>
    <td><img src="docs/screenshots/de/more.png" width="200" alt="Einstellungen"></td>
  </tr>
  <tr>
    <td align="center">Rezepte &amp; Import</td><td align="center">Einkaufsmodus</td><td align="center">Dunkel</td><td align="center">Einstellungen</td>
  </tr>
</table>

Screenshots mit Beispieldaten.

## Schnellstart

Nötig ist Docker mit dem Compose-Plugin. ReelMeal läuft auf amd64 und arm64 (z. B. Raspberry Pi 4/5) und braucht keine Grafikkarte.

```sh
mkdir reelmeal && cd reelmeal
curl -O https://raw.githubusercontent.com/meni555/reelmeal/main/docker-compose.yml
docker compose up -d
```

`http://<server>:8090` öffnen, dann unter **Mehr**:
- **KI-Anbindung:** Claude, OpenAI oder DeepSeek wählen und API-Key einfügen, oder ein eigenes Ollama nutzen
  (`OLLAMA_URL=http://host.docker.internal:11434` in einer `.env` neben der Compose-Datei).
  Ohne KI funktionieren Rezeptseiten mit Rezept-Daten und die Spracheingabe trotzdem.
- **Mealie:** Adresse und API-Token, falls du [Mealie](https://mealie.io) nutzt.
- **Sprache:** Deutsch oder Englisch.

Gut zu wissen:
- **Keine Anmeldung.** Wer ReelMeal erreicht, kann die Liste lesen und ändern – so teilt ein Haushalt sie.
  Im Heimnetz oder VPN betreiben oder hinter einen Reverse Proxy mit Anmeldung stellen (z. B. Zugriffsliste oder Authelia).
  Private Unterlisten bekommt nur das Gerät, das sie angelegt hat (gebunden an einen geheimen Schlüssel auf dem Gerät);
  sie sind nicht verschlüsselt und liegen wie alles andere in den Server-Daten und Sicherungen.
- **HTTPS** braucht es für die Installation als App, das Mikrofon und Push-Nachrichten (Browser erlauben das nur
  über HTTPS oder `localhost`). Das erledigt ein Reverse Proxy wie Caddy, Traefik oder Nginx Proxy Manager.
- **Spracheingabe und Video-Mitschriften** nutzen den mitgelieferten Whisper-Container (CPU, Modell `small`, ca. 2 GB RAM).
  Nicht gebraucht? Den Dienst `whisper` entfernen. **NVIDIA-GPU?** Zusätzlich
  [`docker-compose.gpu.yml`](docker-compose.gpu.yml) laden und mit
  `docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d` starten.
- **Daten** (Liste, Rezepte, Keys, Sicherungen) liegen in `./data`. **Update:** `docker compose pull && docker compose up -d`.
- Alle Einstellungen stehen in [`.env.example`](.env.example).

### Rezept-Import

Rezepte liest der KI-Anbieter, der unter **Mehr → KI-Anbindung** gewählt ist. Mit eigenem Ollama (`OLLAMA_URL`) ist das Modell
`qwen3.5:4b` voreingestellt; für Screenshots muss es Bilder verstehen – ändern über `OLLAMA_MODEL` in `.env`.
Die Abteilungen werden per Stichwortliste zugeordnet (`WORDS` in `public/shared/groups.js`) und lernen aus Korrekturen.

- **Link:** Seiten mit Rezept-Daten (Chefkoch, Lecker, …) funktionieren auch ganz ohne KI.
- **Screenshot und sonstige Seiten:** brauchen die KI. Der erste Import nach einer Pause dauert länger, weil Ollama das Modell erst lädt.

### KI-Anbieter

In der App unter **Mehr → KI-Anbindung**: Automatisch, Lokal (Ollama), Claude, OpenAI, DeepSeek oder Aus – mit API-Key
und optional eigenem Modell (Standard: `claude-opus-5-5`, `gpt-5-mini`, `deepseek-flash`). „Testen“ prüft die Eingabe,
bevor sie gespeichert wird. Die Keys liegen nur in `data/ai.json` (Rechte 600) und werden der App nie zurückgegeben –
dort erscheinen nur die letzten 4 Zeichen. Wer die App erreicht, kann den Anbieter wechseln, aber keinen Key auslesen.

Vorgaben per `.env` sind weiterhin möglich: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY` sowie
`CLAUDE_MODEL`, `OPENAI_MODEL`, `DEEPSEEK_MODEL`. „Automatisch“ nimmt Ollama, falls eingerichtet, sonst den ersten
Anbieter mit Key. DeepSeek liest keine Bilder (kein Screenshot-Import) und hält sich nicht garantiert ans JSON-Schema.
Mit einem Cloud-Anbieter zerlegt auch die Spracheingabe den Text per KI.

### Cloud-Spracherkennung und Rezeptanalyse

Trage im ausgecheckten Repository `OPENAI_API_KEY` in `.env` ein oder hinterlege den Key unter **Mehr → KI-Anbindung → OpenAI**.
Wähle OpenAI für die Analyse, um denselben Key für den gesamten Ablauf zu nutzen. Du kannst auch Claude
oder DeepSeek wählen und den OpenAI-Key für die Spracherkennung hinterlegen.

```sh
docker compose -f docker-compose.cloud.yml up -d --build
```

Öffne `http://localhost:8090`. ReelMeal lädt die Tonspur, bereitet sie auf und sendet sie zur Verschriftung an OpenAI.
Der gewählte Cloud-Anbieter analysiert die Mitschrift und die Videobeschreibung. Rezept und Mitschrift erscheinen in
der Importvorschau. Auch Mikrofonaufnahmen werden mit OpenAI verschriftet, danach erscheint die Artikelliste zur Prüfung.
Die Compose-Datei startet einen ReelMeal-Dienst und nutzt das vorhandene Verzeichnis `./data`. Beim Wechsel vom
Standard-Setup im selben Compose-Projekt entfernt `--remove-orphans` beim Start die bisherigen Whisper-Container.

Das voreingestellte Modell zur Spracherkennung ist `gpt-transcribe`. Mit `OPENAI_STT_MODEL` lässt es sich in `.env` ändern.
Für eine bestehende Installation lässt sich die Cloud-Spracherkennung mit `STT_PROVIDER=openai` und dem OpenAI-Key aktivieren.

### Rezept aus Reel / Short

In das Link-Feld passt auch ein Link zu einem **Instagram-Reel, YouTube-Short/-Video oder TikTok** (max. 15 min,
`VIDEO_MAX_SECONDS`). Auf Android geht es noch einfacher: in der installierten App erscheint „ReelMeal“ im
Teilen-Menü von Instagram/YouTube – teilen, und der Import startet sofort.

1. [yt-dlp](https://github.com/yt-dlp/yt-dlp) (im Image unter `/opt/yt-dlp`, aktualisiert sich beim Start und täglich
   selbst; `YTDLP_AUTO_UPDATE=off` schaltet das ab) lädt nur die Tonspur plus Titel und Beschreibung.
2. Whisper oder OpenAI verschriftet den Ton und erkennt die Sprache automatisch.
3. Die KI macht aus Beschreibung + Mitschrift Zutaten (mit Mengen, falls genannt) und Zubereitungsschritte.
   Ohne KI werden nur Zutatenzeilen aus der Beschreibung („200 g Mehl“) übernommen.

Das dauert je nach Länge und GPU 30 s bis 2 min; die App zeigt den Fortschritt (läuft als Hintergrund-Job, kein
Proxy-Timeout). Danach öffnet sich das Rezept-Blatt: abwählen, „Auf die Liste“ oder „Planen“; „In meinen Rezepten speichern“ merkt auch die Zubereitung.
**Rezept neu scannen** startet den Import über den Quelllink erneut und zeigt das Ergebnis zur Prüfung an.

Instagram liefert manche Reels nur angemeldet aus. Dann eine `cookies.txt` (Netscape-Format, z. B. per
Browser-Erweiterung „Get cookies.txt LOCALLY“ aus einer eingeloggten Instagram-Sitzung) nach `data/cookies.txt` legen –
am besten von einem Zweit-Account.

## Image selbst bauen

Das Image unter `ghcr.io/meni555/reelmeal` wird automatisch aus `main` gebaut (amd64 + arm64). Eigenes bauen:

```sh
docker build -t reelmeal .
echo REELMEAL_IMAGE=reelmeal >> .env && docker compose up -d
```

## Lokal entwickeln

```sh
npm install
node server.js   # http://localhost:8080
```

## Mehrere Rezepte importieren

Unter **Rezepte** bis zu 20 Links zu Rezeptseiten, Reels oder Shorts einfügen, einen pro Zeile, und **Import starten** wählen. ReelMeal arbeitet die Warteschlange nacheinander ab. Fertige Rezepte einzeln prüfen und speichern. Fehlgeschlagene Einträge lassen sich erneut versuchen. Beim Neuladen bleiben die Einträge im selben Browser-Tab erhalten.

## Als App installieren (PWA)

Über HTTPS (z. B. `https://shop.example.com`) lässt sich die Liste als App installieren:
Android/Chrome „Zum Startbildschirm hinzufügen“ bzw. „App installieren“, iOS/Safari „Teilen → Zum Home-Bildschirm“.
Der Service Worker (`public/sw.js`) lädt immer zuerst vom Server und zeigt offline die zuletzt geladene Liste.

## Rezepte & Mealie

Der Bereich **Rezepte** zeigt:
- **Meine Rezepte** – importierte Rezepte mit „In meinen Rezepten speichern“ (gespeichert in `data/recipes.json`, inkl. Zubereitung; abgewählte Zutaten gelten beim nächsten Mal als Vorrat).
- **Mealie** – alle Rezepte aus deiner Mealie-Instanz. Adresse und API-Token in der App unter **Mehr → Mealie** eintragen
  (Token in Mealie unter *Profil → API-Tokens* erzeugen). Beides liegt in `data/mealie.json` (Rechte 600), übersteht jeden
  Neubau des Containers und wird der App nie zurückgegeben. `MEALIE_URL`/`MEALIE_TOKEN` in der `.env` sind nur die Vorgabe.

Ein Rezept lässt sich direkt per Link öffnen: `/?recipe=saved/<id>` bzw. `/?recipe=mealie/<slug>` (die IDs liefert `GET /api/recipes`),
z. B. für ein Küchen-Display, das Rezepte per Sprachbefehl zeigt. `&cook=1` öffnet die Kochansicht (Zubereitung oben und aufgeklappt),
`&servings=4` stellt die Portionen ein.

In der Zubereitung lassen sich Schritte abhaken (das Gerät merkt sie sich 12 Stunden), und unter jedem Schritt stehen die darin
genannten Zutaten mit der Menge für die gewählten Portionen. Hat ein Rezept keine Portionsangabe, gibt es stattdessen einen Faktor (×½ … ×10).

## Sicherungen

Der Server legt Sicherungen der Liste in `data/backups/` ab: stündlich (nur wenn sich etwas geändert hat), bei jedem Start
und direkt vor dem Löschen abgehakter Einträge. Sie bleiben 7 Tage (`BACKUP_KEEP_DAYS`). Rezepte werden stündlich mitgesichert.
Wiederherstellen: Container stoppen, gewünschte `list-….json` über `data/list.json` kopieren.

„Erledigte löschen“ und „Einkauf abschließen“ fragen vorher nach und lassen sich danach noch einige Sekunden rückgängig machen.

## Push-Benachrichtigungen

Mit dem Schalter **Benachrichtigungen** unter **Mehr → Dieses Gerät** (auf dem iPhone nur in der installierten App).
Änderungen anderer Geräte (hinzugefügt, abgehakt, wieder offen, entfernt) werden gesammelt: Jede Änderung startet
einen 30-Sekunden-Timer neu (`PUSH_DELAY_SECONDS`), erst wenn er abläuft, geht eine einzige Nachricht raus.
Wer selbst geändert hat, bekommt keine Nachricht; was sich innerhalb des Fensters aufhebt (hinzugefügt und wieder gelöscht), wird nicht gemeldet.
Die VAPID-Schlüssel und Anmeldungen liegen in `data/push.json`.

## Spracheingabe

🎤 neben dem Eingabefeld: sprechen („zwei Liter Milch, 500 Gramm Hack und Spülmittel“), nochmal tippen zum Beenden (max. 60 s).
Im Standard-Setup geht die Aufnahme an den eigenen Server und wird dort mit
[whisper-asr-webservice](https://github.com/ahmetoner/whisper-asr-webservice) (faster-whisper) verschriftet.
Bei aktivierter Cloud-Spracherkennung sendet ReelMeal die Aufnahme zur Verschriftung an OpenAI.

- **GPU** (`reelmeal-whisper-gpu`, `large-v3-turbo`, int8, ~1,2 GB VRAM, ~1,5 s): wird genommen, wenn die GPU frei ist.
  Das Modell wird nach 5 min ohne Nutzung aus dem VRAM entladen.
- **CPU** (`reelmeal-whisper`, `small`, ~6 s): wenn die GPU ausgelastet ist (≥ `GPU_BUSY_UTIL`, Standard 40 %), zu wenig
  VRAM frei hat (< `GPU_MIN_FREE_MB`, Standard 1500) oder einen Fehler liefert.
- Den Check macht der App-Container mit `nvidia-smi` (nur NVIDIA-Fähigkeit `utility`, keine Rechenleistung) – deshalb
  basiert das Image auf `node:22-slim` statt Alpine. Das Log zeigt jede Entscheidung (`docker logs reelmeal | grep Whisper`),
  die App zeigt sie unter der Mitschrift.
- Modelle über `WHISPER_GPU_MODEL` / `WHISPER_MODEL` in `.env`. Die häufigsten Artikel aus dem Verlauf werden als
  Vokabel-Hinweis mitgegeben.

Danach zerlegt der Server den Text in Artikel (Mengen, Zahlwörter, Korrekturen wie „drei, nein vier Zwiebeln“,
Lebensmittel/Haushalt, Abteilung) – mit Regeln, oder per KI, wenn ein Cloud-Anbieter gewählt ist (`VOICE_AI=off`
schaltet das ab). Nichts landet ungefragt auf der Liste: erst nach Prüfen, Korrigieren und Abwählen in der Vorschau.
Die Mikrofontaste ist verfügbar, sobald ein Anbieter für die Spracherkennung eingerichtet ist.

## Essensplan

Bereich **Plan**: pro Tag eine Hauptmahlzeit – bekanntes Rezept (gemerkt/Mealie) oder freier Eintrag, mit Portionen.
„Auf die Liste“ sammelt die Zutaten aller noch offenen Tage der Woche, rechnet sie auf die Portionen um
(Rezept-Portionen aus Mealie bzw. der Rezeptseite), addiert gleiche Zutaten über Rezepte hinweg und markiert,
was schon auf der Liste steht. „Vorschlagen“ füllt freie Tage aus den bekannten Rezepten (mit KI, sonst zufällig).

## Märkte, Einkaufsmodus & Co.

- **Märkte** (Aldi, Lidl, Rewe, Edeka, eigene): Auswahl über der Liste, Abteilungen in Laufweg-Reihenfolge.
  Reihenfolge unter **Mehr** änderbar; nach ≥ 2 Einkäufen mit gewähltem Markt wird eine gelernte Reihenfolge angeboten.
- **Einkaufen** (Knopf oben): größere Zeilen, Bildschirm bleibt an, statt Eingabe und Navigation eine Leiste
  „Im Markt · n offen“ mit **Abschließen** (entfernt Erledigtes, rückgängig machbar) und Pause.
- **Offline**: Änderungen werden auf dem Gerät gespeichert und nachgesendet (Punkt neben dem Titel orange = wartet).
- **Bearbeiten**: ✎ in der Zeile → Name, Menge, Liste, Abteilung, Löschen. Gelernte Abteilungen gelten künftig für den Artikel.
- **Doppelte**: Steht ein Artikel offen auf der Liste, wird nur die Menge ergänzt (gleiche Einheiten werden addiert).
- **Vorschläge**: beim Tippen erscheinen häufig gekaufte bzw. passende Artikel als Chips über dem Eingabefeld.
- **Rückgängig** nach Hinzufügen/Löschen/Abschließen/Zurücksetzen/Planen, **Gerätenamen** in Push-Nachrichten, **Teilen** als Text (Listen auswählen, mit Vorschau).

### Feedback & Lizenz

Fehler und Ideen gern als [Issue](https://github.com/meni555/reelmeal/issues).

ReelMeal ist freie Software unter der [GNU AGPL-3.0](LICENSE): nutzen, ändern und selbst betreiben – wer eine geänderte
Version als Dienst anbietet, legt seine Änderungen offen. Die mitgelieferte Schrift Plus Jakarta Sans steht unter der SIL Open Font License.

### Aufbau

- `server.js` – HTTP-Server, Sync (SSE), KI, Whisper, Video-Import, Mealie, Push.
- `public/shared/` – gemeinsame Logik für Server und Gerät: Änderungen (`ops.js`), Abteilungen (`groups.js`),
  Mengen (`qty.js`), Eingabe-Parser für Getipptes und Gesprochenes (`speech.js`).
- `public/js/` – App-Module: `core` (Zustand, Sync, Navigation, Toast), `list`, `recipes`, `plan`, `voice`, `settings`;
  `public/app.js` startet sie. Hintergrund zum Redesign: `docs/REDESIGN.md`.
