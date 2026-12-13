# `@gi-tcg/server` 对战平台后端

## 本地开发与调试

1. 构建上游依赖：在仓库根目录执行 `pnpm build server...`。
2. 在 `packages/server/.env` 中设置 `JWT_SECRET=任意字符串`（可选配 `GH_CLIENT_ID`、`GH_CLIENT_SECRET` 启用 GitHub OAuth）。
3. 在 `packages/server` 目录执行 `pnpm dev`（或 `pnpm debug` 开启调试端口）。

未设置 `DATABASE_URL` 时，本地开发自动使用内置 PGlite 并持久化到 `packages/server/.pglite`；设置 `DATABASE_URL` 时连接指定 PostgreSQL。

## 环境变量

| 变量 | 说明 | 必填 |
| --- | --- | --- |
| `JWT_SECRET` | JWT 签名密钥 | 是 |
| `DATABASE_URL` | PostgreSQL 连接串 | 生产必填 |
| `DATABASE_CONNECTION_LIMIT` | PG 连接池上限 | 否 |
| `PGLITE_DATA_DIR` | 本地开发 PGlite 数据目录（默认 `.pglite`） | 否 |
| `PORT` | 监听端口（默认 `3000`） | 否 |
| `GH_CLIENT_ID` / `GH_CLIENT_SECRET` | GitHub OAuth 凭据 | 否 |
| `GH_CODE_EXCHANGE_URL` / `GH_GET_USER_API_URL` | 自定义 GitHub OAuth 端点 | 否 |
| `REDIS_URL` / `HEALTHZ_HOST` | 部署排空协调与 `/api/healthz` 探测 | 否 |
| `S3_ENDPOINT` / `S3_REGION` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_BUCKET` / `S3_PREFIX` | 对局日志 S3 归档 | 否 |
| `DEBUG_LOG_RECEIVE_URL` | 对局异常日志上报 webhook | 否 |

## 数据库迁移

修改 `src/db/schema.ts` 后执行：

```sh
pnpm db:generate
pnpm db:migrate
```

## 部署

- **Docker**：在仓库根目录执行 `docker build -f packages/server/Dockerfile .`。运行时配置 `JWT_SECRET` 与 `DATABASE_URL`，先执行 `node scripts/migrate.ts` 再启动服务。
- **Docker Compose**：在 `packages/server` 目录创建 `.env`（至少设置 `JWT_SECRET`），执行 `docker compose up`。
- **Railway**：通过 Railway 一键部署（非免费平台；如需降低成本可开启服务的 [Serverless](https://docs.railway.com/reference/app-sleeping) 选项）。

  [![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/genius-invokation?referralCode=JF0EXE&utm_medium=integration&utm_source=template&utm_campaign=generic)
