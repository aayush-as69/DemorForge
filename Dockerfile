# syntax=docker/dockerfile:1
# DemoForge — production image (app + FFmpeg + Playwright Chromium for the website walkthrough agent).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
# Build needs a syntactically valid DATABASE_URL only; no connection is made at build time.
ENV NEXT_TELEMETRY_DISABLED=1 DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright STORAGE_DIR=/data/storage
COPY --from=build /app /app
# Chromium + its system libraries for the browser agent; tini reaps FFmpeg/Chromium children.
RUN apt-get update && apt-get install -y --no-install-recommends tini ca-certificates \
 && npx playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /data/storage && chown -R node:node /data /app
USER node
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
# Apply database migrations, then serve. Safe to run on every start and from several replicas.
CMD ["sh", "-c", "npx drizzle-kit migrate && exec npx next start -p ${PORT} -H ${HOSTNAME}"]
