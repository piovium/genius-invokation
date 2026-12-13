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

import type {
  GameConfig,
  GameData,
  Version,
  VersionBehavior,
} from "@gi-tcg/core";
import type { AssetsManagerOption } from "@gi-tcg/assets-manager";
import type { z } from "zod";
import type { modSchema, presetSchema } from "./schema.ts";

export type ProfileGameConfig = Omit<GameConfig, "randomSeed" | "hostWho">;
export type ModSource = z.output<typeof modSchema>;
export type Preset = z.output<typeof presetSchema>;
export interface PluginContext {
  preset: Preset;
  baseVersion: Version;
  gameConfig: ProfileGameConfig;
}

export type ProfileAssets = Pick<
  AssetsManagerOption,
  "version" | "customData" | "overrideData" | "officialDeckCompatible"
>;

export interface Profile {
  id: string;
  name: string;
  baseVersion: Version;
  officialDeckCompatible: boolean;
  deck?: {
    blacklist?: number[];
    whitelist?: number[];
  };
  gameConfig: ProfileGameConfig;
  versionBehavior: VersionBehavior;
  versionMap: Record<number, Version>;
  mods: ModSource[];
  assets: ProfileAssets;
}
export interface ProfileSummary {
  id: string;
  name: string;
  baseVersion: Version;
  profileHash: string;
  officialDeckCompatible: boolean;
}
export interface ProfileDetail extends ProfileSummary {
  assets: ProfileAssets;
}
export interface ProfileMeta {
  readonly profile: Profile;
  readonly summary: ProfileSummary;
  readonly detail: ProfileDetail;
}
export interface CompiledProfile extends ProfileMeta {
  data: GameData;
}
