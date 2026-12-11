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

import { VERSIONS } from "@gi-tcg/core";
import type { Deck } from "@gi-tcg/typings";
import { and, count, desc, eq } from "drizzle-orm";
import { type } from "arktype";
import type { AuthMiddleware } from "../auth.ts";
import type { Database } from "../../infra/db/client.ts";
import { decks, type Deck as DeckModel } from "../../infra/db/schema.ts";
import { DomainError } from "../../infra/errors.ts";
import {
  apiFactory,
  deckIdParam,
  intParam,
  unicodeLength,
  validate,
} from "../../infra/http.ts";
import type { DeckId, UserId } from "../../infra/ids.ts";
import type { ProfileRegistry } from "../profiles/index.ts";
import {
  buildDeckMatchesProfileDbFilter,
  deckMatchesProfile,
  deckSchema,
  encodeDeck,
  verifyDeck,
} from "./verify.ts";

export { deckSchema };

export const createDeckSchema = deckSchema.merge({
  name: unicodeLength(1, 64),
});

export const updateDeckSchema = createDeckSchema
  .partial()
  .narrow((patch, ctx) => {
    if (
      typeof patch.name === "undefined" &&
      typeof patch.characters === "undefined" &&
      typeof patch.cards === "undefined"
    ) {
      return ctx.reject({
        message: "At least one field must be provided",
      });
    }
    if (Boolean(patch.characters) !== Boolean(patch.cards)) {
      return ctx.reject({
        message: "characters and cards must be provided together",
      });
    }
    return true;
  });

const queryDeckSchema = type({
  "skip?": intParam.to("0 <= number.integer <= 2147483647"),
  "take?": intParam.to("1 <= number.integer <= 100"),
  "profileId?": "string",
});

const deckParamSchema = type({ deckId: deckIdParam });
const filterDecksSchema = type({
  profileId: "string",
  decks: deckSchema.array(),
});

export interface DeckWithDeckModel extends DeckModel {
  code: string;
}

export function createDecksService(deps: {
  db: Database;
  profiles: Pick<ProfileRegistry, "get">;
}) {
  const { db, profiles } = deps;

  async function deckToCode<T extends Deck>(deck: T) {
    const sinceVersion = await verifyDeck(deck);
    return {
      ...deck,
      code: encodeDeck(deck),
      requiredVersion: VERSIONS.indexOf(sinceVersion),
    };
  }

  async function createDeck(
    userId: UserId,
    deck: typeof createDeckSchema.infer,
  ) {
    const { code, requiredVersion } = await deckToCode(deck);
    const [model] = await db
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

  async function getAllDecks(
    userId: UserId,
    { skip = 0, take = 100, profileId }: typeof queryDeckSchema.infer,
  ) {
    const where = and(
      eq(decks.ownerUserId, userId),
      typeof profileId === "undefined"
        ? undefined
        : buildDeckMatchesProfileDbFilter(profiles.get(profileId)),
    );
    const [models, total] = await Promise.all([
      db
        .select()
        .from(decks)
        .where(where)
        .offset(skip)
        .limit(take)
        .orderBy(desc(decks.updatedAt), desc(decks.id)),
      db.select({ count: count() }).from(decks).where(where),
    ]);
    return {
      data: models.map((model) => ({ ...model, code: encodeDeck(model) })),
      count: total[0]!.count,
    };
  }

  async function getDeck(
    userId: UserId,
    deckId: DeckId,
  ): Promise<DeckWithDeckModel | null> {
    const [model] = await db
      .select()
      .from(decks)
      .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, userId)))
      .limit(1);
    return model ? { ...model, code: encodeDeck(model) } : null;
  }

  async function updateDeck(
    userId: UserId,
    deckId: DeckId,
    patch: typeof updateDeckSchema.infer,
  ) {
    const encoded =
      patch.characters && patch.cards
        ? await deckToCode({
            characters: patch.characters,
            cards: patch.cards,
          })
        : undefined;
    const [model] = await db
      .update(decks)
      .set({
        name: patch.name,
        characters: patch.characters,
        cards: patch.cards,
        requiredVersion: encoded?.requiredVersion,
      })
      .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, userId)))
      .returning();
    if (!model) {
      throw new DomainError("not_found", "Deck not found");
    }
    return { ...model, code: encoded?.code ?? encodeDeck(model) };
  }

  async function deleteDeck(userId: UserId, deckId: DeckId) {
    const [deleted] = await db
      .delete(decks)
      .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, userId)))
      .returning({ id: decks.id });
    if (!deleted) {
      throw new DomainError("not_found", "Deck not found");
    }
  }

  return {
    deckToCode,
    createDeck,
    getAllDecks,
    getDeck,
    updateDeck,
    deleteDeck,
  };
}

export type DecksService = ReturnType<typeof createDecksService>;

export function createDecksRoutes(deps: {
  decks: DecksService;
  profiles: Pick<ProfileRegistry, "get">;
  auth: AuthMiddleware;
}) {
  const { decks: decksService, profiles, auth } = deps;

  return apiFactory
    .createApp()
    .post(
      "/version",
      apiFactory
        .defineHandler({ json: validate(createDeckSchema) })((_c, { json }) =>
          decksService.deckToCode(json),
        )
        .respondWith((c, result) => c.json(result, 201)),
    )
    .post(
      "/filter",
      apiFactory.defineHandler({ json: validate(filterDecksSchema) })(
        async (_c, { json: { profileId, decks: candidates } }) => {
          const profile = profiles.get(profileId);
          return {
            matches: await Promise.all(
              candidates.map((deck) => deckMatchesProfile(deck, profile)),
            ),
          };
        },
      ),
    )
    .post(
      "/",
      apiFactory
        .defineHandler({ json: validate(createDeckSchema) })(
          auth.requireUser,
          async (c, { json }) => {
            const result = await decksService.createDeck(c.var.userId, json);
            return { id: result.id, code: result.code };
          },
        )
        .respondWith((c, result) => c.json(result, 201)),
    )
    .get(
      "/",
      apiFactory.defineHandler({ query: validate(queryDeckSchema) })(
        auth.requireUser,
        (c, { query }) => decksService.getAllDecks(c.var.userId, query),
      ),
    )
    .get(
      "/:deckId",
      apiFactory.defineHandler({ param: validate(deckParamSchema) })(
        auth.requireUser,
        async (c, { param }) => {
          const deck = await decksService.getDeck(c.var.userId, param.deckId);
          if (!deck) {
            throw new DomainError("not_found");
          }
          return deck;
        },
      ),
    )
    .patch(
      "/:deckId",
      apiFactory.defineHandler({
        param: validate(deckParamSchema),
        json: validate(updateDeckSchema),
      })(auth.requireUser, (c, { param, json }) =>
        decksService.updateDeck(c.var.userId, param.deckId, json),
      ),
    )
    .delete(
      "/:deckId",
      apiFactory.defineHandler({ param: validate(deckParamSchema) })(
        auth.requireUser,
        async (c, { param: { deckId } }) => {
          await decksService.deleteDeck(c.var.userId, deckId);
          return { message: `deck ${deckId} deleted` };
        },
      ),
    );
}
