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

import { sValidator } from "@hono/standard-validator";
import { count, desc, eq, getColumns, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AuthMiddleware } from "./auth";
import type { Database } from "./db/client";
import {
  games,
  playersOnGames,
  type Game as GameModel,
  type PlayerOnGames,
} from "./db/schema";
import {
  type AppEnv,
  gameIdParam,
  type PaginationQuery,
  paginationQuery,
  type PaginationResult,
  validationHook,
} from "./http";
import type { GameId, UserId } from "./ids";
import type { MetricsCollector } from "./metrics";
import type { Profile } from "./profiles/types";

export interface AddGameOption {
  playerIds: UserId[];
  coreVersion: string;
  gameVersion: string;
  profile: Profile;
  data: string;
  winnerId: UserId | null;
}

type SerializableGame = Omit<GameModel, "data" | "profile">;

const { data: _data, profile: _profile, ...summaryColumns } = getColumns(games);
const gameParamSchema = z.object({ gameId: gameIdParam });

export function createGamesService(deps: {
  db: Database;
  metrics: Pick<MetricsCollector, "incrementStoredGames">;
}) {
  const { db, metrics } = deps;

  async function addGame({
    playerIds,
    ...data
  }: AddGameOption): Promise<GameModel> {
    const game = await db.transaction(async (tx) => {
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
    metrics.incrementStoredGames();
    return game;
  }

  function getAllGames({ skip = 0, take = 10 }: PaginationQuery) {
    return db.transaction(async (tx) => {
      const [data, total] = await Promise.all([
        tx
          .select(summaryColumns)
          .from(games)
          .offset(skip)
          .limit(take)
          .orderBy(desc(games.createdAt)),
        tx.select({ count: count() }).from(games),
      ]);
      const players =
        data.length > 0
          ? await tx
              .select()
              .from(playersOnGames)
              .where(
                inArray(
                  playersOnGames.gameId,
                  data.map((game) => game.id),
                ),
              )
          : [];
      return {
        count: total[0]!.count,
        data: data.map((game) => ({
          ...game,
          players: players
            .filter((player) => player.gameId === game.id)
            .map((player) => ({
              player: { id: player.playerId },
              who: player.who,
            })),
        })),
      };
    });
  }

  async function getGame(gameId: GameId) {
    const [game] = await db
      .select()
      .from(games)
      .where(eq(games.id, gameId))
      .limit(1);
    if (!game) {
      return null;
    }
    const players = await db
      .select({
        player: { id: playersOnGames.playerId },
        who: playersOnGames.who,
      })
      .from(playersOnGames)
      .where(eq(playersOnGames.gameId, gameId));
    return { ...game, players };
  }

  async function getGamesForUser(
    userId: UserId,
    { skip = 0, take = 10 }: PaginationQuery,
  ): Promise<PaginationResult<PlayerOnGames & { game: SerializableGame }>> {
    return db.transaction(async (tx) => {
      const [data, total] = await Promise.all([
        tx
          .select({ ...getColumns(playersOnGames), game: summaryColumns })
          .from(playersOnGames)
          .innerJoin(games, eq(games.id, playersOnGames.gameId))
          .where(eq(playersOnGames.playerId, userId))
          .offset(skip)
          .limit(take)
          .orderBy(desc(games.createdAt)),
        tx
          .select({ count: count() })
          .from(playersOnGames)
          .where(eq(playersOnGames.playerId, userId)),
      ]);
      return { data, count: total[0]!.count };
    });
  }

  return { addGame, getAllGames, getGame, getGamesForUser };
}

export type GamesService = ReturnType<typeof createGamesService>;

export function createGamesRoutes(deps: {
  games: GamesService;
  auth: AuthMiddleware;
}) {
  const { games: gamesService, auth } = deps;

  return new Hono<AppEnv>()
    .use(auth.requireUser)
    .get("/", sValidator("query", paginationQuery, validationHook), async (c) =>
      c.json(await gamesService.getAllGames(c.req.valid("query"))),
    )
    .get(
      "/mine",
      sValidator("query", paginationQuery, validationHook),
      async (c) =>
        c.json(
          await gamesService.getGamesForUser(c.var.userId, c.req.valid("query")),
        ),
    )
    .get(
      "/:gameId",
      sValidator("param", gameParamSchema, validationHook),
      async (c) =>
        c.json(await gamesService.getGame(c.req.valid("param").gameId)),
    );
}
