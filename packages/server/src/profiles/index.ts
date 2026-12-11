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

import { createHash } from "node:crypto";
import { type Dirent, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import {
  createRequire,
  registerHooks,
  stripTypeScriptTypes,
} from "node:module";
import { extname, isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { OverrideData } from "@gi-tcg/assets-manager";
import { IS_BETA } from "@gi-tcg/config";
import {
  createOfficialVersionResolver,
  CURRENT_VERSION,
  type GameData,
  getVersionBehavior,
  mergeGameConfigWithDefault,
  type Version,
  VERSIONS,
} from "@gi-tcg/core";
import { CustomDataLoader } from "@gi-tcg/custom-data-loader";
import getData from "@gi-tcg/data";
import { analyzeResult } from "@gi-tcg/data-code-analyzer";
import type { Context, TypedResponse } from "hono";
import type { JSONParsed } from "hono/utils/types";
import JSON5 from "json5";
import { parse as parseYaml } from "yaml";
import {
  apiFactory,
  DomainError,
  etagMatches,
  rawJsonResponse,
} from "../http.ts";
import {
  type CompiledProfile,
  inlinePluginSchema,
  modSchema,
  type ModSource,
  overridesSchema,
  pluginSchema,
  type Preset,
  presetSchema,
  type Profile,
  type ProfileGameConfig,
  type ProfileSummary,
  versionMapSchema,
} from "./schema.ts";

export interface ProfileList {
  readonly defaultProfileId: string;
  readonly profiles: ProfileSummary[];
}

export interface ProfileDetail extends ProfileSummary {
  readonly assets: Profile["assets"];
}

export interface LoadedReference<T = unknown> {
  value: T;
  source: URL;
}

export interface ReferenceSchema<T> {
  assert(data: unknown): T;
}

export function resolveReference(reference: string, parent: URL): URL {
  if (isAbsolute(reference)) {
    return pathToFileURL(reference);
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(reference)) {
    const url = new URL(reference);
    if (url.protocol !== "file:") {
      throw new Error(`Unsupported configuration protocol: ${url.protocol}`);
    }
    return pathToFileURL(fileURLToPath(url));
  }
  if (/^\.{1,2}[\\/]/.test(reference)) {
    return new URL(reference.replaceAll("\\", "/"), parent);
  }
  return pathToFileURL(createRequire(parent).resolve(reference));
}

let nodeModulesTsHookRegistered = false;

// Node's built-in type stripping refuses files under node_modules/, which blocks workspace presets in `pnpm deploy`.
function ensureNodeModulesTsHook() {
  if (nodeModulesTsHookRegistered) {
    return;
  }
  nodeModulesTsHookRegistered = true;
  registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith("file:")) {
        const { pathname } = new URL(url);
        if (
          pathname.includes("/node_modules/") &&
          /\.[cm]?ts$/.test(pathname)
        ) {
          return {
            format: pathname.endsWith(".cts") ? "commonjs" : "module",
            source: stripTypeScriptTypes(
              readFileSync(fileURLToPath(url), "utf8"),
              { mode: "strip", sourceUrl: url },
            ),
            shortCircuit: true,
          };
        }
      }
      return nextLoad(url, context);
    },
  });
}

async function loadExternalReference(
  reference: string,
  parent: URL,
  context?: unknown,
): Promise<LoadedReference> {
  const source = resolveReference(reference, parent);
  const extension = extname(source.pathname).toLowerCase();
  if (/^\.[cm]?[jt]s$/.test(extension)) {
    ensureNodeModulesTsHook();
    const { default: exported } = (await import(source.href)) as {
      default?: unknown;
    };
    return {
      value: typeof exported === "function" ? await exported(context) : exported,
      source,
    };
  }
  const text = await readFile(source, "utf8");
  switch (extension) {
    case ".json":
    case ".jsonc":
    case ".json5":
      return { value: JSON5.parse(text), source };
    case ".yaml":
    case ".yml":
      return { value: parseYaml(text), source };
    case ".gts":
      return { value: { fileUri: source.href, content: text }, source };
    default:
      throw new Error(`Unsupported configuration format: ${source}`);
  }
}

export async function loadReference<T>(
  entry: unknown,
  parent: URL,
  schema: ReferenceSchema<T>,
  inlineSchema: ReferenceSchema<T> = schema,
  context?: unknown,
): Promise<LoadedReference<T>> {
  if (typeof entry === "string") {
    const { value, source } = await loadExternalReference(
      entry,
      parent,
      context,
    );
    return { value: schema.assert(value), source };
  }
  return { value: inlineSchema.assert(entry), source: parent };
}

