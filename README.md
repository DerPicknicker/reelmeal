<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.png">
    <img src="docs/brand/logo.png" alt="ReelMeal – From reel to meal" width="460">
  </picture>
</p>

<p align="center"><i>A shared shopping list that turns recipe videos, links and photos into groceries.</i></p>

**English** · [Deutsch](README.de.md)

A shared shopping list to tick off, with a meal plan and recipes. It is a self-hosted PWA with an English or German interface (follows the browser language, switchable under **More → Language**).
Navigation at the bottom: **List · Plan · Recipes · More**.

- **List:** three lists – groceries, household and **Other** for free notes (“pick up parcel”) that are never re-sorted –
  and sorting by supermarket layout. “Other” can hold your own sub-lists (e.g. gift ideas), each either shared with all
  devices or private to the device that created it.
  - The input line at the bottom turns `2 l Milch, Butter, 500 g Hack` into three items, each with quantity, list and aisle.
  - 🎤 voice input.
  - Tap an item to tick it off; ✎ edits or deletes it.
  - Ticked items move into a collapsed "Done" section after a second, where they can be reset or removed.
- **Plan:** one meal per day. Ingredients go onto the list scaled to the planned servings, and a weekly plan can be suggested.
- **Recipes:**
  - Import from a link, an Instagram Reel or YouTube Short, or a photo.
  - A searchable library of saved and Mealie recipes, each with a photo of the dish.
  - One recipe sheet for everything: rescale servings and deselect ingredients. Pantry staples and items already on the list start deselected.
  - The sheet also shows the steps and has "add to list", "plan" (pick a day) and delete.
- **More:** language, device name, push notifications, default servings, AI provider, supermarkets and aisle order, connection status.
- Everything syncs live between devices and works offline; changes are sent once the device is back online.
- The interface is translated. Keyword matching for aisles, the voice-input rules and AI output are tuned for German; English item names may land in “Other” until you correct them once.

<table>
  <tr>
    <td><img src="docs/screenshots/en/list.png" width="200" alt="Shopping list"></td>
    <td><img src="docs/screenshots/en/add.png" width="200" alt="Adding items with suggestions"></td>
    <td><img src="docs/screenshots/en/recipe.png" width="200" alt="Recipe sheet"></td>
    <td><img src="docs/screenshots/en/plan.png" width="200" alt="Meal plan"></td>
  </tr>
  <tr>
    <td align="center">List</td><td align="center">Typing with suggestions</td><td align="center">Recipe sheet</td><td align="center">Meal plan</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/en/recipes.png" width="200" alt="Recipes and import"></td>
    <td><img src="docs/screenshots/en/shopping.png" width="200" alt="Shopping mode"></td>
    <td><img src="docs/screenshots/en/list-dark.png" width="200" alt="List in dark mode"></td>
    <td><img src="docs/screenshots/en/more.png" width="200" alt="Settings"></td>
  </tr>
  <tr>
    <td align="center">Recipes &amp; import</td><td align="center">Shopping mode</td><td align="center">Dark mode</td><td align="center">Settings</td>
  </tr>
</table>

Screenshots use sample data.

## Quick start

You need Docker with the Compose plugin. ReelMeal runs on amd64 and arm64 (e.g. a Raspberry Pi 4/5) and needs no GPU.

```sh
mkdir reelmeal && cd reelmeal
curl -O https://raw.githubusercontent.com/meni555/reelmeal/main/docker-compose.yml
docker compose up -d
```

Open `http://<server>:8090`, then go to **More**:
- **AI provider:** choose Claude, OpenAI or DeepSeek and paste an API key, or use your own Ollama
  (`OLLAMA_URL=http://host.docker.internal:11434` in a `.env` file next to the compose file).
  Without AI, recipe pages with structured data and voice input still work.
