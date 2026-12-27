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

import { type } from "arktype";
import type { Version, VersionBehavior } from "@gi-tcg/core";
import type { ProfileGameConfig } from "./types";

const safeInteger = type("number.integer & number.safe");
const nonnegativeInteger = safeInteger.atLeast(0);
const deckIds = safeInteger.moreThan(0).array();

// ArkType's object domain also includes arrays and functions.
function isRecord(value: object) {
  return (
    Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null
  );
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function isJson(value: unknown): value is Json {
  return (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string" ||
    Number.isFinite(value) ||
    (Array.isArray(value)
      ? value.every(isJson)
      : typeof value === "object" &&
        isRecord(value) &&
        Object.values(value).every(isJson))
  );
}

const configSchema = type({
  initialHandsCount: nonnegativeInteger,
  maxHandsCount: nonnegativeInteger,
  maxPileCount: nonnegativeInteger,
  maxRoundsCount: nonnegativeInteger,
  maxSupportsCount: nonnegativeInteger,
  maxSummonsCount: nonnegativeInteger,
  adventureSpotCandidatesCount: nonnegativeInteger,
  initialDiceCount: nonnegativeInteger,
  maxDiceCount: nonnegativeInteger,
  publicDice: type.boolean,
  randomElementIncludesOmni: type.boolean,
  unexpectedInsufficientDice: type.enumerated(
    "throw",
    "skipConsume",
    "skipAction",
  ),
} satisfies Record<keyof ProfileGameConfig, unknown>)
  .partial()
  .onUndeclaredKey("reject")
  .filter(isRecord);

export const modSchema = type({
  "+": "reject",
  "fileUri?": "string",
  content: "string",
});

// Static keyword IDs may be negative. Other fields must remain JSON data.
const overrideSchema = type({
  id: safeInteger,
  "[string]": type.unknown.narrow(isJson),
});
export const overridesSchema = overrideSchema.or(overrideSchema.array());

export function createProfileSchemas(
  versions: readonly Version[],
  currentVersion: Version,
) {
  const versionSchema = type
    .enumerated(...versions, "latest")
    .pipe((version) => (version === "latest" ? currentVersion : version));
  const behaviorSchema = type({
    defaultRecreateBehavior: type.enumerated("overwrite", "takeMax"),
    foodOmitInjuredOnly: type.boolean,
    discardMaxCostHandsAbortPreview: type.boolean,
    diceCostApplyAttachments: type.boolean,
    base: versionSchema,
  } satisfies Record<keyof VersionBehavior | "base", unknown>)
    .partial()
    .onUndeclaredKey("reject")
    .filter(isRecord);

  const versionMapSchema = type({
    "+": "reject",
    "[/^[1-9]\\d*$/]": versionSchema,
  }).filter(
    (map, ctx) =>
      (isRecord(map) &&
        Object.keys(map).every((id) => Number.isSafeInteger(Number(id)))) ||
      ctx.reject("a map of positive safe integer IDs to versions"),
  );
  const inlinePluginSchema = type({
    "+": "reject",
    "$schema_version?": "1",
    "name?": "string",
    "version_maps?": versionMapSchema.or("string").array(),
    "mods?": modSchema.or("string").array(),
    "static_data_overrides?": overridesSchema.or("string").array(),
  }).filter(isRecord);
  const pluginSchema = inlinePluginSchema.merge({
    "+": "reject",
    $schema_version: "1",
  });
  const presetSchema = type({
    "+": "reject",
    $schema_version: "1",
    id: /^[\w.-]+\/[\w.-]+$/,
    "name?": "string",
    "version?": versionSchema,
    "deck?": type({
      "+": "reject",
      "blacklist?": deckIds,
      "whitelist?": deckIds,
    }).filter(isRecord),
    "version_behavior?": behaviorSchema,
    "config?": configSchema,
    "plugins?": inlinePluginSchema.or("string").array(),
  });
  return { presetSchema, inlinePluginSchema, pluginSchema, versionMapSchema };
}
