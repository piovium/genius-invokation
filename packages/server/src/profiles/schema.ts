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

import { z } from "zod";
import { CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import type { ProfileGameConfig } from "./types.ts";
import type { VersionBehavior } from "@gi-tcg/core";

const versionSchema = z
  .union([z.enum(VERSIONS), z.literal("latest")])
  .transform((version) => (version === "latest" ? CURRENT_VERSION : version));
const nonnegativeInteger = z.int().nonnegative();
const configSchema = z
  .strictObject({
    initialHandsCount: nonnegativeInteger,
    maxHandsCount: nonnegativeInteger,
    maxPileCount: nonnegativeInteger,
    maxRoundsCount: nonnegativeInteger,
    maxSupportsCount: nonnegativeInteger,
    maxSummonsCount: nonnegativeInteger,
    adventureSpotCandidatesCount: nonnegativeInteger,
    initialDiceCount: nonnegativeInteger,
    maxDiceCount: nonnegativeInteger,
    randomElementIncludesOmni: z.boolean(),
    unexpectedInsufficientDice: z.enum(["throw", "skipConsume", "skipAction"]),
  } satisfies Record<keyof ProfileGameConfig, z.ZodTypeAny>)
  .partial();
const behaviorSchema = z
  .strictObject({
    defaultRecreateBehavior: z.enum(["overwrite", "takeMax"]),
    foodOmitInjuredOnly: z.boolean(),
    discardMaxCostHandsAbortPreview: z.boolean(),
    diceCostApplyAttachments: z.boolean(),
  } satisfies Record<keyof VersionBehavior, z.ZodTypeAny>)
  .extend({
    base: versionSchema,
  })
  .strict()
  .partial();

export const versionMapSchema = z.record(
  z
    .string()
    .regex(/^[1-9]\d*$/)
    .refine((id) => Number.isSafeInteger(Number(id))),
  versionSchema,
);
export const modSchema = z.strictObject({
  fileUri: z.string().optional(),
  content: z.string(),
});
// Static keyword IDs may be negative; arbitrary fields must remain JSON data.
const overrideSchema = z.object({ id: z.int() }).catchall(z.json());
export const overridesSchema = z.union([
  z.array(overrideSchema),
  overrideSchema.transform((override) => [override]),
]);
export const inlinePluginSchema = z.strictObject({
  $schema_version: z.literal(1).optional(),
  name: z.string().optional(),
  version_maps: z.array(z.union([z.string(), versionMapSchema])).optional(),
  mods: z.array(z.union([z.string(), modSchema])).optional(),
  static_data_overrides: z
    .array(z.union([z.string(), overrideSchema, z.array(overrideSchema)]))
    .optional(),
});
export const pluginSchema = inlinePluginSchema.extend({
  $schema_version: z.literal(1),
});
export const presetSchema = z.strictObject({
  $schema_version: z.literal(1),
  id: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  name: z.string().optional(),
  version: versionSchema.optional(),
  deck: z
    .strictObject({
      blacklist: z.array(z.int().positive()).optional(),
      whitelist: z.array(z.int().positive()).optional(),
    })
    .optional(),
  version_behavior: behaviorSchema.optional(),
  config: configSchema.optional(),
  plugins: z.array(z.union([z.string(), inlinePluginSchema])).optional(),
});