- **Mealie:** address and API token, if you use [Mealie](https://mealie.io).
- **Language:** English or German.

Good to know:
- **No login.** Everyone who can reach ReelMeal can read and edit the list – that is how a household shares it.
  Keep it in your LAN or VPN, or put it behind a reverse proxy with authentication (e.g. an access list or Authelia).
  Private sub-lists are only sent to the device that created them (bound to a secret key stored on that device); they are
  not encrypted and are part of the server data and backups.
- **HTTPS** is needed for installing it as an app, for the microphone and for push notifications
  (browsers only allow these on HTTPS or `localhost`). A reverse proxy such as Caddy, Traefik or Nginx Proxy Manager does that.
- **Voice input and video transcripts** use the bundled Whisper container (CPU, model `small`, about 2 GB RAM).
  Don't need them? Remove the `whisper` service. **NVIDIA GPU?** Also download
  [`docker-compose.gpu.yml`](docker-compose.gpu.yml) and start with
  `docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d`.
- **Data** (list, recipes, keys, backups) lives in `./data`. **Update:** `docker compose pull && docker compose up -d`.
- All options are listed in [`.env.example`](.env.example).

### Recipe import

Recipes are read by the AI provider chosen under **More → AI provider**. With your own Ollama (`OLLAMA_URL`) the default model is
`qwen3.5:4b`; it has to understand images for screenshots – change it with `OLLAMA_MODEL` in `.env`.
Aisles are assigned from a keyword list (`WORDS` in `public/shared/groups.js`) and learn from your corrections.

- **Links:** pages with structured recipe data (Chefkoch, Lecker, …) work without any AI.
- **Screenshots and other pages:** need an AI provider. The first import after a pause takes longer because Ollama has to load the model.

### AI providers

In the app under **More → AI provider** you can choose:
- Automatic, local (Ollama), Claude, OpenAI, DeepSeek, or off.
- An API key and, optionally, your own model. The defaults are `claude-opus-5-5`, `gpt-5-mini` and `deepseek-flash`.

"Test" checks the settings before they are saved.

Keys are stored only in `data/ai.json` (mode 600) and are never sent back to the app, which shows just the last 4 characters.
Anyone who can reach the app can switch providers but cannot read a key.

**Defaults via `.env`:**
- Keys: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`.
- Models: `CLAUDE_MODEL`, `OPENAI_MODEL`, `DEEPSEEK_MODEL`.

**Behaviour:**
- "Automatic" uses Ollama if it is configured, otherwise the first provider that has a key.
- DeepSeek cannot read images (no screenshot import) and does not reliably follow the JSON schema.
- With a cloud provider, voice input is also split into items by the AI.

### Cloud transcription and analysis

From a checkout of this repository, put `OPENAI_API_KEY` in `.env` or enter it under **More → AI provider → OpenAI**.
Choose OpenAI for analysis to use the same key for the whole workflow. You can also choose Claude or DeepSeek for analysis
and keep the OpenAI key for transcription.

```sh
docker compose -f docker-compose.cloud.yml up -d --build
```

Open `http://localhost:8090`. The app downloads and prepares the audio, sends it to OpenAI for transcription, and sends
the transcript and video description to the selected cloud AI for analysis. ReelMeal returns the recipe and transcript
in the existing import preview. Microphone recordings also use OpenAI, with a shopping-list preview after analysis.
The Compose file starts one ReelMeal service and uses the existing `./data` directory. If you are switching from the
standard Compose setup in the same project, add `--remove-orphans` to stop and remove its Whisper containers.

`gpt-transcribe` is the default transcription model. Set `OPENAI_STT_MODEL` in `.env` to override it.
To enable cloud transcription on a regular installation, set `STT_PROVIDER=openai` and configure the OpenAI key.

### Recipes from Reels and Shorts

The link field also accepts **Instagram Reels, YouTube Shorts and videos, and TikTok**. Videos can be up to 15 minutes long (`VIDEO_MAX_SECONDS`).
On Android it is even simpler: the installed app appears as "ReelMeal" in the share sheet of Instagram and YouTube. Share a video there and the import starts right away.

1. [yt-dlp](https://github.com/yt-dlp/yt-dlp) downloads only the audio track plus the title and description.
   It lives at `/opt/yt-dlp` in the image and updates itself on start and once a day; `YTDLP_AUTO_UPDATE=off` disables that.
2. Whisper or OpenAI transcribes the audio with automatic language detection.
3. The AI turns the description and transcript into ingredients (with quantities where they are mentioned) and steps.
   Without AI, only ingredient lines from the description such as `200 g Mehl` are used.

**What to expect:**
- This takes 30 s to 2 min depending on video length and GPU.
- It runs as a background job, so reverse-proxy timeouts are not a problem, and the app shows the progress.
- When it is done the recipe sheet opens. "Save to my recipes" also keeps the steps.
- **Re-scan recipe** runs the import again from the recipe's source link and presents a new preview for review.

Instagram serves some Reels only to logged-in users. In that case, put a `cookies.txt` into `data/cookies.txt`:
- Netscape format, e.g. exported with the "Get cookies.txt LOCALLY" browser extension.
- Taken from a logged-in Instagram session, ideally a secondary account.

## Building the image yourself

The image on `ghcr.io/meni555/reelmeal` is built automatically from `main` (amd64 + arm64). To build your own:

```sh
docker build -t reelmeal .
echo REELMEAL_IMAGE=reelmeal >> .env && docker compose up -d
```

## Local development

```sh
npm install
node server.js   # http://localhost:8080
```


## Fullscreen cook mode

Open any recipe with directions and select **Cook fullscreen**. Use **Back**, **Next**, or the arrow keys to navigate, and tap **Done** to tick off a step. Scaled ingredients are available alongside the steps. Saved recipes and Mealie recipes resume at the first unfinished step on this device.

Video imports can illustrate up to four cooking steps with stills from the source clip. This uses ffmpeg and the configured vision-capable Claude, OpenAI, or Ollama model. The selected model receives up to eight candidate stills per video. The Docker image includes ffmpeg. For a local Node install, install ffmpeg separately or set `FFMPEG_PATH`. Set `VIDEO_STEP_IMAGES=off` to skip frame matching. Reimport a recipe to add frames to a video saved before this feature.

[Desktop screenshot](docs/screenshots/cook/desktop.png) · [Mobile screenshot](docs/screenshots/cook/mobile.png) · [Step with a video still](docs/screenshots/cook/video-still.png)

## Exporting a recipe as PDF

Open a recipe, adjust the servings, and choose **Export PDF**. The download fits the complete recipe on one portrait A4 page. Include the recipe photo and up to four screenshots if you like. Longer recipes use smaller type to stay on one page. Labels follow the app language.

[Sample recipe PDF with screenshots](output/pdf/recipe-export-example.pdf)

## Picnic cart sync

Open **More → Picnic** and connect a Picnic account for Germany, the Netherlands, or France. Choose how to receive the verification code if Picnic asks for one. **Resend code** requests a fresh code and invalidates the previous one. If storage is temporarily unavailable after verification, **Retry saving the connection** can finish the connection without consuming a second code. The password is used for sign-in and the session token is stored server-side with restricted file permissions. The connection is shared by devices that use this ReelMeal server.

Turn on **Sync automatically** to include ingredients from today’s and upcoming meals, as well as open shopping-list items added from recipes. A recipe added to both is counted once for the overlapping quantities.

ReelMeal searches Picnic for matching products and chooses the pack size that covers the requested amount with the least surplus. For example, 390 g fits a 400 g pack, and 520 g fits a 600 g pack if that is the next size available. Ingredients without a clear match appear under **Review ingredients**. Open an automatic match to choose a different product or pack manually. Manual matches take priority, and quantities added directly in Picnic stay alongside ReelMeal’s managed quantities.

Use **Sync now** to refresh product matches and restore planned quantities after changes made directly in Picnic.

Picnic requests are sequential, with at least 1.5 seconds between operations; cart changes add or remove one pack at a time. Failed syncs are retried no sooner than one minute later. After three consecutive failed syncs, automatic sync stays paused (including across server restarts and reconnects to the same account). A successful **Sync now** clears the pause and resumes automatic sync if enabled. Manual sync also works when automatic sync is switched off. HTTP 429 pauses enabled automatic sync immediately; ReelMeal respects the server's `Retry-After` header (at least one minute, or five minutes if absent). For errors, use **Copy error report** in Picnic settings and share it with support. The report and server logs contain operation, error type, HTTP status when available, and other diagnostic metadata, not passwords, tokens or response bodies.

For a local Node install, use Python 3.13 or later:

```sh
python3.13 -m venv .venv-picnic
.venv-picnic/bin/pip install -r picnic/requirements.txt
PICNIC_PYTHON="$PWD/.venv-picnic/bin/python" npm start
```

The branch’s Dockerfile includes Python and the pinned Picnic package. Build the image locally with `docker build -t reelmeal-picnic .` and use `REELMEAL_IMAGE=reelmeal-picnic docker compose up -d` to run it with Compose.
## Recipe calories and source confidence

Recipe details show calories when the import source supplies a figure. ReelMeal looks for calorie claims in video captions and transcripts, recipe pages, screenshot text, and Mealie recipe descriptions. Published recipe nutrition metadata is also supported. Open the calorie row to see the source excerpt and confidence rating.

The confidence rating describes how clearly the source supports the displayed figure and its serving basis. When a model reads the recipe, it rates the claim and quotes the evidence. Text claims are checked against the source before they can be shown as model assessments. An unspecified basis, conflicting figures, or screenshot transcription limits confidence. Calories are carried over when you save the recipe. A declared whole-recipe figure can also be scaled when the original serving count is known.
## Importing multiple recipe links

Under **Recipes**, paste up to 20 links to recipe pages, Reels, or Shorts, one per line, and select **Start import**. ReelMeal processes the batch in order. Review and save the recipes separately, and retry failed entries from the queue. The server continues queued work if you navigate away. The current browser tab remembers its entries on reload, and completed server jobs stay available for one hour.

## Installing as an app (PWA)

Served over HTTPS (e.g. `https://shop.example.com`), the list can be installed as an app:
- **Android/Chrome:** "Install app". Only an installed app shows up in the share sheet.
- **iOS/Safari:** "Share → Add to Home Screen".

The service worker (`public/sw.js`) always loads from the server first. Offline, it shows the last loaded list.

## Recipes & Mealie

The **Recipes** section shows two libraries:
- **My recipes:** imported recipes saved with "Save to my recipes". They are stored in `data/recipes.json` together with their steps, and ingredients you deselected count as pantry staples next time.
- **Mealie:** all recipes from your Mealie instance. Set the address and an API token in the app under
  **More → Mealie** (create the token in Mealie under *Profile → API Tokens*). Both are stored in `data/mealie.json`
  (mode 600), survive container rebuilds and are never sent back to the app. `MEALIE_URL` / `MEALIE_TOKEN` in `.env` are only defaults.

A recipe can be opened directly by link: `/?recipe=saved/<id>` or `/?recipe=mealie/<slug>` (`GET /api/recipes` lists the IDs),
for example from a kitchen display that shows recipes on a voice command. `&cook=1` opens fullscreen cook mode,
`&servings=4` sets the servings.

In the method you can tick off steps (the device remembers them for 12 hours), and each step lists the ingredients it mentions
with the amount for the chosen servings. Recipes without a serving count get a multiplier instead (×½ … ×10).

## Backups

The server keeps snapshots of the list in `data/backups/`: every hour (only if something changed), on every start
and right before ticked items are deleted. They are kept for 7 days (`BACKUP_KEEP_DAYS`). Recipes are backed up hourly too.
To restore, stop the container and copy the wanted `list-….json` over `data/list.json`.

Deleting ticked items and finishing a shopping trip ask for confirmation first, and can still be undone for a few seconds.

## Push notifications

Turn them on with the **Notifications** switch under **More → This device**. On iPhone this only works in the installed app.

Changes from other devices (added, ticked, unticked, removed) are batched:
- Each change restarts a 30-second timer (`PUSH_DELAY_SECONDS`), and only one message goes out when it expires.
- Whoever made the change gets no message.
- Changes that cancel out within the window (added, then deleted) are not reported.

VAPID keys and subscriptions are stored in `data/push.json`.

## Voice input

🎤 next to the input line: speak ("zwei Liter Milch, 500 Gramm Hack und Spülmittel"), then tap again to stop (max. 60 s).
With the standard setup, the recording goes to your server for transcription with
[whisper-asr-webservice](https://github.com/ahmetoner/whisper-asr-webservice) (faster-whisper).
With cloud transcription enabled, ReelMeal sends the recording to OpenAI.

- **GPU** (`reelmeal-whisper-gpu`, `large-v3-turbo`, int8, ~1.2 GB VRAM, ~1.5 s): used when the GPU is free.
  The model is unloaded from VRAM after 5 minutes without use.
- **CPU** (`reelmeal-whisper`, `small`, ~6 s): used when the GPU is busy (≥ `GPU_BUSY_UTIL`, default 40 %),
  has too little free VRAM (< `GPU_MIN_FREE_MB`, default 1500) or returns an error.
- **The GPU check:**
  - The app container runs `nvidia-smi`. It needs only the NVIDIA `utility` capability, no compute, which is why the image is based on `node:22-slim` rather than Alpine.
  - The log shows every decision (`docker logs reelmeal | grep Whisper`), and the app shows it below the transcript.
- **Models:** set with `WHISPER_GPU_MODEL` / `WHISPER_MODEL` in `.env`. The most frequent items from your history are passed to Whisper as a vocabulary hint.

The server then splits the text into items using rules, or the AI when a cloud provider is selected (`VOICE_AI=off` turns that off). It handles:
- quantities and number words;
- corrections such as "drei, nein vier Zwiebeln";
- groceries vs. household, and the aisle.

Nothing goes onto the list unasked: you first review, correct and deselect in the preview.
The microphone button is available when a transcription provider is configured.

## Meal plan

The **Plan** section has one main meal per day: a known recipe (saved or Mealie) or a free-text entry, with servings.
- "Add to list" collects the ingredients of all remaining days of the week:
  - scales them to the planned servings, based on the recipe's own servings from Mealie or the recipe page;
  - merges identical ingredients across recipes;
  - marks what is already on the list.
- "Suggest" fills empty days from your known recipes, with AI if available, otherwise at random.

## Supermarkets, shopping mode & more

- **Supermarkets** (Aldi, Lidl, Rewe, Edeka, your own): chosen above the list; aisles appear in walking order.
  - Change the order under **More**.
  - After two or more trips with a supermarket selected, the app offers a learned order.
- **Shopping mode** ("Go shopping" button at the top): larger rows and the screen stays on. Instead of the input line and navigation there is a bar "At Rewe · n left" with:
  - **Finish:** removes ticked items; can be undone.
  - Pause.
- **Offline:** changes are kept on the device and sent later. The dot next to the title turns orange while changes are waiting.
- **Editing:** ✎ on a row opens name, quantity, list, aisle and delete. Learned aisles apply to that item from then on.
- **Duplicates:** if an item is already open on the list, only its quantity is added (same units are summed).
- **Suggestions:** while typing, frequently bought or matching items appear as chips above the input line.
- **Also:** undo after adding, deleting, finishing, resetting and planning; device names in push messages; share as text (choose which lists, with preview).

### Feedback & license

Bug reports and ideas are welcome as [issues](https://github.com/meni555/reelmeal/issues).

ReelMeal is free software under the [GNU AGPL-3.0](LICENSE): use it, change it and host it – if you offer a modified
version as a service, share your changes. The bundled font Plus Jakarta Sans is under the SIL Open Font License.

### Structure

- `server.js` – HTTP server, sync (SSE), AI, Whisper, video import, Mealie, push.
- `public/shared/` – logic shared by server and client:
  - changes (`ops.js`), aisles (`groups.js`) and quantities (`qty.js`);
  - the input parser for typed and spoken text (`speech.js`).
- `public/js/` – app modules:
  - `core` (state, sync, navigation, toast), `list`, `recipes`, `plan`, `voice`, `settings`;
  - `public/app.js` starts them.
- `docs/REDESIGN.md` explains the background of the redesign (in German).
