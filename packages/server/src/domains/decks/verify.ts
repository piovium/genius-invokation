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

import {
  DEFAULT_ASSETS_MANAGER,
  type AnyData,
  type CharacterRawData,
  type EntityRawData,
} from "@gi-tcg/assets-manager";
import { CURRENT_VERSION, VERSIONS, type Version } from "@gi-tcg/core";
import type { Deck } from "@gi-tcg/typings";
import { and, lte, sql } from "drizzle-orm";
import { compare as semverCompare } from "semver";
import { type } from "arktype";
import { decks } from "../../infra/db/schema.ts";
import { DomainError } from "../../infra/errors.ts";
import type { CompiledProfile } from "../profiles/types.ts";

const positiveInteger = type("number.integer > 0");

export const deckSchema = type({
  characters: positiveInteger.array().exactlyLength(3),
  cards: positiveInteger.array().exactlyLength(30),
});

declare const VerifiedDeckBrand: unique symbol;
export type VerifiedDeck = Deck & { readonly [VerifiedDeckBrand]: true };

export const DeckVerificationErrorCode = {
  SizeError: "SizeError",
  NotFoundError: "NotFoundError",
  CountLimitError: "CountLimitError",
  RelationError: "RelationError",
  VersionError: "VersionError",
  CardRestrictionError: "CardRestrictionError",
} as const;
export type DeckVerificationErrorCode =
  (typeof DeckVerificationErrorCode)[keyof typeof DeckVerificationErrorCode];

export class DeckVerificationError extends DomainError {
  override readonly code: DeckVerificationErrorCode;

  constructor(code: DeckVerificationErrorCode, message: string) {
    super("bad_request", message, { code });
    this.code = code;
  }
}

const SINGLETON_REQUIRED_TAGS = ["GCG_TAG_LEGEND", "GCG_TAG_CARD_BLESSING"];

const profileSetsCache = new WeakMap<
  CompiledProfile,
  {
    readonly whitelist: ReadonlySet<number> | null;
    readonly blacklist: ReadonlySet<number> | null;
  }
>();

function getProfileSets(profile: CompiledProfile) {
  return profileSetsCache.getOrInsertComputed(profile, ({ profile: cfg }) => ({
    whitelist: cfg.deck?.whitelist ? new Set(cfg.deck.whitelist) : null,
    blacklist: cfg.deck?.blacklist ? new Set(cfg.deck.blacklist) : null,
  }));
}

function getOfficialData(id: number): AnyData | undefined {
  try {
    return DEFAULT_ASSETS_MANAGER.getDataSync(id);
  } catch {
    return undefined;
  }
}

function isCharacterData(data: AnyData | undefined): data is CharacterRawData {
  return typeof data !== "undefined" && "hp" in data && "maxEnergy" in data;
}

function isActionCardData(data: AnyData | undefined): data is EntityRawData {
  return (
    typeof data !== "undefined" &&
    "relatedCharacterTags" in data &&
    "playCost" in data
  );
}

export function encodeDeck(deck: Deck): string {
  return DEFAULT_ASSETS_MANAGER.encode(deck);
}

function maxVersion(versions: Iterable<string | null>): Version {
  const ver = [...versions]
    .filter((v): v is string => Boolean(v))
    .toSorted(semverCompare)
    .at(-1);
  if (!VERSIONS.includes(ver as Version)) {
    return CURRENT_VERSION;
  }
  return ver as Version;
}

/**
 * 校验牌组合法性
 * @returns 牌组可以打出的最低游戏版本
 */
