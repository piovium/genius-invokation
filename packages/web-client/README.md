# `@gi-tcg/web-client`

`pnpm dev` 启动前端并关联到雨酱牌后端（`SERVER_BASE_URL`）。登录功能不生效。

若需调整登录相关功能，先到 `server` 包遵循 README 启动开发服务，然后再在本包下执行：

```sh
# *nix
SERVER_BASE_URL=http://localhost:3000 pnpm dev
# PowerShell
$env:SERVER_BASE_URL="http://localhost:3000"
pnpm dev
```
