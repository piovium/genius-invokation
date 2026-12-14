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

import { count, desc, eq, getColumns, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { type } from "arktype";
import type { Auth } from "./auth.ts";
import type { Database } from "./db/client.ts";
import { games, playersOnGames } from "./db/schema.ts";
import type { Profile } from "./profiles/types.ts";
import { paginationSchema, validate } from "./http.ts";

interface RecordGameOption {
  playerIds: number[];
  coreVersion: string;
  gameVersion: string;
  profile: Profile;
  data: string;
  winnerId: number | null;
}

const {
  data: _logData,
  profile: _profileData,
  ...summaryColumns
} = getColumns(games);

const gameIdParamSchema = type({ gameId: "string.integer.parse" });

export async function recordGame(
  db: Database,
  { playerIds, ...data }: RecordGameOption,
) {
  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(games)
      .values(data)
      .returning({ id: games.id });
    if (playerIds.length) {
      await tx.insert(playersOnGames).values(
        playerIds.map((playerId, who) => ({
          playerId,
          who,
          gameId: inserted!.id,
        })),
      );
    }
    return inserted!;
  });
}

export function createGamesRoutes(deps: { db: Database; auth: Auth }) {
  return new Hono()
    .use(deps.auth.requireUser)
    .get("/", validate("query", paginationSchema), async (c) => {
      const { skip = 0, take = 10 } = c.req.valid("query");
      const result = await deps.db.transaction(async (tx) => {
        const data = await tx
          .select(summaryColumns)
          .from(games)
          .offset(skip)
          .limit(take)
          .orderBy(desc(games.createdAt));
        const [total] = await tx.select({ count: count() }).from(games);
        const players = data.length
          ? await tx
              .select()
              .from(playersOnGames)
              .where(
                inArray(
                  playersOnGames.gameId,
                  data.map((g) => g.id),
                ),
              )
          : [];
        const playersByGameId = Object.groupBy(players, (p) => p.gameId);
        return {
          count: total!.count,
          data: data.map((game) => ({
            ...game,
            players: (playersByGameId[game.id] ?? []).map((p) => ({
              player: { id: p.playerId },
              who: p.who,
            })),
          })),
        };
      });
      return c.json(result);
    })
    .get("/mine", validate("query", paginationSchema), async (c) => {
      const { skip = 0, take = 10 } = c.req.valid("query");
      const result = await deps.db.transaction(async (tx) => {
        const data = await tx
          .select({ ...getColumns(playersOnGames), game: summaryColumns })
          .from(playersOnGames)
          .innerJoin(games, eq(games.id, playersOnGames.gameId))
          .where(eq(playersOnGames.playerId, c.var.userId))
          .offset(skip)
          .limit(take)
          .orderBy(desc(games.createdAt));
        const [total] = await tx
          .select({ count: count() })
          .from(playersOnGames)
          .where(eq(playersOnGames.playerId, c.var.userId));
        return { data, count: total!.count };
      });
      return c.json(result);
    })
    .get("/:gameId", validate("param", gameIdParamSchema), async (c) => {
      const { gameId } = c.req.valid("param");
      const result = await deps.db.transaction(async (tx) => {
        const [game] = await tx
          .select()
          .from(games)
          .where(eq(games.id, gameId))
          .limit(1);
        if (!game) {
          return null;
        }
        const players = await tx
          .select({
            player: { id: playersOnGames.playerId },
            who: playersOnGames.who,
          })
          .from(playersOnGames)
          .where(eq(playersOnGames.gameId, gameId));
        return { ...game, players };
      });
      return c.json(result);
    });
}