const DEFAULT_GAME_CONFIG: ProfileGameConfig = (({
  randomSeed,
  hostWho,
  hostRelatedExecution,
  ...config
}) => config)(mergeGameConfigWithDefault());

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function finishProfile(profile: Profile, data: GameData): CompiledProfile {
  // Hash the same representation served to clients and stored in archives.
  const serialized = JSON.stringify(profile);
  const profileHash = createHash("sha256").update(serialized).digest("hex");
  const { id, name, baseVersion, officialDeckCompatible } = profile;
  return {
    profile: freeze(JSON.parse(serialized)),
    data,
    summary: freeze({
      id,
      name,
      baseVersion,
      officialDeckCompatible,
      profileHash,
    }),
  };
}

export function officialProfile(baseVersion: Version): CompiledProfile {
  return finishProfile(
    {
      id: `official/${baseVersion}`,
      name: `Official ${baseVersion}`,
      baseVersion,
      officialDeckCompatible: true,
      gameConfig: { ...DEFAULT_GAME_CONFIG },
      versionBehavior: getVersionBehavior(baseVersion),
      versionMap: {},
      mods: [],
      assets: {
        version: baseVersion,
        customData: [],
        overrideData: [],
        officialDeckCompatible: true,
      },
    },
    getData(baseVersion),
  );
}

async function compilePreset(
  preset: Preset,
  source: URL,
): Promise<CompiledProfile> {
  const baseVersion = preset.version ?? CURRENT_VERSION;
  const gameConfig = { ...DEFAULT_GAME_CONFIG, ...preset.config };
  const { base, ...behavior } = preset.version_behavior ?? {};
  const versionBehavior = {
    ...getVersionBehavior(base ?? baseVersion),
    ...behavior,
  };
  const versionMap: Record<number, Version> = {};
  const mods: ModSource[] = [];
  const explicitOverrides: OverrideData[] = [];

  for (const pluginEntry of preset.plugins ?? []) {
    const { value: plugin, source: pluginSource } = await loadReference(
      pluginEntry,
      source,
      pluginSchema,
      inlinePluginSchema,
      { preset, baseVersion, gameConfig },
    );
    for (const versionMapEntry of plugin.version_maps ?? []) {
      const { value } = await loadReference(
        versionMapEntry,
        pluginSource,
        versionMapSchema,
      );
      for (const [id, selected] of Object.entries(value)) {
        versionMap[Number(id)] = selected;
      }
    }
    for (const modEntry of plugin.mods ?? []) {
      const { value: mod } = await loadReference(
        modEntry,
        pluginSource,
        modSchema,
      );
      mods.push({
        content: mod.content,
        fileUri:
          mod.fileUri ?? `inmem+profile://${preset.id}/mod-${mods.length}.gts`,
      });
    }
    for (const overrideEntry of plugin.static_data_overrides ?? []) {
      const { value } = await loadReference(
        overrideEntry,
        pluginSource,
        overridesSchema,
      );
      explicitOverrides.push(...value);
    }
  }

  const resolver = createOfficialVersionResolver(
    baseVersion,
    versionMap,
    analyzeResult,
  );
  const loader = new CustomDataLoader();
  loader.setVersion(resolver);
  for (const mod of mods) {
    try {
      await loader.loadMod(mod.content);
    } catch (cause) {
      throw new Error(`Cannot load Mod ${mod.fileUri}`, { cause });
    }
  }
  const [data, { officialDeckCompatible, customData = [], overrideData = [] }] =
    loader.done();
  if (!officialDeckCompatible) {
    throw new Error(`Profile ${preset.id} is not officialDeckCompatible`);
  }
  const merged = new Map<number, OverrideData>();
  for (const item of [...overrideData, ...explicitOverrides]) {
    merged.set(item.id, { ...merged.get(item.id), ...item });
  }
  return finishProfile(
    {
      id: preset.id,
      name: preset.name ?? preset.id,
      baseVersion,
      officialDeckCompatible: true,
      deck: preset.deck,
      gameConfig,
      versionBehavior,
      versionMap,
      mods,
      assets: {
        version: { ...resolver.versionMap },
        customData,
        overrideData: [...merged.values()],
        officialDeckCompatible,
      },
    },
    data,
  );
}

const PRESET_EXTENSIONS = [
  "yml",
  "yaml",
  "json",
  "jsonc",
  "json5",
  "ts",
  "mts",
  "js",
  "mjs",
];

