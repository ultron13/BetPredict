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
RUN npm run build

# Runtime: production dependencies only, not root.
FROM node:22-alpine
ENV NODE_ENV=production PORT=3001
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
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
