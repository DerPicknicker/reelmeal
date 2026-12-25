# ReelMeal – gemeinsame Einkaufsliste mit Essensplan und Rezept-Import
# slim (glibc) statt alpine: dort läuft das von der NVIDIA-Runtime eingebundene nvidia-smi (GPU-Check für Whisper)
FROM node:22-trixie-slim
LABEL org.opencontainers.image.source="https://github.com/meni555/reelmeal" \
      org.opencontainers.image.description="Self-hosted shared shopping list with meal planning and recipe import from links, Reels, Shorts and photos"
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
# yt-dlp (Einzeldatei, bringt Python mit) für den Rezept-Import aus Reels/Shorts – passend zur Architektur
# (amd64 oder arm64, z. B. Raspberry Pi); gehört dem node-User, damit es sich zur Laufzeit selbst aktualisieren kann
ARG TARGETARCH
RUN mkdir -p /opt/yt-dlp && node -e " \
  const f = 'yt-dlp_linux' + (process.env.TARGETARCH === 'arm64' ? '_aarch64' : ''); \
  fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + f) \
    .then(r => { if (!r.ok) throw new Error('yt-dlp: HTTP ' + r.status); return r.arrayBuffer(); }) \
    .then(b => require('fs').writeFileSync('/opt/yt-dlp/yt-dlp', Buffer.from(b), { mode: 0o755 }));" \
  && chown -R node:node /opt/yt-dlp
ENV YTDLP_PATH=/opt/yt-dlp/yt-dlp
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY picnic ./picnic
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git python3-venv \
  && python3 -m venv /opt/picnic \
  && /opt/picnic/bin/pip install --no-cache-dir -r picnic/requirements.txt \
  && rm -rf /var/lib/apt/lists/*
ENV PICNIC_PYTHON=/opt/picnic/bin/python
COPY server.js storage.js backup.js recipe-calories.js recipe-pdf.js seed.json ./
COPY public ./public
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:8080/api/state').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server.js"]
