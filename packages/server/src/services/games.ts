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
  botsOnGames,
  games,
  playersOnGames,
  type Game as GameModel,
  type PlayerOnGames,
} from "../db/schema.ts";
import type { PaginationDto, PaginationResult } from "../dto.ts";
import type { Profile } from "../profiles/types.ts";
import type { PlayerIdentity } from "../player.ts";

export interface AddGameOption {
  players: Exclude<PlayerIdentity, { kind: "guest" }>[];
  coreVersion: string;
  gameVersion: string;
  profile: Profile;
  data: string;
  winnerWho: 0 | 1 | null;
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

  async addGame({
    players,
    winnerWho,
    ...data
  }: AddGameOption): Promise<GameModel> {
    const winner = winnerWho === null ? null : players[winnerWho];
    const game = await this.#db.transaction(async (tx) => {
      const [game] = await tx
        .insert(games)
        .values({
          ...data,
          winnerId: winner?.kind === "user" ? winner.id : null,
          winnerBotId: winner?.kind === "bot" ? winner.botId : null,
        })
        .returning();
      const seats = players.map((player, who) => ({
        player,
        who,
        gameId: game!.id,
      }));
      const users = seats.flatMap(({ player, ...seat }) =>
        player.kind === "user" ? [{ ...seat, playerId: player.id }] : [],
      );
      const bots = seats.flatMap(({ player, ...seat }) =>
        player.kind === "bot" ? [{ ...seat, botId: player.botId }] : [],
      );
      if (users.length) {
        await tx.insert(playersOnGames).values(users);
      }
      if (bots.length) {
        await tx.insert(botsOnGames).values(bots);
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
      const players = await getGamePlayers(
        tx,
        data.map((game) => game.id),
      );
      return {
        count: total!.count,
        data: data.map((game) => ({
          ...game,
          players: players.get(game.id) ?? [],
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
      const players = await getGamePlayers(tx, [gameId]);
      return { ...game, players: players.get(game.id) ?? [] };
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

async function getGamePlayers(db: Database, ids: number[]) {
  const result = new Map<
    number,
    { player: { kind: "user" | "bot"; id: number }; who: number }[]
  >();
  if (!ids.length) {
    return result;
  }
  const users = await db
    .select()
    .from(playersOnGames)
    .where(inArray(playersOnGames.gameId, ids));
  const bots = await db
    .select()
    .from(botsOnGames)
    .where(inArray(botsOnGames.gameId, ids));
  const seats = [
    ...users.map(({ playerId, ...seat }) => ({
      ...seat,
      player: { kind: "user" as const, id: playerId },
    })),
    ...bots.map(({ botId, ...seat }) => ({
      ...seat,
      player: { kind: "bot" as const, id: botId },
    })),
  ];
  for (const { gameId, player, who } of seats.sort((a, b) => a.who - b.who)) {
    const group = result.get(gameId) ?? [];
    group.push({ player, who });
    result.set(gameId, group);
  }
  return result;
}
