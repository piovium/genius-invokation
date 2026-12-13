// Copyright (C) 2024-2025 Guyutongxue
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

import { DEFAULT_ASSETS_MANAGER, type DeckData } from "@gi-tcg/assets-manager";
import { CURRENT_VERSION, VERSIONS, type Version } from "@gi-tcg/core";
import type { Deck } from "@gi-tcg/typings";
import { and, lte, sql } from "drizzle-orm";
import { compare as semverCompare } from "semver";
import { decks } from "../db/schema.ts";
import type { Profile } from "../profiles/types.ts";

export class DeckVerificationError extends Error {}

export const ASSETS_MANAGER = DEFAULT_ASSETS_MANAGER;

const SINGLETON_REQUIRED_TAGS = ["GCG_TAG_LEGEND", "GCG_TAG_CARD_BLESSING"];

let deckDataPromise: Promise<DeckData> | undefined;

function getDeckData() {
  return (deckDataPromise ??= ASSETS_MANAGER.getDeckData());
}

/**
 * 校验牌组合法性
 * @param deck 牌组
 * @returns 牌组可以打出的最低游戏版本
 */
export async function verifyDeck(deck: Deck): Promise<Version> {
  const deckData = await getDeckData();
  const { characters = [], cards = [] } = deck ?? {};
  const versions = new Set<string>();
  if (characters.length !== 3 || new Set(characters).size !== 3) {
    throw new DeckVerificationError("deck must contain 3 characters");
  }
  if (cards.length !== 30) {
    throw new DeckVerificationError("deck must contain 30 cards");
  }
  const characterTags: string[] = [];
  for (const chId of characters) {
    const character = deckData.characters.get(chId);
    if (!character) {
      throw new DeckVerificationError(`character id ${chId} not found`);
    }
    characterTags.push(...character.tags);
    const ver = deckData.allVersions[character.version];
    if (ver) {
      versions.add(ver);
    }
  }
  const cardCounts = new Map<number, number>();
  for (const cardId of cards) {
    const card = deckData.actionCards.get(cardId);
    if (!card) {
      throw new DeckVerificationError(`card id ${cardId} not found`);
    }
    const cardMaxCount = SINGLETON_REQUIRED_TAGS.some((tag) =>
      card.tags.includes(tag),
    )
      ? 1
      : 2;
    const existingCount = cardCounts.get(cardId);
    if (typeof existingCount !== "undefined") {
      const count = existingCount + 1;
      if (count > cardMaxCount) {
        throw new DeckVerificationError(`card id ${cardId} exceeds max count`);
      }
      cardCounts.set(cardId, count);
    } else {
      if (
        card.relatedCharacterId !== null &&
        !characters.includes(card.relatedCharacterId)
      ) {
        throw new DeckVerificationError(
          `card id ${cardId} related character not in deck`,
        );
      }
      if (
        card.relatedCharacterTag !== null &&
        characterTags.filter((tag) => tag === card.relatedCharacterTag).length <
          2
      ) {
        throw new DeckVerificationError(
          `card id ${cardId} related character tags not in deck`,
        );
      }
      cardCounts.set(cardId, 1);
      const ver = deckData.allVersions[card.version];
      if (ver) {
        versions.add(ver);
      }
    }
  }
  return maxVersion(versions);
}

export async function verifyDeckForProfile(deck: Deck, profile: Profile) {
  const version = await verifyDeck(deck);
  if (semverCompare(version, profile.baseVersion) > 0) {
    throw new DeckVerificationError(
      `Deck version required ${version}, it's higher game version ${profile.baseVersion}`,
    );
  }
  const { whitelist, blacklist } = profile.deck ?? {};
  const ids = [...deck.characters, ...deck.cards];
  if (whitelist && ids.some((id) => !whitelist.includes(id))) {
    throw new DeckVerificationError(
      "Deck contains cards outside the profile whitelist",
    );
  }
  if (blacklist && ids.some((id) => blacklist.includes(id))) {
    throw new DeckVerificationError(
      "Deck contains cards in the profile blacklist",
    );
  }
}

export function buildDeckMatchesProfileDbFilter(profile: Profile) {
  const { baseVersion, deck: { whitelist, blacklist } = {} } = profile;
  return and(
    lte(decks.requiredVersion, VERSIONS.indexOf(baseVersion)),
    whitelist
      ? sql`(${decks.characters} || ${decks.cards}) <@ ${JSON.stringify(whitelist)}::jsonb`
      : undefined,
    blacklist?.length
      ? sql`not exists (
          select 1 from jsonb_array_elements(${decks.characters} || ${decks.cards}) as card(id)
          where ${JSON.stringify(blacklist)}::jsonb @> jsonb_build_array(card.id)
        )`
      : undefined,
  );
}

export async function deckMatchesProfile(deck: Deck, profile: Profile) {
  try {
    await verifyDeckForProfile(deck, profile);
    return true;
  } catch (error) {
    if (error instanceof DeckVerificationError) {
      return false;
    }
    throw error;
  }
}

function maxVersion(versions: Iterable<string>): Version {
  const ver = [...versions].toSorted(semverCompare).at(-1);
  return VERSIONS.includes(ver as Version) ? (ver as Version) : CURRENT_VERSION;
}
