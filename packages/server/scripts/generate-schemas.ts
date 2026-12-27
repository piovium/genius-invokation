import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createProfileSchemas,
  modSchema,
  overridesSchema,
} from "../src/profiles/schema.ts";
import { VERSIONS, CURRENT_VERSION } from "@gi-tcg/core";

const { presetSchema, pluginSchema, versionMapSchema } = createProfileSchemas(
  VERSIONS,
  CURRENT_VERSION,
);

const directory = resolve(import.meta.dirname, "../schemas");
await mkdir(directory, { recursive: true });
await Promise.all(
  Object.entries({
    preset: presetSchema,
    plugin: pluginSchema,
    "version-map": versionMapSchema,
    mod: modSchema,
    overrides: overridesSchema,
  }).map(([name, schema]) => {
    const json = schema.in.toJsonSchema({
      target: "draft-07",
      // Keep structural constraints for checks that only apply to JS values.
      fallback: { predicate: ({ base }) => base },
    });
    return writeFile(
      resolve(directory, `${name}.json`),
      `${JSON.stringify(json, null, 2)}\n`,
    );
  }),
);
