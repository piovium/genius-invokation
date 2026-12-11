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
import type { Database } from "../infra/db/client.ts";
import { games, playersOnGames } from "../infra/db/schema.ts";
import {
  apiFactory,
  gameIdParam,
  type PaginationQuery,
  paginationQuery,
  validate,
} from "../infra/http.ts";
import type { GameId, UserId } from "../infra/ids.ts";
import type { Profile } from "./profiles/types.ts";

export interface AddGameOption {
  playerIds: UserId[];
  coreVersion: string;
  gameVersion: string;
  profile: Profile;
  data: string;
  winnerId: UserId | null;
}

const { data: _data, profile: _profile, ...summaryColumns } = getColumns(games);
const gameParamSchema = type({ gameId: gameIdParam });

export function createGamesService(deps: { db: Database }) {
  const { db } = deps;

  async function addGame({ playerIds, ...data }: AddGameOption) {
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

  async function getAllGames({ skip = 0, take = 10 }: PaginationQuery) {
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

  async function getGame(gameId: GameId) {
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
    userId: UserId,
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

  return { addGame, getAllGames, getGame, getGamesForUser };
}

export type GamesService = ReturnType<typeof createGamesService>;

export function createGamesRoutes(deps: {
  games: GamesService;
  auth: AuthMiddleware;
}) {
  const { games: gamesService, auth } = deps;

  return apiFactory
    .createApp()
    .get(
      "/",
      apiFactory.defineHandler({ query: validate(paginationQuery) })(
        auth.requireUser,
        (_c, { query }) => gamesService.getAllGames(query),
      ),
    )
    .get(
      "/mine",
      apiFactory.defineHandler({ query: validate(paginationQuery) })(
        auth.requireUser,
        (c, { query }) => gamesService.getGamesForUser(c.var.userId, query),
      ),
    )
    .get(
      "/:gameId",
      apiFactory
        .defineHandler({ param: validate(gameParamSchema) })(
          auth.requireUser,
          (_c, { param }) => gamesService.getGame(param.gameId),
        )
        .respondWith((c, game) => c.json(game)),
    );
}
