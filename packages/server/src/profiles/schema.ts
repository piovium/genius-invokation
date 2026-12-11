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

import type { AssetsManagerOption } from "@gi-tcg/assets-manager";
import {
  CURRENT_VERSION,
  type GameConfig,
  type GameData,
  type Version,
  type VersionBehavior,
  VERSIONS,
} from "@gi-tcg/core";
import { type, type Type } from "arktype";

export type ProfileGameConfig = Omit<
  GameConfig,
  "randomSeed" | "hostWho" | "hostRelatedExecution"
>;

const versionSchema = type
  .enumerated(...VERSIONS, "latest")
  .pipe((version) => (version === "latest" ? CURRENT_VERSION : version));
const nonnegativeInteger = type("number.integer & number.safe & number >= 0");
const positiveSafeInteger = type("number.integer & number.safe & number > 0");
const configFields = {
  initialHandsCount: nonnegativeInteger,
  maxHandsCount: nonnegativeInteger,
  maxPileCount: nonnegativeInteger,
  maxRoundsCount: nonnegativeInteger,
  maxSupportsCount: nonnegativeInteger,
  maxSummonsCount: nonnegativeInteger,
  adventureSpotCandidatesCount: nonnegativeInteger,
  initialDiceCount: nonnegativeInteger,
  maxDiceCount: nonnegativeInteger,
  randomElementIncludesOmni: type.boolean,
  unexpectedInsufficientDice: type.enumerated(
    "throw",
    "skipConsume",
    "skipAction",
  ),
} satisfies Record<keyof ProfileGameConfig, Type>;
const configSchema = type({
  "+": "reject",
  ...configFields,
}).partial();

const behaviorFields = {
  defaultRecreateBehavior: type.enumerated("overwrite", "takeMax"),
  foodOmitInjuredOnly: type.boolean,
  discardMaxCostHandsAbortPreview: type.boolean,
  diceCostApplyAttachments: type.boolean,
} satisfies Record<keyof VersionBehavior, Type>;
const behaviorSchema = type({
  "+": "reject",
  ...behaviorFields,
  base: versionSchema,
}).partial();

export const versionMapSchema = type({
  "+": "reject",
  "[/^[1-9]\\d*$/]": versionSchema,
}).narrow((map, ctx) => {
  for (const key of Object.keys(map)) {
    if (!Number.isSafeInteger(Number(key))) {
      return ctx.reject({ path: [key], expected: "a safe integer key" });
    }
  }
  return true;
});

export const modSchema = type({
  "+": "reject",
  "fileUri?": "string",
  content: "string",
});

type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

function isJsonValue(value: unknown): value is Json {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string"
  ) {
    return true;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  if (typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    return (
      (proto === Object.prototype || proto === null) &&
      Object.values(value).every(isJsonValue)
    );
  }
  return false;
}

// Use a runtime predicate instead of a recursive ArkType scope to avoid @ark/schema's
// cyclic $ref bug in JSON Schema export while blocking non-JSON values from JS/TS files.
const jsonSchema = type.unknown.narrow(isJsonValue);

// Static keyword IDs may be negative; arbitrary fields must remain JSON data.
export const overrideSchema = type({
  id: "number.integer & number.safe",
  "[string]": jsonSchema,
});
export const overridesSchema = overrideSchema
  .array()
  .or(overrideSchema)
  .pipe((value) => (Array.isArray(value) ? value : [value]));

export const inlinePluginSchema = type({
  "+": "reject",
  "$schema_version?": "1",
  "name?": "string",
  "version_maps?": type.string.or(versionMapSchema).array(),
  "mods?": type.string.or(modSchema).array(),
  "static_data_overrides?": type.string
    .or(overrideSchema)
    .or(overrideSchema.array())
    .array(),
});
export const pluginSchema = inlinePluginSchema.merge({
  "+": "reject",
  $schema_version: "1",
});
export const presetSchema = type({
  "+": "reject",
  $schema_version: "1",
  id: /^[\w.-]+\/[\w.-]+$/,
  "name?": "string",
  "version?": versionSchema,
  "deck?": {
    "+": "reject",
    "blacklist?": positiveSafeInteger.array(),
    "whitelist?": positiveSafeInteger.array(),
  },
  "version_behavior?": behaviorSchema,
  "config?": configSchema,
  "plugins?": type.string.or(inlinePluginSchema).array(),
});

export type ModSource = typeof modSchema.infer;
export type PluginConfig = typeof inlinePluginSchema.infer;
export type Preset = typeof presetSchema.infer;

export interface PluginContext {
  preset: Preset;
  baseVersion: Version;
  gameConfig: ProfileGameConfig;
}

export interface ProfileDeckConfig {
  blacklist?: number[];
  whitelist?: number[];
}

export interface Profile {
  id: string;
  name: string;
  baseVersion: Version;
  officialDeckCompatible: boolean;
  deck?: ProfileDeckConfig;
  gameConfig: ProfileGameConfig;
  versionBehavior: VersionBehavior;
  versionMap: Record<number, Version>;
  mods: ModSource[];
  assets: Pick<
    AssetsManagerOption,
    "version" | "customData" | "overrideData" | "officialDeckCompatible"
  >;
}

export interface ProfileSummary {
  id: string;
  name: string;
  baseVersion: Version;
  profileHash: string;
  officialDeckCompatible: boolean;
}

export interface CompiledProfile {
  profile: Profile;
  summary: ProfileSummary;
  data: GameData;
}
