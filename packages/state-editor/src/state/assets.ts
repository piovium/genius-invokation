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
import type { GameData } from "@gi-tcg/core";
import {
  createTranslator,
  localeToAssetLanguage,
  type Locale,
} from "../i18n";
import {
  DICE_META,
  EDITABLE_DICE_SET,
  getDiceLabel as getDiceLabelByTranslator,
  type EditableDiceType,
} from "./constants";
import type { AssetOption, DeckParseResult, LoosePlayerState } from "./types";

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

export function buildSearch(name: string, id: number): string {
  return `${name} ${id}`.toLowerCase();
}

export function matchesSearch(
  option: AssetOption<unknown>,
  query: string,
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  const tokens = normalized.split(/\s+/);
  return tokens.every((token) => option.search.includes(token));
}

export function getImageUrl(
  definition: { readonly id: number },
  mode: "card" | "icon" = "card",
): string {
  return DEFAULT_ASSETS_MANAGER.getImageUrlSync(definition.id, {
    type: mode === "card" ? "cardFace" : "icon",
    thumbnail: mode === "icon",
  });
}

export function getDiceIconUrl(type: number): string | undefined {
  if (!EDITABLE_DICE_SET.has(type)) {
    return undefined;
  }
  return `${UI_ASSET_URL_BASE}Dice${DICE_META[type as EditableDiceType].colorName}S.svg.webp`;
}

export function getDiceLabel(type: number, locale: Locale = "zh-CN"): string {
  return getDiceLabelByTranslator(type, createTranslator(locale));
}

export function decodeDeckShareCode(code: string) {
  return DEFAULT_ASSETS_MANAGER.decode(code.trim());
}

export function parseDeckShareCode(
  code: string,
  data: GameData,
  options?: {
    readonly validateCharacters?: boolean;
    readonly validateCards?: boolean;
  },
): DeckParseResult {
  const validateCharacters = options?.validateCharacters ?? true;
  const validateCards = options?.validateCards ?? true;
  try {
    const decoded = decodeDeckShareCode(code);
    if (decoded.characters.length !== 3) {
      return { ok: false, error: { kind: "invalidCharacterCount" } };
    }
    const [c0, c1, c2] = decoded.characters;
    if (validateCharacters) {
      const unknownCharacter = decoded.characters.find(
        (id) => !data.characters.has(id),
      );
      if (typeof unknownCharacter !== "undefined") {
        return {
          ok: false,
          error: { kind: "unknownCharacter", id: unknownCharacter },
        };
      }
    }
    if (validateCards) {
      const unknownCard = decoded.cards.find((id) => !data.entities.has(id));
      if (typeof unknownCard !== "undefined") {
        return { ok: false, error: { kind: "unknownCard", id: unknownCard } };
      }
    }
    return {
      ok: true,
      value: {
        characters: [c0, c1, c2],
        cards: decoded.cards,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "invalidShareCode",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

export type DeckEncodeResult =
  | { readonly ok: true; readonly code: string }
  | { readonly ok: false; readonly reason: "incompleteCharacters" }
  | {
      readonly ok: false;
      readonly reason: "invalidCardCount";
      readonly count: number;
    }
  | {
      readonly ok: false;
      readonly reason: "encodeFailed";
      readonly message: string;
    };

/** Encode a player's 3 characters and 30 selected cards back into a Genius Invokation deck share code. */
export function encodePlayerDeckShareCode(
  player: LoosePlayerState,
  source: "initialPile" | "currentCards",
): DeckEncodeResult {
  const characters = player.characters
    .filter((character) => character !== null)
    .map((character) => character.definition.id);
  if (characters.length !== 3) {
    return { ok: false, reason: "incompleteCharacters" };
  }
  const cards =
    source === "initialPile"
      ? player.initialPile.map((definition) => definition.id)
      : [...player.pile, ...player.hands].map((entity) => entity.definition.id);
  if (cards.length !== 30) {
    return { ok: false, reason: "invalidCardCount", count: cards.length };
  }
  try {
    return {
      ok: true,
      code: DEFAULT_ASSETS_MANAGER.encode({ characters, cards }),
    };
  } catch (error) {
    return {
      ok: false,
      reason: "encodeFailed",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
