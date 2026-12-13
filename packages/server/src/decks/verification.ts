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
import { VERSIONS, type Version } from "@gi-tcg/core";
import type { Deck } from "@gi-tcg/typings";
import { and, lte, sql } from "drizzle-orm";
import { decks } from "../db/schema.ts";
import type { Profile } from "../profiles/types.ts";

export const ASSETS_MANAGER = DEFAULT_ASSETS_MANAGER;

const SINGLETON_REQUIRED_TAGS = ["GCG_TAG_LEGEND", "GCG_TAG_CARD_BLESSING"];

interface PreparedDeckData extends DeckData {
  readonly versionIndices: number[];
  readonly singletonCards: Set<number>;
}

let preparedDeckDataPromise: Promise<PreparedDeckData> | undefined;

function getPreparedDeckData() {
  return (preparedDeckDataPromise ??= ASSETS_MANAGER.getDeckData().then(
    (deckData) => ({
      ...deckData,
      versionIndices: deckData.allVersions.map((ver) => {
        if (!ver) {
          return -1;
        }
        const idx = VERSIONS.indexOf(ver as Version);
        return idx === -1 ? VERSIONS.length - 1 : idx;
      }),
      singletonCards: new Set(
        deckData.actionCards
          .entries()
          .filter(([, card]) =>
            SINGLETON_REQUIRED_TAGS.some((tag) => card.tags.includes(tag)),
          )
          .map(([id]) => id),
      ),
    }),
  ));
}

function checkDeckSync(
  deckData: PreparedDeckData,
  deck: Deck,
): { ok: true; requiredVersion: number } | { ok: false; error: string } {
  const { characters, cards } = deck;
  if (characters.length !== 3 || new Set(characters).size !== 3) {
    return { ok: false, error: "deck must contain 3 characters" };
  }
  if (cards.length !== 30) {
    return { ok: false, error: "deck must contain 30 cards" };
  }
  let maxVersionIndex = -1;
  const characterTags: string[] = [];
  for (const chId of characters) {
    const character = deckData.characters.get(chId);
    if (!character) {
      return { ok: false, error: `character id ${chId} not found` };
    }
    characterTags.push(...character.tags);
    maxVersionIndex = Math.max(
      maxVersionIndex,
      deckData.versionIndices[character.version] ?? -1,
    );
  }
  const cardCounts = new Map<number, number>();
  for (const cardId of cards) {
    const card = deckData.actionCards.get(cardId);
    if (!card) {
      return { ok: false, error: `card id ${cardId} not found` };
    }
    const count = (cardCounts.get(cardId) ?? 0) + 1;
    const cardMaxCount = deckData.singletonCards.has(cardId) ? 1 : 2;
    if (count > cardMaxCount) {
      return { ok: false, error: `card id ${cardId} exceeds max count` };
    }
    cardCounts.set(cardId, count);
    if (count > 1) {
      continue;
    }
    if (
      card.relatedCharacterId !== null &&
      !characters.includes(card.relatedCharacterId)
    ) {
      return {
        ok: false,
        error: `card id ${cardId} related character not in deck`,
      };
    }
    if (
      card.relatedCharacterTag !== null &&
      characterTags.indexOf(card.relatedCharacterTag) ===
        characterTags.lastIndexOf(card.relatedCharacterTag)
    ) {
      return {
        ok: false,
        error: `card id ${cardId} related character tags not in deck`,
      };
    }
    maxVersionIndex = Math.max(
      maxVersionIndex,
      deckData.versionIndices[card.version] ?? -1,
    );
  }
  return {
    ok: true,
    requiredVersion:
      maxVersionIndex === -1 ? VERSIONS.length - 1 : maxVersionIndex,
  };
}

function checkDeckProfileSync(
  deckData: PreparedDeckData,
  deck: Deck,
  baseVersion: Version,
  baseVersionIndex: number,
  whitelist: Set<number> | null,
  blacklist: Set<number> | null,
): string | null {
  const result = checkDeckSync(deckData, deck);
  if (!result.ok) {
    return result.error;
  }
  if (result.requiredVersion > baseVersionIndex) {
    return `Deck version required ${VERSIONS[result.requiredVersion]}, it's higher game version ${baseVersion}`;
  }
  const ids = [...deck.characters, ...deck.cards];
  if (whitelist && ids.some((id) => !whitelist.has(id))) {
    return "Deck contains cards outside the profile whitelist";
  }
  if (blacklist && ids.some((id) => blacklist.has(id))) {
    return "Deck contains cards in the profile blacklist";
  }
  return null;
}

/**
 * 校验牌组合法性
 * @param deck 牌组
 * @returns 校验结果及牌组可以打出的最低游戏版本索引
 */
export async function checkDeck(deck: Deck) {
  return checkDeckSync(await getPreparedDeckData(), deck);
}

export async function checkDeckForProfile(deck: Deck, profile: Profile) {
  const { whitelist, blacklist } = profile.deck ?? {};
  return checkDeckProfileSync(
    await getPreparedDeckData(),
    deck,
    profile.baseVersion,
    VERSIONS.indexOf(profile.baseVersion),
    whitelist ? new Set(whitelist) : null,
    blacklist?.length ? new Set(blacklist) : null,
  );
}

export async function filterDecksForProfile(
  candidates: readonly Deck[],
  profile: Profile,
) {
  const deckData = await getPreparedDeckData();
  const baseVersionIndex = VERSIONS.indexOf(profile.baseVersion);
  const { whitelist, blacklist } = profile.deck ?? {};
  const whitelistSet = whitelist ? new Set(whitelist) : null;
  const blacklistSet = blacklist?.length ? new Set(blacklist) : null;
  return candidates.map(
    (deck) =>
      checkDeckProfileSync(
        deckData,
        deck,
        profile.baseVersion,
        baseVersionIndex,
        whitelistSet,
        blacklistSet,
      ) === null,
  );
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
