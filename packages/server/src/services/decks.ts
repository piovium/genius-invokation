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

import console from "node:console";
import type { Database, DbService } from "./db";
import type { ProfilesService } from "./profiles";
import { BadRequestException, NotFoundException } from "../errors";
import type {
  CreateDeckDto,
  QueryDeckDto,
  UpdateDeckDto,
  PaginationResult,
} from "../dto";
import type { Deck } from "@gi-tcg/typings";
import { decks, type Deck as DeckModel } from "../db/schema";
import { and, eq, desc, count, inArray, lte, sql } from "drizzle-orm";
import type { CompiledProfile } from "../profiles/types";
import { CURRENT_VERSION, VERSIONS, type Version } from "@gi-tcg/core";
import { compare as semverCompare } from "semver";
import {
  isDeckValidByCount,
  AssetsManager,
  type AnyData,
  type CharacterRawData,
  type EntityRawData,
} from "@gi-tcg/assets-manager";

enum DeckVerificationErrorCode {
  SizeError = "SizeError",
  NotFoundError = "NotFoundError",
  CountLimitError = "CountLimitError",
  RelationError = "RelationError",
  VersionError = "VersionError",
  CardRestrictionError = "CardRestrictionError",
}

class DeckVerificationError extends Error {
  constructor(
    public readonly code: DeckVerificationErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const SINGLETON_REQUIRED_TAGS = ["GCG_TAG_LEGEND", "GCG_TAG_CARD_BLESSING"];

interface DeckWithVersion extends Deck {
  code: string;
  requiredVersion: number;
}

export interface DeckWithDeckModel extends DeckWithVersion, DeckModel {}

interface DecksDeps {
  db: DbService;
  profiles: ProfilesService;
}

export class DecksService implements AsyncDisposable {
  readonly #db: Database;
  readonly assets = new AssetsManager({ officialDeckCompatible: true });
  private constructor(private readonly deps: DecksDeps) {
    this.#db = deps.db.db;
  }

  static async create(deps: DecksDeps) {
    const service = new DecksService(deps);
    await service.assets.prepareForSync().catch(console.error);
    return service;
  }

  async [Symbol.asyncDispose]() {}

  async filterByProfile(profileId: string, decks: Deck[]) {
    const profile = this.deps.profiles.get(profileId);
    return Promise.all(
      decks.map((deck) => this.deckMatchesProfile(deck, profile)),
    );
  }

  async verifyRoomDeck(deck: Deck, profile: CompiledProfile) {
    try {
      await this.verifyDeckForProfile(deck, profile);
    } catch (error) {
      if (error instanceof DeckVerificationError) {
        throw new BadRequestException(
          `Deck verification failed: ${error.message}`,
        );
      }
      throw error;
    }
  }

  async deckToCode(deck: Deck): Promise<DeckWithVersion> {
    try {
      const sinceVersion = await this.verifyDeck(deck);
      const requiredVersion = VERSIONS.indexOf(sinceVersion);
      return {
        ...deck,
        code: this.assets.encode(deck),
        requiredVersion,
      };
    } catch (e) {
      if (e instanceof Error) {
        throw new BadRequestException(e.message);
      } else {
        throw e;
      }
    }
  }

  async createDeck(
    userId: number,
    deck: CreateDeckDto,
  ): Promise<DeckWithDeckModel> {
    const { code, requiredVersion } = await this.deckToCode(deck);
    const [model] = await this.#db
      .insert(decks)
      .values({
        name: deck.name,
        characters: deck.characters,
        cards: deck.cards,
        ownerUserId: userId,
        requiredVersion,
      })
      .returning();
    return { ...model!, code };
  }

  async getAllDecks(
    userId: number,
    { skip = 0, take = 100, profileId }: QueryDeckDto,
  ): Promise<PaginationResult<DeckWithDeckModel>> {
    const where = and(
      eq(decks.ownerUserId, userId),
      typeof profileId === "undefined"
        ? void 0
        : buildDeckMatchesProfileDbFilter(this.deps.profiles.get(profileId)),
    );
    const [models, total] = await this.#db.transaction(async (tx) =>
      Promise.all([
        tx
          .select()
          .from(decks)
          .where(where)
          .offset(skip)
          .limit(take)
          .orderBy(desc(decks.updatedAt), desc(decks.id)),
        tx.select({ count: count() }).from(decks).where(where),
      ]),
    );
    const data = models.map((model) => ({
      ...model,
      code: this.assets.encode(model),
    }));
    return { data, count: total[0]!.count };
  }

  async getDeck(
    userId: number,
    deckId: number,
  ): Promise<DeckWithDeckModel | null> {
    const [model] = await this.#db
      .select()
      .from(decks)
      .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, userId)))
      .limit(1);
    if (!model) {
      return null;
    }
    return {
      ...model,
      code: this.assets.encode(model),
    };
  }

  async updateDeck(userId: number, deckId: number, deck: UpdateDeckDto) {
    if (!!deck.characters !== !!deck.cards) {
      throw new BadRequestException(
        `characters and cards must be provided together`,
      );
    }
    const { code, requiredVersion } =
      deck.characters && deck.cards
        ? await this.deckToCode({
            characters: deck.characters,
            cards: deck.cards,
          })
        : {};
    const [model] = await this.#db
      .update(decks)
      .set({
        name: deck.name,
        characters: deck.characters,
        cards: deck.cards,
        requiredVersion,
        updatedAt: new Date(),
      })
      .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, userId)))
      .returning();
    if (!model) {
      throw new NotFoundException("Deck not found");
    }
    return {
      ...model,
      code: code ?? this.assets.encode(model),
    };
  }

  async deleteDecks(userId: number, ids: number[]) {
    const deleted = await this.#db
      .delete(decks)
      .where(and(inArray(decks.id, ids), eq(decks.ownerUserId, userId)))
      .returning({ id: decks.id });
    if (deleted.length === 0) {
      throw new NotFoundException("Deck not found");
    }
  }

  async minimumRequiredVersionOfDeck({
    characters,
    cards,
  }: Deck): Promise<Version> {
    return maxVersion(
      await Promise.all(
        [...characters, ...cards].map((p) =>
          this.getData<CharacterRawData | EntityRawData>(p).then(
            (d) => d?.sinceVersion ?? null,
          ),
        ),
      ),
    );
  }

  private getData<T extends AnyData>(id: number) {
    return this.assets.getData(id) as Promise<T | undefined>;
  }

  /**
   * 校验牌组合法性
   * @param deck 牌组
   * @returns 牌组可以打出的最低游戏版本
   */
  private async verifyDeck(deck: Deck): Promise<Version> {
    const DEC = DeckVerificationErrorCode;
    const { characters = [], cards = [] } = deck;
    if (!isDeckValidByCount(deck)) {
      throw new DeckVerificationError(
        DEC.SizeError,
        "deck must contain 3 characters and 30 cards",
      );
    }
    const versions = new Set<string | null>();
    const characterSet = new Set(characters);
    if (characterSet.size !== 3) {
      throw new DeckVerificationError(
        DEC.SizeError,
        "deck must contain 3 unique characters",
      );
    }
    const characterTags = [];
    for (const chId of characters) {
      const character = await this.getData<CharacterRawData>(chId);
      if (!character) {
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
      characterTags.push(...character.tags);
      versions.add(character.sinceVersion);
    }
    const cardCounts = new Map<number, number>();
    for (const cardId of cards) {
      const card = await this.getData<EntityRawData>(cardId);
      if (!card) {
        throw new DeckVerificationError(
          DEC.NotFoundError,
          `card id ${cardId} not found`,
        );
      }
      const cardMaxCount = SINGLETON_REQUIRED_TAGS.some((tag) =>
        card?.tags.includes(tag),
      )
        ? 1
        : 2;
      if (cardCounts.has(cardId)) {
        const count = cardCounts.get(cardId)! + 1;
        if (count > cardMaxCount) {
          throw new DeckVerificationError(
            DEC.CountLimitError,
            `card id ${cardId} exceeds max count`,
          );
        }
        cardCounts.set(cardId, count);
      } else {
        if (typeof card.shareId !== "number") {
          throw new DeckVerificationError(
            DEC.RelationError,
            `card id ${cardId} not obtainable`,
          );
        }
        if (
          card.relatedCharacterId !== null &&
          !characters.includes(card.relatedCharacterId)
        ) {
          throw new DeckVerificationError(
            DEC.RelationError,
            `card id ${cardId} related character not in deck`,
          );
        }
        const tempCharacterTags = [...characterTags];
        for (const requiredTag of card.relatedCharacterTags) {
          const idx = tempCharacterTags.indexOf(requiredTag);
          if (idx === -1) {
            throw new DeckVerificationError(
              DEC.RelationError,
              `card id ${cardId} related character tags not in deck`,
            );
          }
          tempCharacterTags.splice(idx, 1);
        }
        cardCounts.set(cardId, 1);
        versions.add(card.sinceVersion);
      }
    }
    return maxVersion(versions);
  }

  private async verifyDeckForProfile(deck: Deck, profile: CompiledProfile) {
    const version = await this.verifyDeck(deck);
    if (semverCompare(version, profile.profile.baseVersion) > 0) {
      throw new DeckVerificationError(
        DeckVerificationErrorCode.VersionError,
        `Deck version required ${version}, it's higher game version ${profile.profile.baseVersion}`,
      );
    }
    const { whitelist, blacklist } = profile.profile.deck ?? {};
    const ids = [...deck.characters, ...deck.cards];
    if (whitelist && ids.some((id) => !whitelist.includes(id))) {
      throw new DeckVerificationError(
        DeckVerificationErrorCode.CardRestrictionError,
        "Deck contains cards outside the profile whitelist",
      );
    }
    if (blacklist && ids.some((id) => blacklist.includes(id))) {
      throw new DeckVerificationError(
        DeckVerificationErrorCode.CardRestrictionError,
        "Deck contains cards in the profile blacklist",
      );
    }
  }

  private async deckMatchesProfile(deck: Deck, profile: CompiledProfile) {
    try {
      await this.verifyDeckForProfile(deck, profile);
      return true;
    } catch (error) {
      if (error instanceof DeckVerificationError) {
        return false;
      }
      throw error;
    }
  }
}

function buildDeckMatchesProfileDbFilter(profile: CompiledProfile) {
  const { baseVersion, deck: { whitelist, blacklist } = {} } = profile.profile;
  return and(
    lte(decks.requiredVersion, VERSIONS.indexOf(baseVersion)),
    whitelist
      ? sql`(${decks.characters} || ${decks.cards}) <@ ${JSON.stringify(whitelist)}::jsonb`
      : void 0,
    blacklist?.length
      ? sql`not exists (
          select 1 from jsonb_array_elements(${decks.characters} || ${decks.cards}) as card(id)
          where ${JSON.stringify(blacklist)}::jsonb @> jsonb_build_array(card.id)
        )`
      : void 0,
  );
}

function maxVersion(versions: Iterable<string | null>): Version {
  const ver = [...versions]
    .filter((v): v is string => !!v)
    .toSorted(semverCompare)
    .at(-1);
  if (!VERSIONS.includes(ver as Version)) {
    return CURRENT_VERSION;
  } else {
    return ver as Version;
  }
}
