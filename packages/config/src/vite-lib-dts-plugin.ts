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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

/// <reference types="node" />

import { isAbsolute } from "node:path";
import { build } from "rolldown";
import { dts as rolldownDts } from "rolldown-plugin-dts";
import type { Plugin } from "vite";

interface ViteLibDtsOptions {
  /** Packages that should be bundled into the library's d.ts output */
  bundledPackages?: string[];
}

/** Forward rolldown-plugin-dts into Vite's library mode */
export function libDts({
  bundledPackages = [],
}: ViteLibDtsOptions = {}): Plugin {
  return {
    name: "gi-tcg:vite-lib-dts",
    apply: "build",
    async writeBundle({ dir }) {
      const libMode = this.environment.config.build.lib;
      if (libMode && !process.env.NO_TYPING) {
        await build({
          input: libMode.entry,
          external: (id) =>
            !id.startsWith(".") &&
            !isAbsolute(id) &&
            !bundledPackages.includes(id),
          plugins: [rolldownDts({ generator: "tsgo", dtsOnly: true })],
          output: { dir },
        });
      }
    },
  };
}
export default libDts;
