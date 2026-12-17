# Railway image for the experiment app (single instance, SQLite on a mounted volume).
FROM node:22-slim

WORKDIR /srv

# better-sqlite3 compiles natively when no prebuild matches; Playwright browsers
# are never needed in the image.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY app/package.json app/
COPY content/package.json content/
COPY extension/package.json extension/
RUN npm ci --include=dev

COPY . .

# app/public/packs is gitignored, so the frozen stimuli are synced into the image.
RUN node content/tools/sync-to-app.mjs

# Baked into the client bundle, so it must be present at build time.
ARG NEXT_PUBLIC_PROLIFIC_COMPLETION_URL
ENV NEXT_PUBLIC_PROLIFIC_COMPLETION_URL=$NEXT_PUBLIC_PROLIFIC_COMPLETION_URL

RUN npm run build -w app && npm prune --omit=dev

# SQLite lives on the Railway volume mounted at /data (DB_PATH=/data/study.db).
ENV DB_PATH=/data/study.db
EXPOSE 3000
CMD ["npm", "start", "-w", "app"]
