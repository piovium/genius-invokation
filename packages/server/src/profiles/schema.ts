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

import {
  CURRENT_VERSION,
  VERSIONS,
  type Version,
  type VersionBehavior,
} from "@gi-tcg/core";
import { scope, type } from "arktype";
import type { ProfileGameConfig } from "./types.ts";

const profiles = scope(
  {
    version: type
      .enumerated(...VERSIONS, "latest")
      .pipe((v) => (v === "latest" ? CURRENT_VERSION : v)),
    nonnegativeInt: "number.integer >= 0 & number.safe",
    positiveInt: "number.integer > 0 & number.safe",
    Json: "string | number | boolean | null | Json[] | Record<string, Json>",
    config: {
      "+": "reject",
      "initialHandsCount?": "nonnegativeInt",
      "maxHandsCount?": "nonnegativeInt",
      "maxPileCount?": "nonnegativeInt",
      "maxRoundsCount?": "nonnegativeInt",
      "maxSupportsCount?": "nonnegativeInt",
      "maxSummonsCount?": "nonnegativeInt",
      "adventureSpotCandidatesCount?": "nonnegativeInt",
      "initialDiceCount?": "nonnegativeInt",
      "maxDiceCount?": "nonnegativeInt",
      "randomElementIncludesOmni?": "boolean",
      "unexpectedInsufficientDice?": "'throw' | 'skipConsume' | 'skipAction'",
    },
    behavior: {
      "+": "reject",
      "base?": "version",
      "defaultRecreateBehavior?": "'overwrite' | 'takeMax'",
      "foodOmitInjuredOnly?": "boolean",
      "discardMaxCostHandsAbortPreview?": "boolean",
      "diceCostApplyAttachments?": "boolean",
    },
    versionMap: [
      {
        "+": "reject",
        "[/^[1-9]\\d*$/]": "version",
      },
      ":",
      (v, ctx) =>
        (!Array.isArray(v) &&
          Object.keys(v).every((id) => Number.isSafeInteger(Number(id)))) ||
        ctx.mustBe("a version map with safe integer IDs"),
    ],
    mod: {
      "+": "reject",
      "fileUri?": "string",
      content: "string",
    },
    // Static keyword IDs may be negative; arbitrary fields must remain JSON data.
    override: [
      {
        id: "number.integer & number.safe",
        "[string]": "Json",
      },
      ":",
      (v, ctx) => !Array.isArray(v) || ctx.mustBe("an object"),
    ],
    overrides: [
      "override | override[]",
      "=>",
      (v) => (Array.isArray(v) ? v : [v]),
    ],
    inlinePlugin: {
      "+": "reject",
      "$schema_version?": "1",
      "name?": "string",
      "version_maps?": "(string | versionMap)[]",
      "mods?": "(string | mod)[]",
      "static_data_overrides?": "(string | override | override[])[]",
    },
    plugin: {
      "...": "inlinePlugin",
      "+": "reject",
      $schema_version: "1",
    },
    preset: {
      "+": "reject",
      $schema_version: "1",
      id: "/^[\\w.-]+\\/[\\w.-]+$/",
      "name?": "string",
      "version?": "version",
      "deck?": {
        "+": "reject",
        "blacklist?": "positiveInt[]",
        "whitelist?": "positiveInt[]",
      },
      "version_behavior?": "behavior",
      "config?": "config",
      "plugins?": "(string | inlinePlugin)[]",
    },
  },
  { exactOptionalPropertyTypes: false },
).export();

// Ensure config and behavior stay in lockstep with @gi-tcg/core types.
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _checkCoreSchemas: [
  Exact<Required<typeof profiles.config.infer>, ProfileGameConfig>,
  Exact<
    Required<typeof profiles.behavior.infer>,
    VersionBehavior & { base: Version }
  >,
] = [true, true];
void _checkCoreSchemas;

export const versionMapSchema = profiles.versionMap;
export const modSchema = profiles.mod;
export const overridesSchema = profiles.overrides;
export const inlinePluginSchema = profiles.inlinePlugin;
export const pluginSchema = profiles.plugin;
export const presetSchema = profiles.preset;
