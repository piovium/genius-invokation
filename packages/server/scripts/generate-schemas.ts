import console from "node:console";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  modSchema,
  overridesSchema,
  pluginSchema,
  presetSchema,
  versionMapSchema,
} from "../src/profiles/schema.ts";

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
