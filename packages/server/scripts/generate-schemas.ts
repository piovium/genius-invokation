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

import console from "node:console";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  modSchema,
  overridesSchema,
  pluginSchema,
  presetSchema,
  versionMapSchema,
} from "../src/domains/profiles/schema.ts";

export const SCHEMA_DIR = resolve(import.meta.dirname, "../schemas");

export function renderSchemas(): Record<string, string> {
  return Object.fromEntries(
    Object.entries({
      preset: presetSchema,
      plugin: pluginSchema,
      "version-map": versionMapSchema,
      mod: modSchema,
      overrides: overridesSchema,
    }).map(([name, schema]) => [
      `${name}.json`,
      `${JSON.stringify(
        schema.in.toJsonSchema({
          target: "draft-07",
          fallback: (ctx) => ctx.base,
        }),
        null,
        2,
      )}\n`,
    ]),
  );
}

if (import.meta.main) {
  const checkOnly = process.argv.includes("--check");
  const rendered = renderSchemas();

  if (checkOnly) {
    const stale: string[] = [];
    for (const [filename, expected] of Object.entries(rendered)) {
      const current = await readFile(
        resolve(SCHEMA_DIR, filename),
        "utf8",
      ).catch(() => null);
      if (current !== expected) {
        stale.push(filename);
      }
    }
    if (stale.length > 0) {
      console.error(
        `Stale JSON schemas (${stale.join(", ")}); run \`pnpm generate:schemas\`.`,
      );
      process.exit(1);
    }
  } else {
    await mkdir(SCHEMA_DIR, { recursive: true });
    await Promise.all(
      Object.entries(rendered).map(([filename, content]) =>
        writeFile(resolve(SCHEMA_DIR, filename), content),
      ),
    );
  }
}
