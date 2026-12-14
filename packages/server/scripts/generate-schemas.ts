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
          fallback: { predicate: (ctx) => ctx.base },
        }),
        null,
        2,
      )}\n`,
    ),
  ),
);
