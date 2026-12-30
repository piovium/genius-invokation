// Copyright (C) 2025 Guyutongxue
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

export {
  AssetsManager,
  DEFAULT_ASSETS_MANAGER,
  type GetDataOptions,
  type GetCategoryOptions,
  type GetImageOptions,
  type AnyData,
  type Progress,
  type PrepareForSyncOptions,
  type AssetsVersion,
  type AssetsVersionMap,
  type AssetsManagerOption,
  type OverrideData,
} from "./manager.ts";
export * from "./constants.ts";
export { getNameSync } from "./names.ts";
export type {
  CustomAttachment,
  CustomCharacter,
  CustomData,
  CustomEntity,
  CustomPlayCost,
  CustomSkill,
} from "./custom_data.ts";
export {
  getDeckData,
  isDeckValidByCount,
  type DeckData,
  type DeckDataActionCardInfo,
  type DeckDataCharacterInfo,
} from "./deck_data.ts";
export {
  ALL_CATEGORIES,
  type Category,
  type PlayCost,
  type CharacterRawData,
  type SkillRawData,
  type ActionCardRawData,
  type EntityRawData,
  type KeywordRawData,
} from "./data_types.ts";
export { type DecodeOptions, staticEncode, staticDecode } from "./sharing.ts";