async function loadPreset(
  directory: string | URL,
): Promise<CompiledProfile | null> {
  const dirPath =
    directory instanceof URL ? fileURLToPath(directory) : directory;
  let dirEntries: Dirent[];
  try {
    dirEntries = await readdir(dirPath, { withFileTypes: true });
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw cause;
  }
  const files = new Set(
    dirEntries
      .filter((entry) => entry.isFile() || entry.isSymbolicLink())
      .map((entry) => entry.name),
  );
  const matched = PRESET_EXTENSIONS.map((ext) => `preset.${ext}`).find(
    (filename) => files.has(filename),
  );
  if (!matched) {
    return null;
  }
  const source = pathToFileURL(join(dirPath, matched));
  try {
    const { value } = await loadReference(source.href, source, presetSchema);
    return await compilePreset(value, source);
  } catch (cause) {
    throw new Error(`Cannot compile Preset ${source.href}`, { cause });
  }
}

async function loadPresets(
  directory: string | URL,
  { recursive = false } = {},
): Promise<CompiledProfile[]> {
  const entries = await readdir(directory, { withFileTypes: true, recursive });
  const loaded = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => loadPreset(join(entry.parentPath, entry.name))),
  );
  return loaded.filter(
    (profile): profile is CompiledProfile => profile !== null,
  );
}

interface CachedJsonPayload {
  readonly json: string;
  readonly etag: string;
}

export class ProfileRegistry {
  readonly defaultProfileId = `official/${CURRENT_VERSION}`;
  private readonly entries: ReadonlyMap<
    string,
    { readonly compiled: CompiledProfile; readonly detail: CachedJsonPayload }
  >;
  private readonly serializedList: CachedJsonPayload;

  private constructor(profiles: ReadonlyMap<string, CompiledProfile>) {
    const listJson = JSON.stringify({
      defaultProfileId: this.defaultProfileId,
      profiles: profiles
        .values()
        .map(({ summary }) => summary)
        .toArray(),
    });
    this.serializedList = {
      json: listJson,
      etag: `"${createHash("sha1").update(listJson).digest("hex")}"`,
    };
    this.entries = new Map(
      profiles.entries().map(([id, compiled]) => [
        id,
        {
          compiled,
          detail: {
            json: JSON.stringify({
              ...compiled.summary,
              assets: compiled.profile.assets,
            }),
            etag: `"${compiled.summary.profileHash}"`,
          },
        },
      ]),
    );
  }

  static async load(): Promise<ProfileRegistry> {
    const profiles = new Map<string, CompiledProfile>();
    for (const version of VERSIONS) {
      const compiled = officialProfile(version);
      profiles.set(compiled.profile.id, compiled);
    }
    if (!IS_BETA) {
      // Beta server does not maintain old_versions, so preset loading would mismatch.
      for (const compiled of await loadPresets(
        new URL("../../presets/", import.meta.url),
        { recursive: true },
      )) {
        profiles.set(compiled.profile.id, compiled);
      }
    }
    return new ProfileRegistry(profiles);
  }

  private requireEntry(id: string) {
    const entry = this.entries.get(id);
    if (!entry) {
      throw new DomainError("not_found", `Profile ${id} not found`);
    }
    return entry;
  }

  get(id = this.defaultProfileId): CompiledProfile {
    return this.requireEntry(id).compiled;
  }

  getSerializedList(): CachedJsonPayload {
    return this.serializedList;
  }

  getSerializedDetail(id = this.defaultProfileId): CachedJsonPayload {
    return this.requireEntry(id).detail;
  }
}

function respondCachedJson<T>(
  c: Context,
  payload: CachedJsonPayload,
): Response & TypedResponse<JSONParsed<T>, 200, "json"> {
  c.header("ETag", payload.etag);
  c.header("Cache-Control", "public, max-age=300");
  if (etagMatches(c.req.header("if-none-match"), payload.etag)) {
    return c.body(null, 304) as unknown as Response &
      TypedResponse<JSONParsed<T>, 200, "json">;
  }
  return rawJsonResponse<T>(c, payload.json);
}

export function createProfilesRoutes(profiles: ProfileRegistry) {
  return apiFactory
    .createApp()
    .get("/", (c) =>
      respondCachedJson<ProfileList>(c, profiles.getSerializedList()),
    )
    .get("/:id", (c) =>
      respondCachedJson<ProfileDetail>(
        c,
        profiles.getSerializedDetail(c.req.param("id")),
      ),
    );
}
