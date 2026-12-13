# `@gi-tcg/server` 对战平台后端

## 本地开发与调试

1. 构建上游依赖：在仓库根目录执行 `pnpm build server...`。
2. 在 `packages/server/.env` 中设置 `JWT_SECRET=任意字符串`（可选配 `GH_CLIENT_ID`、`GH_CLIENT_SECRET` 启用 GitHub OAuth）。
3. 在 `packages/server` 目录执行 `pnpm dev`（或 `pnpm debug` 开启调试端口）。

未设置 `DATABASE_URL` 时，本地开发默认使用内置 PGlite 并持久化到 `packages/server/.pglite`；设置 `DATABASE_URL` 时连接指定 PostgreSQL。

## 数据库迁移

修改 `src/db/schema.ts` 后执行 `pnpm db:generate` 和 `pnpm db:migrate`。

## 部署

必填环境变量：`JWT_SECRET`、`DATABASE_URL`（可选：`PORT`、`GH_CLIENT_ID`/`GH_CLIENT_SECRET`、`REDIS_URL`/`HEALTHZ_HOST`、`S3_*`、`DEBUG_LOG_RECEIVE_URL`）。

- **Docker**：在仓库根目录执行 `docker build -f packages/server/Dockerfile .`，启动前运行 `node scripts/migrate.ts`。
- **Docker Compose**：在 `packages/server` 创建 `.env`（至少设置 `JWT_SECRET`）并执行 `docker compose up`。
- **Railway**：一键部署（非免费平台；如需降低成本可开启服务的 [Serverless](https://docs.railway.com/reference/app-sleeping) 选项）。

  [![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/genius-invokation?referralCode=JF0EXE&utm_medium=integration&utm_source=template&utm_campaign=generic)
