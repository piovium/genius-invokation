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
import { sValidator } from "@hono/standard-validator";
import { and, count, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AuthMiddleware } from "../auth.ts";
import type { Database } from "../db/client.ts";
import { decks, type Deck as DeckModel } from "../db/schema.ts";
import { DomainError } from "../errors.ts";
import {
  type AppEnv,
  deckIdParam,
  paginationQuery,
  unicodeLength,
  validationHook,
} from "../http.ts";
import type { DeckId, UserId } from "../ids.ts";
import type { ProfileRegistry } from "../profiles/index.ts";
import {
  buildDeckMatchesProfileDbFilter,
  deckMatchesProfile,
  deckSchema,
  encodeDeck,
  verifyDeck,
} from "./verify.ts";

export { deckSchema };

export const createDeckSchema = deckSchema.extend({
  name: unicodeLength(1, 64),
});

export const updateDeckSchema = createDeckSchema.partial();

const queryDeckSchema = paginationQuery.extend({
  profileId: z.string().optional(),
});

const deckParamSchema = z.object({ deckId: deckIdParam });
const filterDecksSchema = z.object({
  profileId: z.string(),
  decks: z.array(deckSchema),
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
    deck: z.infer<typeof createDeckSchema>,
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
    { skip = 0, take = 100, profileId }: z.infer<typeof queryDeckSchema>,
  ) {
    const where = and(
      eq(decks.ownerUserId, userId),
      typeof profileId === "undefined"
        ? undefined
        : buildDeckMatchesProfileDbFilter(profiles.get(profileId)),
    );
    const [models, total] = await db.transaction((tx) =>
      Promise.all([
        tx
          .select()
          .from(decks)
          .where(where)
          .offset(skip)
          .limit(take)
          .orderBy(desc(decks.updatedAt)),
        tx.select({ count: count() }).from(decks).where(where),
      ]),
    );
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
    patch: z.infer<typeof updateDeckSchema>,
  ) {
    if (Boolean(patch.characters) !== Boolean(patch.cards)) {
      throw new DomainError(
        "bad_request",
        "characters and cards must be provided together",
      );
    }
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
        updatedAt: new Date(),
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

  return new Hono<AppEnv>()
    .post(
      "/version",
      sValidator("json", createDeckSchema, validationHook),
      async (c) => c.json(await decksService.deckToCode(c.req.valid("json")), 201),
    )
    .post(
      "/filter",
      sValidator("json", filterDecksSchema, validationHook),
      async (c) => {
        const { profileId, decks: candidates } = c.req.valid("json");
        const profile = profiles.get(profileId);
        return c.json({
          matches: await Promise.all(
            candidates.map((deck) => deckMatchesProfile(deck, profile)),
          ),
        });
      },
    )
    .use(auth.requireUser)
    .post("/", sValidator("json", createDeckSchema, validationHook), async (c) => {
      const result = await decksService.createDeck(
        c.var.userId,
        c.req.valid("json"),
      );
      return c.json({ id: result.id, code: result.code }, 201);
    })
    .get("/", sValidator("query", queryDeckSchema, validationHook), async (c) =>
      c.json(await decksService.getAllDecks(c.var.userId, c.req.valid("query"))),
    )
    .get(
      "/:deckId",
      sValidator("param", deckParamSchema, validationHook),
      async (c) => {
        const deck = await decksService.getDeck(
          c.var.userId,
          c.req.valid("param").deckId,
        );
        if (!deck) {
          throw new DomainError("not_found");
        }
        return c.json(deck);
      },
    )
    .patch(
      "/:deckId",
      sValidator("param", deckParamSchema, validationHook),
      sValidator("json", updateDeckSchema, validationHook),
      async (c) =>
        c.json(
          await decksService.updateDeck(
            c.var.userId,
            c.req.valid("param").deckId,
            c.req.valid("json"),
          ),
        ),
    )
    .delete(
      "/:deckId",
      sValidator("param", deckParamSchema, validationHook),
      async (c) => {
        const { deckId } = c.req.valid("param");
        await decksService.deleteDeck(c.var.userId, deckId);
        return c.json({ message: `deck ${deckId} deleted` });
      },
    );
}
