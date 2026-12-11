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
import type { Database } from "../db.ts";
import {
  apiFactory,
  DomainError,
  intParam,
  pgIdParam,
  unicodeLength,
  validate,
} from "../http.ts";
import type { ProfileRegistry } from "../profiles/index.ts";
import { type Deck as DeckModel, decks } from "../schema.ts";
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
      return ctx.reject({ message: "At least one field must be provided" });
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
const deckParamSchema = type({ deckId: pgIdParam });
const filterDecksSchema = type({
  profileId: "string",
  decks: deckSchema.array(),
});

export interface DeckWithDeckModel extends DeckModel {
  code: string;
}

async function deckToCode<T extends Deck>(deck: T) {
  const sinceVersion = await verifyDeck(deck);
  return {
    ...deck,
    code: encodeDeck(deck),
    requiredVersion: VERSIONS.indexOf(sinceVersion),
  };
}

export async function getDeck(
  db: Database,
  userId: number,
  deckId: number,
): Promise<DeckWithDeckModel | null> {
  const [model] = await db
    .select()
    .from(decks)
    .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, userId)))
    .limit(1);
  return model ? { ...model, code: encodeDeck(model) } : null;
}

export function createDecksRoutes(deps: {
  db: Database;
  profiles: Pick<ProfileRegistry, "get">;
  auth: AuthMiddleware;
}) {
  const { db, profiles, auth } = deps;

  return apiFactory
    .createApp()
    .post(
      "/version",
      apiFactory
        .defineHandler({ json: validate(createDeckSchema) })((_c, { json }) =>
          deckToCode(json),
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
            const { code, requiredVersion } = await deckToCode(json);
            const [model] = await db
              .insert(decks)
              .values({
                name: json.name,
                characters: json.characters,
                cards: json.cards,
                ownerUserId: c.var.userId,
                requiredVersion,
              })
              .returning();
            return { id: model!.id, code };
          },
        )
        .respondWith((c, result) => c.json(result, 201)),
    )
    .get(
      "/",
      apiFactory.defineHandler({ query: validate(queryDeckSchema) })(
        auth.requireUser,
        async (c, { query: { skip = 0, take = 100, profileId } }) => {
          const where = and(
            eq(decks.ownerUserId, c.var.userId),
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
        },
      ),
    )
    .get(
      "/:deckId",
      apiFactory.defineHandler({ param: validate(deckParamSchema) })(
        auth.requireUser,
        async (c, { param }) => {
          const deck = await getDeck(db, c.var.userId, param.deckId);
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
      })(auth.requireUser, async (c, { param, json }) => {
        const encoded =
          json.characters && json.cards
            ? await deckToCode({
                characters: json.characters,
                cards: json.cards,
              })
            : undefined;
        const [model] = await db
          .update(decks)
          .set({
            name: json.name,
            characters: json.characters,
            cards: json.cards,
            requiredVersion: encoded?.requiredVersion,
          })
          .where(and(eq(decks.id, param.deckId), eq(decks.ownerUserId, c.var.userId)))
          .returning();
        if (!model) {
          throw new DomainError("not_found", "Deck not found");
        }
        return { ...model, code: encoded?.code ?? encodeDeck(model) };
      }),
    )
    .delete(
      "/:deckId",
      apiFactory.defineHandler({ param: validate(deckParamSchema) })(
        auth.requireUser,
        async (c, { param: { deckId } }) => {
          const [deleted] = await db
            .delete(decks)
            .where(and(eq(decks.id, deckId), eq(decks.ownerUserId, c.var.userId)))
            .returning({ id: decks.id });
          if (!deleted) {
            throw new DomainError("not_found", "Deck not found");
          }
          return { message: `deck ${deckId} deleted` };
        },
      ),
    );
}
