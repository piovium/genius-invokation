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

import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  modSchema,
  overridesSchema,
  pluginSchema,
  presetSchema,
  versionMapSchema,
} from "../src/profiles/schema.ts";

const directory = resolve(import.meta.dirname, "../schemas");
await mkdir(directory, { recursive: true });
await Promise.all(
  Object.entries({
    preset: presetSchema,
    plugin: pluginSchema,
    "version-map": versionMapSchema,
    mod: modSchema,
    overrides: overridesSchema,
  }).map(([name, schema]) =>
    writeFile(
      resolve(directory, `${name}.json`),
      `${JSON.stringify(
        schema.in.toJsonSchema({
          target: "draft-07",
          fallback: (ctx) => ctx.base,
        }),
        null,
        2,
      )}\n`,
    ),
  ),
);
