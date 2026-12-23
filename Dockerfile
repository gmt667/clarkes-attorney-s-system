# The whole system in one image: the API (Node/Express) serving the built React pages.
# Used by docker-compose.yml, which adds the PostgreSQL database.

# 1. Build the React pages
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY client ./client
COPY shared ./shared
RUN npm run build

# 2. The running system: only what it needs
FROM node:22-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8000 DOCS_DIR=/app/data/documents
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY shared ./shared
COPY database ./database
COPY --from=build /app/client/dist ./client/dist
RUN mkdir -p /app/data/documents && chown -R node:node /app/data
USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:8000/api/public/firm >/dev/null || exit 1
# Adds missing tables, makes the first administrator if there is none, then starts.
CMD ["sh", "-c", "node server/scripts/migrate.js && node server/scripts/create-admin.js && exec node server/index.js"]
