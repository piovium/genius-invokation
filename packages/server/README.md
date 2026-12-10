# `@gi-tcg/server`

Backend server for the Genius Invokation TCG online platform.

## Development

1. Build workspace dependencies from the repository root:

   ```sh
   pnpm build server...
   ```

2. Optionally copy `packages/server/.env.example` to `packages/server/.env` (in development, `JWT_SECRET` falls back to an insecure dev secret and `DATABASE_URL` falls back to PGlite in `packages/server/.pglite` with automatic migrations).

3. Start the development server in `packages/server`:

   ```sh
   pnpm dev
   ```

   Use `pnpm debug` to attach the Node.js inspector at `127.0.0.1:9229`.

When `DATABASE_URL` is unset in development, data is stored locally in `packages/server/.pglite` via PGlite and migrations run automatically on startup; when set, the configured PostgreSQL database is used.

## Database Migrations

After modifying `src/db/schema.ts`, generate and apply migrations:

```sh
pnpm db:generate
pnpm db:migrate
```

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `JWT_SECRET` | Yes | Signing secret for user and guest JWTs. |
| `PORT` | No | HTTP listen port (default `3000`). |
| `DATABASE_URL` | Production | PostgreSQL connection string. Falls back to PGlite in development. |
| `DATABASE_CONNECTION_LIMIT` | No | Maximum PostgreSQL pool connections. |
| `PGLITE_DATA_DIR` | No | Local PGlite data directory (default `packages/server/.pglite`). |
| `REDIS_URL` | No | Redis connection string for multi-instance rolling deploy coordination. |
| `GH_CLIENT_ID` / `GH_CLIENT_SECRET` | No | GitHub OAuth credentials. |
| `S3_ENDPOINT` / `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | No | S3-compatible object storage for archiving finished game logs (all required if `S3_ENDPOINT` is set). |
| `S3_REGION` / `S3_PREFIX` | No | Optional S3 region and key prefix. |
| `HEALTHZ_HOST` | No | Host header matched on `GET /api/healthz` to enforce deploy readiness checks. |
| `DEBUG_LOG_RECEIVE_URL` | No | Webhook URL for forwarding runtime game error logs. |

## Deployment

### Docker Compose

Create `packages/server/.env` with `JWT_SECRET` (and any optional variables), then run from `packages/server`:

```sh
docker compose up -d --build
```

This starts PostgreSQL 17 and Redis 7, runs database migrations, and exposes the server on `${PORT:-3000}`.

### Docker

Build the image from the monorepo root:

```sh
docker build -f packages/server/Dockerfile -t genius-invokation-server .
```

Run database migrations, then start the server with `JWT_SECRET`, `DATABASE_URL`, and optionally `REDIS_URL`:

```sh
docker run --rm -e DATABASE_URL=... genius-invokation-server node scripts/migrate.ts
docker run -d -p 3000:3000 -e JWT_SECRET=... -e DATABASE_URL=... -e REDIS_URL=... genius-invokation-server
```
