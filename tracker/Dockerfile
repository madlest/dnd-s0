# Tracker DnD S0. Image mendukung amd64 (laptop) dan arm64 (VM Oracle).
FROM node:26.13.1-trixie-slim AS build
WORKDIR /app
# Alat kompilasi, hanya dipakai kalau better-sqlite3 tidak punya versi siap pakai.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:26.13.1-trixie-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8792 \
    DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public
# Folder data milik user "node" (bukan root).
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8792
CMD ["node", "src/server.js"]
