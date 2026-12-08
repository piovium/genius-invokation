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

import { DEFAULT_ASSETS_MANAGER, getNameSync } from "@gi-tcg/assets-manager";
import {
  createTranslator,
  localeToAssetLanguage,
  type Locale,
} from "../i18n";
import {
  DICE_COLOR_NAMES,
  getDiceLabel as getDiceLabelByTranslator,
  type EditableDiceType,
} from "./constants";
import type { AssetOption } from "./types";

const UI_ASSET_URL_BASE = "https://ui-assets.piovium.org/";

export function getSafeName(id: number, locale: Locale = "zh-CN"): string {
  const localized = getNameSync(localeToAssetLanguage(locale), id);
  if (localized) {
    return localized;
  }
  const fallback = DEFAULT_ASSETS_MANAGER.getNameSync(id);
  if (fallback) {
    return fallback;
  }
  return createTranslator(locale)("unnamedEntity", { id });
}

export function buildSearch(name: string, id: number) {
  return `${name} ${id}`.toLowerCase();
}

export function matchesSearch(option: AssetOption<unknown>, query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return option.search.includes(normalized);
}

export function getImageUrl(
  definition: { readonly id: number },
  mode: "card" | "icon" = "card",
) {
  return DEFAULT_ASSETS_MANAGER.getImageUrlSync(definition.id, {
    type: mode === "card" ? "cardFace" : "icon",
    thumbnail: mode === "icon",
  });
}

export function getDiceIconUrl(type: number): string | undefined {
  const colorName = DICE_COLOR_NAMES[type as EditableDiceType];
  if (!colorName) {
    return undefined;
  }
  return `${UI_ASSET_URL_BASE}Dice${colorName}S.svg.webp`;
}

export function getDiceLabel(type: number, locale: Locale = "zh-CN"): string {
  return getDiceLabelByTranslator(type, createTranslator(locale));
}

export function decodeDeckShareCode(code: string) {
  return DEFAULT_ASSETS_MANAGER.decode(code.trim());
}
