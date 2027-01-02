// Copyright (C) 2026 Piovium Labs
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { $ } from "execa";
import path from "node:path";
import { config } from "dotenv";

config({ path: path.resolve(import.meta.dirname, "../.env") });

if (process.env.NODE_ENV === "production") {
  throw new Error("Dev server should not be started in production mode");
}

process.env.NODE_USE_ENV_PROXY = "1";
// Cloudflare's always-pass test keys for the development server.
process.env.CF_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
process.env.CF_TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
process.env.PGLITE_DATA_DIR ??= path.resolve(import.meta.dirname, "../.pglite");

await $({ stdio: "inherit" })`pnpm db:migrate`;

const inspect = process.argv.includes("--inspect")
  ? ["--inspect=127.0.0.1:9229"]
  : [];
const child = await $({
  stdio: "inherit",
  reject: false,
})`node --experimental-vm-modules --enable-source-maps ${inspect} --watch ${path.resolve(import.meta.dirname, "main.ts")}`;
process.exitCode = child.exitCode ?? 1;
