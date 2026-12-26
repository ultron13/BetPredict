# BetPredict: one image for the API, the built site and the fetch/settle scripts the API runs.
#   docker build -t betpredict .
#   docker compose up -d          (with Redis; see docker-compose.yml and docs/DEPLOYMENT.md)

# Build the site with the dev dependencies (Vite), then throw them away.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY src ./src
COPY shared ./shared
COPY public ./public
# vite.config.js imports the build step that preloads each page's code (iteration 11).
COPY scripts/lib/route-preload.mjs scripts/lib/service-worker.mjs scripts/lib/service-worker-plugin.mjs ./scripts/lib/
RUN npm run build

# Runtime: production dependencies only, not root.
FROM node:22-alpine
# JSON logs even when the container is given a terminal (-it), where the logger would print
# pretty lines by default (shared/logger.mjs logFormat, iteration 74).
ENV NODE_ENV=production PORT=3001 LOG_FORMAT=json
WORKDIR /app
COPY package.json package-lock.json ./
# Then drop the package managers: the app only needs node, and the npm bundled with the base
# image carried most of the image scan's HIGH/CRITICAL findings (B-26). apk upgrade takes the
# base image's OS fixes that have been published since it was built.
RUN npm ci --omit=dev --no-audit --no-fund \
  && npm cache clean --force \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
     /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg /root/.npm \
  && apk upgrade --no-cache
COPY --from=build /app/dist ./dist
COPY server ./server
COPY scripts ./scripts
COPY shared ./shared
COPY config ./config
COPY public ./public
# settle.mjs and fetch-predictions.mjs write the static snapshots under public/data.
RUN chown -R node:node /app/public
USER node
EXPOSE 3001
# Liveness only: /api/live answers without Redis. Orchestrators should use /api/health for readiness.
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3001/api/live || exit 1
CMD ["node", "server/index.mjs"]