export async function verifyDeck(deck: Deck): Promise<Version> {
  const DEC = DeckVerificationErrorCode;
  const { characters, cards } = deck;
  const versions = new Set<string | null>();

  if (characters.length !== 3 || new Set(characters).size !== 3) {
    throw new DeckVerificationError(
      DEC.SizeError,
      "deck must contain 3 characters",
    );
  }
  if (cards.length !== 30) {
    throw new DeckVerificationError(
      DEC.SizeError,
      "deck must contain 30 cards",
    );
  }

  await DEFAULT_ASSETS_MANAGER.prepareForSync();

  const characterSet = new Set(characters);
  const dataById = new Map(
    [...new Set([...characters, ...cards])].map((id) => [
      id,
      getOfficialData(id),
    ]),
  );

  const characterTagCounts = new Map<string, number>();
  for (const chId of characters) {
    const character = dataById.get(chId);
    if (!isCharacterData(character)) {
      throw new DeckVerificationError(
        DEC.NotFoundError,
        `character id ${chId} not found`,
      );
    }
    if (typeof character.shareId !== "number") {
      throw new DeckVerificationError(
        DEC.NotFoundError,
        `character id ${chId} not obtainable`,
      );
    }
    for (const tag of character.tags) {
      characterTagCounts.set(tag, characterTagCounts.getOrInsert(tag, 0) + 1);
    }
    versions.add(character.sinceVersion);
  }

  const cardCounts = new Map<number, number>();
  for (const cardId of cards) {
    const card = dataById.get(cardId);
    if (!isActionCardData(card)) {
      throw new DeckVerificationError(
        DEC.NotFoundError,
        `card id ${cardId} not found`,
      );
    }
    const maxCount = SINGLETON_REQUIRED_TAGS.some((tag) =>
      card.tags.includes(tag),
    )
      ? 1
      : 2;
    const prevCount = cardCounts.get(cardId);
    if (typeof prevCount !== "undefined") {
      const nextCount = prevCount + 1;
      if (nextCount > maxCount) {
        throw new DeckVerificationError(
          DEC.CountLimitError,
          `card id ${cardId} exceeds max count`,
        );
      }
      cardCounts.set(cardId, nextCount);
      continue;
    }

    if (typeof card.shareId !== "number") {
      throw new DeckVerificationError(
        DEC.RelationError,
        `card id ${cardId} not obtainable`,
      );
    }
    if (
      card.relatedCharacterId !== null &&
      !characterSet.has(card.relatedCharacterId)
    ) {
      throw new DeckVerificationError(
        DEC.RelationError,
        `card id ${cardId} related character not in deck`,
      );
    }
    if (card.relatedCharacterTags.length > 0) {
      const neededTags = new Map<string, number>();
      for (const requiredTag of card.relatedCharacterTags) {
        const needed = (neededTags.get(requiredTag) ?? 0) + 1;
        if (needed > (characterTagCounts.get(requiredTag) ?? 0)) {
          throw new DeckVerificationError(
            DEC.RelationError,
            `card id ${cardId} related character tags not in deck`,
          );
        }
        neededTags.set(requiredTag, needed);
      }
    }
    cardCounts.set(cardId, 1);
    versions.add(card.sinceVersion);
  }

  return maxVersion(versions);
}

export async function verifyDeckForProfile(
  deck: Deck,
  profile: CompiledProfile,
): Promise<VerifiedDeck> {
  const version = await verifyDeck(deck);
  if (semverCompare(version, profile.profile.baseVersion) > 0) {
    throw new DeckVerificationError(
      DeckVerificationErrorCode.VersionError,
      `Deck version required ${version}, it's higher game version ${profile.profile.baseVersion}`,
    );
  }
  const { whitelist, blacklist } = getProfileSets(profile);
  const deckIds = new Set([...deck.characters, ...deck.cards]);
  if (whitelist && !deckIds.isSubsetOf(whitelist)) {
    throw new DeckVerificationError(
      DeckVerificationErrorCode.CardRestrictionError,
      "Deck contains cards outside the profile whitelist",
    );
  }
  if (blacklist && !deckIds.isDisjointFrom(blacklist)) {
    throw new DeckVerificationError(
      DeckVerificationErrorCode.CardRestrictionError,
      "Deck contains cards in the profile blacklist",
    );
  }
  return deck as VerifiedDeck;
}

export async function deckMatchesProfile(
  deck: Deck,
  profile: CompiledProfile,
): Promise<boolean> {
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

export function buildDeckMatchesProfileDbFilter(profile: CompiledProfile) {
  const {
    baseVersion,
    deck: { whitelist, blacklist } = {},
  } = profile.profile;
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
