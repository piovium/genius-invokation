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
import { count, desc, eq, getColumns, inArray, sql } from "drizzle-orm";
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
    const [data, [total]] = await Promise.all([
      this.#db
        .select(summaryColumns)
        .from(games)
        .offset(skip)
        .limit(take)
        .orderBy(desc(games.createdAt))
        .then(async (page) => {
          const players = await this.getGamePlayers(
            page.map((game) => game.id),
          );
          return page.map((game) => ({
            ...game,
            players: players.get(game.id) ?? [],
          }));
        }),
      this.#db.select({ count: count() }).from(games),
    ]);
    return { data, count: total!.count };
  }

  async getGame(gameId: number) {
    const [game] = await this.#db
      .select()
      .from(games)
      .where(eq(games.id, gameId))
      .limit(1);
    if (!game) {
      return null;
    }
    const players = await this.getGamePlayers([gameId]);
    return { ...game, players: players.get(game.id) ?? [] };
  }

  async gamesHasUser(
    userId: number,
    { skip = 0, take = 10 }: PaginationDto,
  ): Promise<PaginationResult<PlayerOnGames & { game: SerializableGame }>> {
    const [data, [total]] = await Promise.all([
      this.#db
        .select({ ...getColumns(playersOnGames), game: summaryColumns })
        .from(playersOnGames)
        .innerJoin(games, eq(games.id, playersOnGames.gameId))
        .where(eq(playersOnGames.playerId, userId))
        .offset(skip)
        .limit(take)
        .orderBy(desc(games.createdAt)),
      this.#db
        .select({ count: count() })
        .from(playersOnGames)
        .where(eq(playersOnGames.playerId, userId)),
    ]);
    return { data, count: total!.count };
  }

  async getGamePlayers(ids: number[]) {
    const result = new Map<
      number,
      { player: { kind: "user" | "bot"; id: number }; who: number }[]
    >();
    if (!ids.length) {
      return result;
    }
    const seats = await this.#db
      .select({
        gameId: playersOnGames.gameId,
        who: playersOnGames.who,
        kind: sql<"user" | "bot">`'user'`.as("kind"),
        id: playersOnGames.playerId,
      })
      .from(playersOnGames)
      .where(inArray(playersOnGames.gameId, ids))
      .unionAll(
        this.#db
          .select({
            gameId: botsOnGames.gameId,
            who: botsOnGames.who,
            kind: sql<"user" | "bot">`'bot'`.as("kind"),
            id: botsOnGames.botId,
          })
          .from(botsOnGames)
          .where(inArray(botsOnGames.gameId, ids)),
      )
      .orderBy(playersOnGames.who);
    for (const { gameId, kind, id, who } of seats) {
      const group = result.get(gameId) ?? [];
      group.push({ player: { kind, id }, who });
      result.set(gameId, group);
    }
    return result;
  }
}
