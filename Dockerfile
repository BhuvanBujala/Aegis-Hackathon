FROM node:24-bookworm-slim AS frontend
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN VITE_API_URL=/api npm run build

FROM node:24-bookworm-slim AS sandbox-sdk
WORKDIR /build/railway
COPY engine/railway/package.json engine/railway/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 AEGIS_DATA_DIR=/data
WORKDIR /app
COPY --from=sandbox-sdk /usr/local/bin/node /usr/local/bin/node
COPY engine/requirements.txt ./requirements.txt
RUN python -m pip install --no-cache-dir -r requirements.txt \
    && useradd --system --uid 10001 --create-home aegis \
    && install -d -o aegis -g aegis /data
COPY engine/ ./engine/
COPY --from=sandbox-sdk /build/railway/node_modules ./engine/railway/node_modules
COPY --from=frontend /build/web/dist ./web/dist
# Railway mounts volumes at runtime. Set ownership on the mounted data directory.
ENTRYPOINT ["python", "-m", "engine.production"]
