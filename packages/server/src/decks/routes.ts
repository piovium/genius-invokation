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
import { Hono } from "hono";
import { z } from "zod";
import type { Auth } from "../auth.ts";
import type { Database } from "../db/client.ts";
import { decks, type Deck as DeckModel } from "../db/schema.ts";
import { httpError } from "../errors.ts";
import type { ProfileRegistry } from "../profiles/registry.ts";
import {
  intParam,
  paginationSchema,
  unicodeLength,
  validate,
} from "../validation.ts";
import {
  ASSETS_MANAGER,
  buildDeckMatchesProfileDbFilter,
  deckMatchesProfile,
  verifyDeck,
} from "./verification.ts";

export const deckSchema = z.object({
  characters: z.array(z.number().int().positive()).length(3),
  cards: z.array(z.number().int().positive()).length(30),
});

const createDeckSchema = deckSchema.extend({
  name: unicodeLength(1, 64),
});

const updateDeckSchema = createDeckSchema.partial();

const queryDecksSchema = paginationSchema.extend({
  profileId: z.string().optional(),
});

const deckParamSchema = z.object({ deckId: intParam });

const filterDecksSchema = z.object({
  profileId: z.string(),
  decks: z.array(deckSchema),
});

export interface DeckWithCode extends DeckModel {
  code: string;
}

export async function getUserDeck(
  db: Database,
  userId: number,
  deckId: number,
): Promise<DeckWithCode | null> {
  const [model] = await db
    .select()
    .from(decks)
    .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, userId)))
    .limit(1);
  return model ? { ...model, code: ASSETS_MANAGER.encode(model) } : null;
}

async function encodeVerifiedDeck(deck: Deck) {
  try {
    const sinceVersion = await verifyDeck(deck);
    return {
      ...deck,
      code: ASSETS_MANAGER.encode(deck),
      requiredVersion: VERSIONS.indexOf(sinceVersion),
    };
  } catch (error) {
    if (error instanceof Error) {
      throw httpError(400, error.message);
    }
    throw error;
  }
}

export function createDecksRoutes(deps: {
  db: Database;
  auth: Auth;
  profiles: ProfileRegistry;
}) {
  return new Hono()
    .post("/version", validate("json", createDeckSchema), async (c) =>
      c.json(await encodeVerifiedDeck(c.req.valid("json")), 201),
    )
    .post("/filter", validate("json", filterDecksSchema), async (c) => {
      const { profileId, decks: candidates } = c.req.valid("json");
      const profile = deps.profiles.get(profileId);
      return c.json({
        matches: await Promise.all(
          candidates.map((deck) => deckMatchesProfile(deck, profile)),
        ),
      });
    })
    .use(deps.auth.requireUser)
    .post("/", validate("json", createDeckSchema), async (c) => {
      const deck = c.req.valid("json");
      const { code, requiredVersion } = await encodeVerifiedDeck(deck);
      const [model] = await deps.db
        .insert(decks)
        .values({
          name: deck.name,
          characters: deck.characters,
          cards: deck.cards,
          ownerUserId: c.var.userId,
          requiredVersion,
        })
        .returning();
      return c.json({ id: model!.id, code }, 201);
    })
    .get("/", validate("query", queryDecksSchema), async (c) => {
      const { skip = 0, take = 100, profileId } = c.req.valid("query");
      const where = and(
        eq(decks.ownerUserId, c.var.userId),
        typeof profileId === "undefined"
          ? undefined
          : buildDeckMatchesProfileDbFilter(deps.profiles.get(profileId)),
      );
      const [models, total] = await deps.db.transaction(async (tx) =>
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
      return c.json({
        data: models.map((model) => ({
          ...model,
          code: ASSETS_MANAGER.encode(model),
        })),
        count: total[0]!.count,
      });
    })
    .get("/:deckId", validate("param", deckParamSchema), async (c) => {
      const deck = await getUserDeck(
        deps.db,
        c.var.userId,
        c.req.valid("param").deckId,
      );
      if (deck === null) {
        throw httpError(404);
      }
      return c.json(deck);
    })
    .patch(
      "/:deckId",
      validate("param", deckParamSchema),
      validate("json", updateDeckSchema),
      async (c) => {
        const deck = c.req.valid("json");
        if (Boolean(deck.characters) !== Boolean(deck.cards)) {
          throw httpError(
            400,
            "characters and cards must be provided together",
          );
        }
        const { code, requiredVersion } =
          deck.characters && deck.cards
            ? await encodeVerifiedDeck({
                characters: deck.characters,
                cards: deck.cards,
              })
            : {};
        const [model] = await deps.db
          .update(decks)
          .set({
            name: deck.name,
            characters: deck.characters,
            cards: deck.cards,
            requiredVersion,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(decks.id, c.req.valid("param").deckId),
              eq(decks.ownerUserId, c.var.userId),
            ),
          )
          .returning();
        if (!model) {
          throw httpError(404, "Deck not found");
        }
        return c.json({
          ...model,
          code: code ?? ASSETS_MANAGER.encode(model),
        });
      },
    )
    .delete("/:deckId", validate("param", deckParamSchema), async (c) => {
      const { deckId } = c.req.valid("param");
      const [model] = await deps.db
        .delete(decks)
        .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, c.var.userId)))
        .returning({ id: decks.id });
      if (!model) {
        throw httpError(404, "Deck not found");
      }
      return c.json({ message: `deck ${deckId} deleted` });
    });
}
