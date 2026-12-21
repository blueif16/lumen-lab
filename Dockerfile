# syntax=docker/dockerfile:1
# Lumen Lab in one container: `next start` over the whole app folder (it reads lib/prompts, samples/, public/ and tests/
# fixtures at run time), with headless Chromium for uploads, course maps, slide stills and question pictures.
# Everything the app saves is under /data (LEARNEASE_DATA_DIR): mount a volume there. Keys are given at run time
# (--env-file, or the host's secrets), never built into the image.
#   docker build -t lumenlab:local .
#   docker run -p 8080:8080 -v /path/to/data:/data --env-file .env.local lumenlab:local

FROM node:24-bookworm-slim AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

# Dependencies at the versions in the lockfile, with pnpm at the version package.json pins.
FROM base AS deps
# pnpm runs node-gyp for better-sqlite3 (pnpm-workspace.yaml lets it build), as it does on our machines, so it needs a
# compiler here. Only this stage has one; the app loads the package's own prebuilt binary either way.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store pnpm install --frozen-lockfile --store-dir /pnpm-store
# The Playwright the app was installed with, so the browser below is the build it expects.
RUN node -p 'require("playwright/package.json").version' > /playwright-version

FROM deps AS build
COPY . .
# Turbopack's build cache (about 90 MB) is only for the next build; `next start` doesn't read it.
RUN pnpm build && rm -rf .next/cache/turbopack

FROM base AS run
ENV NODE_ENV=production PORT=8080 LEARNEASE_DATA_DIR=/data PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# Headless Chromium and the system libraries and fonts it needs; this layer only changes when Playwright's version does.
COPY --from=deps /playwright-version /tmp/playwright-version
RUN apt-get update && apt-get install -y --no-install-recommends tini \
 && npx -y "playwright@$(cat /tmp/playwright-version)" install --with-deps --only-shell chromium \
 && rm -rf /var/lib/apt/lists/* /root/.npm /tmp/playwright-version
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
# tini reaps the processes Chromium leaves behind.
ENTRYPOINT ["/usr/bin/tini", "--"]
# A first start on an empty volume takes the data the deploy brought along in seed/ (scripts/deploy-fly.sh), if any.
CMD ["sh", "-c", "if [ -d /app/seed ] && [ ! -f \"$LEARNEASE_DATA_DIR/learnease.db\" ]; then cp -a /app/seed/. \"$LEARNEASE_DATA_DIR\"/; fi; exec node node_modules/next/dist/bin/next start -p \"$PORT\" -H 0.0.0.0"]
