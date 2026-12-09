# AES: one image holding the API and the built web app. The shared nginx on the server
# proxies to it, so this stack runs no web server of its own.
# Build context is the repository root.

FROM node:20-alpine AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
# Empty means "same origin": the browser calls /api on the page's own host.
ENV VITE_API_URL=""
RUN npm run build

FROM node:20-alpine AS api
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production \
    UPLOAD_DIR=/data/uploads \
    STATIC_DIR=/app/web

RUN mkdir -p /data/uploads && chown node:node /data/uploads

COPY backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=api /app/dist ./dist
COPY backend/migrations ./migrations
COPY --from=web /web/dist ./web

USER node
EXPOSE 4000
# Migrations are tracked in schema_migrations, so running them on every start is safe.
CMD ["sh", "-c", "node dist/lib/migrate.js && exec node dist/index.js"]
