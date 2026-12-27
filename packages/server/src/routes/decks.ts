// Copyright (C) 2024-2025 Guyutongxue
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

import { Hono } from "hono";
import { NotFoundException } from "../errors";
import { type } from "arktype";
import type { Session } from "./session";
import type { Services } from "../services/index";
import { IntParam, sValidator } from "./validation";
import { CreateDeckDto, QueryDeckDto, UpdateDeckDto, DeckDto } from "../dto";

const DeckParam = type({ deckId: IntParam });
const BatchDeleteDecksDto = type({ ids: "(number.integer > 0)[] >= 1" });
const FilterDecksDto = type({
  profileId: "string",
  decks: DeckDto.array().atMostLength(100),
});

export function createDecksRoutes(
  { decks }: Pick<Services, "decks">,
  session: Session,
) {
  return new Hono()
    .post("/version", sValidator("json", CreateDeckDto), async (c) =>
      c.json(await decks.deckToCode(c.req.valid("json")), 201),
    )
    .post("/filter", sValidator("json", FilterDecksDto), async (c) => {
      const { profileId, decks: candidates } = c.req.valid("json");
      return c.json({
        matches: await decks.filterByProfile(profileId, candidates),
      });
    })
    .use(session.requireUser)
    .post("/", sValidator("json", CreateDeckDto), async (c) => {
      const userId = await session.getUserId(c);
      const result = await decks.createDeck(userId!, c.req.valid("json"));
      return c.json({ id: result.id, code: result.code }, 201);
    })
    .get("/", sValidator("query", QueryDeckDto), async (c) => {
      const userId = await session.getUserId(c);
      return c.json(await decks.getAllDecks(userId!, c.req.valid("query")));
    })
    .get("/:deckId", sValidator("param", DeckParam), async (c) => {
      const userId = await session.getUserId(c);
      const { deckId } = c.req.valid("param");
      const deck = await decks.getDeck(userId!, deckId);
      if (deck === null) {
        throw new NotFoundException();
      }
      return c.json(deck);
    })
    .patch(
      "/:deckId",
      sValidator("param", DeckParam),
      sValidator("json", UpdateDeckDto),
      async (c) => {
        const userId = await session.getUserId(c);
        const { deckId } = c.req.valid("param");
        return c.json(
          await decks.updateDeck(userId!, deckId, c.req.valid("json")),
        );
      },
    )
    .post(
      "/batch-delete",
      sValidator("json", BatchDeleteDecksDto),
      async (c) => {
        const userId = await session.getUserId(c);
        await decks.deleteDecks(userId!, c.req.valid("json").ids);
        return c.body(null, 204);
      },
    )
    .delete("/:deckId", sValidator("param", DeckParam), async (c) => {
      const userId = await session.getUserId(c);
      const { deckId } = c.req.valid("param");
      await decks.deleteDecks(userId!, [deckId]);
      return c.json({ message: `deck ${deckId} deleted` });
    });
}
