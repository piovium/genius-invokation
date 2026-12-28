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

import type { Database, DbService } from "./db.ts";
import type { MetricsService } from "./metrics.ts";
import { count, desc, eq, getColumns, inArray } from "drizzle-orm";
import {
  games,
  playersOnGames,
  type Game as GameModel,
  type PlayerOnGames,
} from "../db/schema.ts";
import type { PaginationDto, PaginationResult } from "../dto.ts";
import type { Profile } from "../profiles/types.ts";

export interface AddGameOption {
  playerIds: number[];
  coreVersion: string;
  gameVersion: string;
  profile: Profile;
  data: string;
  winnerId: number | null;
}
type SerializableGame = Omit<GameModel, "data" | "profile">;
const {
  data: logData,
  profile: profileData,
  ...summaryColumns
} = getColumns(games);

interface GamesDeps {
  db: DbService;
  metrics: MetricsService;
}

export class GamesService implements AsyncDisposable {
  readonly #db: Database;
  private readonly deps: GamesDeps;

  private constructor(deps: GamesDeps) {
    this.deps = deps;
    this.#db = deps.db.db;
  }

  static async create(deps: GamesDeps) {
    return new GamesService(deps);
  }

  async [Symbol.asyncDispose]() {}

  async addGame({ playerIds, ...data }: AddGameOption): Promise<GameModel> {
    const game = await this.#db.transaction(async (tx) => {
      const [game] = await tx.insert(games).values(data).returning();
      if (playerIds.length) {
        await tx.insert(playersOnGames).values(
          playerIds.map((playerId, who) => ({
            playerId,
            who,
            gameId: game!.id,
          })),
        );
      }
      return game!;
    });
    this.deps.metrics.incrementStoredGames();
    return game;
  }

  async getAllGames({
    skip = 0,
    take = 10,
  }: PaginationDto): Promise<PaginationResult<SerializableGame>> {
    return this.#db.transaction(async (tx) => {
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
      return {
        count: total!.count,
        data: data.map((game) => ({
          ...game,
          players: players
            .filter((p) => p.gameId === game.id)
            .map((p) => ({ player: { id: p.playerId }, who: p.who })),
        })),
      };
    });
  }

  async getGame(gameId: number) {
    return this.#db.transaction(async (tx) => {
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
  }

  async gamesHasUser(
    userId: number,
    { skip = 0, take = 10 }: PaginationDto,
  ): Promise<PaginationResult<PlayerOnGames & { game: SerializableGame }>> {
    return this.#db.transaction(async (tx) => {
      const data = await tx
        .select({ ...getColumns(playersOnGames), game: summaryColumns })
        .from(playersOnGames)
        .innerJoin(games, eq(games.id, playersOnGames.gameId))
        .where(eq(playersOnGames.playerId, userId))
        .offset(skip)
        .limit(take)
        .orderBy(desc(games.createdAt));
      const [total] = await tx
        .select({ count: count() })
        .from(playersOnGames)
        .where(eq(playersOnGames.playerId, userId));
      return { data, count: total!.count };
    });
  }
}
