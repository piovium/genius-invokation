FROM ghcr.io/pnpm/pnpm:latest AS build
RUN pnpm runtime set node 26 -g
WORKDIR /app
ARG SERVER_BASE_URL
ARG DEFAULT_STATIC_DATA_API_BASE_URL
COPY . .
RUN PUPPETEER_SKIP_DOWNLOAD=true pnpm install --frozen-lockfile && pnpm build:no-typing server...
# No need for the Puppeteer patch or optional dev peers
RUN pnpm --filter @gi-tcg/server deploy --legacy --prod \
    --config.allowUnusedPatches=true --config.autoInstallPeers=false /deploy

FROM node:26 AS deploy
WORKDIR /app
ARG SERVER_BASE_URL
ENV SERVER_BASE_URL=${SERVER_BASE_URL}
ENV NODE_ENV=production
COPY --from=build /deploy/ ./
COPY --from=build /app/packages/web-client/dist/ ./public/

CMD ["node", "--experimental-vm-modules", "--enable-source-maps", "src/main.ts"]
