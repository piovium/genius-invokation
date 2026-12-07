# syntax=docker/dockerfile:1
FROM node:26 AS build
COPY --from=ghcr.io/pnpm/pnpm:latest /usr/local/bin/pnpm /usr/local/bin/pnpm
ENV PNPM_STORE_DIR=/pnpm/store
WORKDIR /app
ARG DEFAULT_STATIC_DATA_API_BASE_URL
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    PUPPETEER_SKIP_DOWNLOAD=true pnpm install --frozen-lockfile && \
    pnpm build:no-typing server... && \
    pnpm --filter @gi-tcg/server deploy --legacy --prod \
    --config.allowUnusedPatches=true --config.autoInstallPeers=false /deploy

FROM node:26-slim AS deploy
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /deploy/ ./
COPY --from=build --chown=node:node /app/packages/web-client/dist/ ./public/
USER node
EXPOSE 3000
CMD ["node", "--experimental-vm-modules", "src/main.ts"]
