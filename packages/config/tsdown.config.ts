// Copyright (C) 2025 Guyutongxue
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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import { defineConfig } from "tsdown";

const env = {
  WEB_CLIENT_BASE_PATH: "",
  SERVER_HOST: "",
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => /^[0-9A-Z_]+$/.test(key)),
  ),
};

export default defineConfig([
  {
    platform: "neutral",
    entry: ["./src/index.ts"],
    sourcemap: true,
    dts: !process.env.NO_TYPING,
    minify: true,
    env,
    target: false,
  },
  {
    platform: "node",
    fixedExtension: false,
    entry: ["./src/vite-lib-dts-plugin.ts"],
    dts: !process.env.NO_TYPING,
    target: false,
  },
]);
