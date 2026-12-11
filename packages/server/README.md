# `@gi-tcg/server` 对战平台后端

## 本地开发与调试

1. 构建工作区依赖（在 Monorepo 根目录执行）：

   ```sh
   pnpm build server...
   ```

2. 可选：参考 `packages/server/.env.example` 创建 `packages/server/.env`（开发环境下未设置 `JWT_SECRET` 时将使用不安全的开发回退密钥，未设置 `DATABASE_URL` 时自动初始化并迁移本地 PGlite）。

   可选：设置 `GH_CLIENT_ID` 和 `GH_CLIENT_SECRET` 启用 GitHub OAuth。

3. 在 `packages/server` 目录执行 `pnpm dev`（或 `pnpm debug` 开启 `127.0.0.1:9229` 调试端口）。

未设置 `DATABASE_URL` 时，本地数据默认保存于 `packages/server/.pglite`（PGlite）并在启动时自动执行迁移；设置 `DATABASE_URL` 时使用指定的 PostgreSQL 数据库。

## ORM 迁移

修改 `src/infra/db/schema.ts` 后，在 `packages/server` 执行：

```sh
pnpm db:generate
pnpm db:migrate
```

## 环境变量

| 变量名 | 必填 | 说明 |
| --- | --- | --- |
| `JWT_SECRET` | 生产环境必填 | 用户与访客 JWT 签名密钥；开发环境下未设置时回退到不安全的开发密钥。 |
| `PORT` | 否 | HTTP 监听端口（默认 `3000`）。 |
| `DATABASE_URL` | 生产环境必填 | PostgreSQL 连接串；开发环境下未设置时自动回退到本地 PGlite。 |
| `DATABASE_CONNECTION_LIMIT` | 否 | PostgreSQL 连接池最大连接数。 |
| `PGLITE_DATA_DIR` | 否 | 本地 PGlite 数据目录（默认 `packages/server/.pglite`）。 |
| `REDIS_URL` | 否 | Redis 连接串，用于多实例滚动部署协同与防新房分配门控。 |
| `HEALTHZ_HOST` | 否 | 命中该 `Host` 头时在 `GET /api/healthz` 校验活跃对局是否清空。 |
| `GH_CLIENT_ID` / `GH_CLIENT_SECRET` | 否 | GitHub OAuth 应用凭证。 |
| `GH_CODE_EXCHANGE_URL` / `GH_GET_USER_API_URL` | 否 | 自定义 GitHub OAuth token 交换与用户信息接口地址（可用于代理或测试）。 |
| `S3_ENDPOINT` / `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | 否 | S3 兼容对象存储，用于归档对局回放日志（配置 `S3_ENDPOINT` 时后三项均为必填）。 |
| `S3_REGION` / `S3_PREFIX` | 否 | 可选 S3 Region 与对象键前缀。 |
| `DEBUG_LOG_RECEIVE_URL` | 否 | 对局异常日志上报 Webhook 地址。 |
| `RAILWAY_*` | 否 | Railway 平台自动注入变量，用于在无 `.git` 的容器环境中补充 `/api/version` 修订信息。 |

## 部署

- **Docker Compose**：在 `packages/server` 目录创建 `.env`（至少包含 `JWT_SECRET`，可选填入 `GH_CLIENT_ID`、`GH_CLIENT_SECRET`、`DEBUG_LOG_RECEIVE_URL` 等），随后在该目录执行：

  ```sh
  docker compose up -d --build
  ```

  会依次启动 PostgreSQL 17、运行数据库迁移，并在 `${PORT:-3000}` 暴露对战平台服务。如需启用 Redis 滚动部署协同，可在 `.env` 中额外配置 `REDIS_URL`。

- **Docker**：在 Monorepo 根目录执行 `docker build -f packages/server/Dockerfile -t genius-invokation-server .` 构建镜像，先执行数据库迁移再启动服务：

  ```sh
  docker run --rm -e DATABASE_URL=... genius-invokation-server node scripts/migrate.ts
  docker run -d -p 3000:3000 -e JWT_SECRET=... -e DATABASE_URL=... genius-invokation-server
  ```

- **Railway 一键部署**：Railway 非免费部署平台；如果想要在 Railway 上降低部署对战平台的成本，可以开启 `genius-invokation` 服务的 Serverless 选项，详情可参见 [Railway Serverless](https://docs.railway.com/reference/app-sleeping)。

  [![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/genius-invokation?referralCode=JF0EXE&utm_medium=integration&utm_source=template&utm_campaign=generic)
