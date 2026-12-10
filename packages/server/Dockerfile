# syntax=docker/dockerfile:1
FROM node:26 AS build
COPY --from=ghcr.io/pnpm/pnpm:12.13.0 /usr/local/bin/pnpm /usr/local/bin/pnpm
WORKDIR /app
ARG DEFAULT_STATIC_DATA_API_BASE_URL
COPY . .
RUN PUPPETEER_SKIP_DOWNLOAD=true pnpm install --frozen-lockfile && \
    pnpm build:no-typing "server...,web-client..." && \
    pnpm --filter @gi-tcg/server deploy --legacy --prod \
    --config.allowUnusedPatches=true --config.autoInstallPeers=false /deploy

FROM gcr.io/distroless/nodejs26-debian13:nonroot AS deploy
WORKDIR /app
ENV NODE_ENV=production PATH="/nodejs/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
COPY --from=build --chown=65532:65532 /deploy/ ./
COPY --from=build --chown=65532:65532 /app/packages/web-client/dist/ ./public/
EXPOSE 3000
# Clear Distroless's node ENTRYPOINT so Railway preDeployCommand and compose work identically.
ENTRYPOINT []
CMD ["node", "--experimental-vm-modules", "--enable-source-maps", "src/main.ts"]
