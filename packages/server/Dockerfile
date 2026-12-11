FROM node:26 AS build
COPY --from=ghcr.io/pnpm/pnpm:12.13.0 /usr/local/bin/pnpm /usr/local/bin/pnpm
WORKDIR /app
ARG DEFAULT_STATIC_DATA_API_BASE_URL
COPY . .
RUN PUPPETEER_SKIP_DOWNLOAD=true pnpm install --frozen-lockfile && \
    pnpm build:no-typing "server...,web-client..." && \
    pnpm --filter @gi-tcg/server deploy --prod /deploy

FROM node:26-slim AS deploy
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /deploy/ ./
COPY --from=build --chown=node:node /app/packages/web-client/dist/ ./public/
USER node
EXPOSE 3000
CMD ["node", "--experimental-vm-modules", "--enable-source-maps", "src/main.ts"]
