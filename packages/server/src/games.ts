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
import { type } from "arktype";
import type { AuthMiddleware } from "./auth.ts";
import type { Database } from "./db.ts";
import {
  apiFactory,
  type PaginationQuery,
  paginationQuery,
  pgIdParam,
  validate,
} from "./http.ts";
import type { Profile } from "./profiles/schema.ts";
import { games, playersOnGames } from "./schema.ts";

export interface AddGameOption {
  playerIds: number[];
  coreVersion: string;
  gameVersion: string;
  profile: Profile;
  data: string;
  winnerId: number | null;
}

const { data: _data, profile: _profile, ...summaryColumns } = getColumns(games);
const gameParamSchema = type({ gameId: pgIdParam });

export async function addGame(
  db: Database,
  { playerIds, ...data }: AddGameOption,
) {
  return db.transaction(async (tx) => {
    const [inserted] = await tx.insert(games).values(data).returning();
    if (playerIds.length > 0) {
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

async function getAllGames(db: Database, { skip = 0, take = 10 }: PaginationQuery) {
  const [data, total] = await Promise.all([
    db
      .select(summaryColumns)
      .from(games)
      .offset(skip)
      .limit(take)
      .orderBy(desc(games.createdAt), desc(games.id)),
    db.select({ count: count() }).from(games),
  ]);
  const players =
    data.length > 0
      ? await db
          .select()
          .from(playersOnGames)
          .where(
            inArray(
              playersOnGames.gameId,
              data.map((game) => game.id),
            ),
          )
      : [];
  const playersByGame = Map.groupBy(players, (player) => player.gameId);
  return {
    count: total[0]!.count,
    data: data.map((game) => ({
      ...game,
      players: (playersByGame.get(game.id) ?? []).map((player) => ({
        player: { id: player.playerId },
        who: player.who,
      })),
    })),
  };
}

async function getGame(db: Database, gameId: number) {
  const [[game], players] = await Promise.all([
    db.select().from(games).where(eq(games.id, gameId)).limit(1),
    db
      .select({
        player: { id: playersOnGames.playerId },
        who: playersOnGames.who,
      })
      .from(playersOnGames)
      .where(eq(playersOnGames.gameId, gameId)),
  ]);
  return game ? { ...game, players } : null;
}

async function getGamesForUser(
  db: Database,
  userId: number,
  { skip = 0, take = 10 }: PaginationQuery,
) {
  const [data, total] = await Promise.all([
    db
      .select({ ...getColumns(playersOnGames), game: summaryColumns })
      .from(playersOnGames)
      .innerJoin(games, eq(games.id, playersOnGames.gameId))
      .where(eq(playersOnGames.playerId, userId))
      .offset(skip)
      .limit(take)
      .orderBy(desc(games.createdAt), desc(games.id)),
    db
      .select({ count: count() })
      .from(playersOnGames)
      .where(eq(playersOnGames.playerId, userId)),
  ]);
  return { data, count: total[0]!.count };
}

export function createGamesRoutes(deps: {
  db: Database;
  auth: AuthMiddleware;
}) {
  const { db, auth } = deps;

  return apiFactory
    .createApp()
    .get(
      "/",
      apiFactory.defineHandler({ query: validate(paginationQuery) })(
        auth.requireUser,
        (_c, { query }) => getAllGames(db, query),
      ),
    )
    .get(
      "/mine",
      apiFactory.defineHandler({ query: validate(paginationQuery) })(
        auth.requireUser,
        (c, { query }) => getGamesForUser(db, c.var.userId, query),
      ),
    )
    .get(
      "/:gameId",
      apiFactory
        .defineHandler({ param: validate(gameParamSchema) })(
          auth.requireUser,
          (_c, { param }) => getGame(db, param.gameId),
        )
        .respondWith((c, game) => c.json(game)),
    );
}
