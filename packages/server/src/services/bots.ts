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

import { randomBytes, scrypt, type BinaryLike } from "node:crypto";
import { and, count, eq, isNull } from "drizzle-orm";
import { bots } from "../db/schema.ts";
import type { CreateBotDto, PaginationDto, UpdateBotDto } from "../dto.ts";
import { NotFoundException } from "../errors.ts";
import type { Database, DbService } from "./db.ts";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { promisify } from "node:util";

const BOT_PUBLIC_FIELDS = {
  id: bots.id,
  name: bots.name,
  description: bots.description,
};

const scryptAsync = promisify<BinaryLike, BinaryLike, number, Buffer>(scrypt);

async function generateKey() {
  const apiKey = `sk-pio-${randomBytes(32).toString("base64url")}`;
  const salt = randomBytes(16).toString("hex");
  const derived = await scryptAsync(apiKey, salt, 64);
  return { apiKey, digest: `${salt}:${derived.toString("hex")}` };
}

export class BotsService implements AsyncDisposable {
  readonly #db: Database;

  private constructor(db: Database) {
    this.#db = db;
  }

  static async create({ db }: { db: DbService }) {
    return new BotsService(db.db);
  }

  async [Symbol.asyncDispose]() {}

  async createBot(ownerId: number, { name, description }: CreateBotDto) {
    const { apiKey, digest } = await generateKey();
    const [bot] = await this.#db
      .insert(bots)
      .values({ ownerId, name, description, apiKey: digest })
      .returning(BOT_PUBLIC_FIELDS);
    return { ...bot, apiKey };
  }

  async listOwnedBots(ownerId: number, { skip = 0, take = 10 }: PaginationDto) {
    const where = and(eq(bots.ownerId, ownerId), isNull(bots.revokedAt));
    return this.#db.transaction(async (tx) => {
      const data = await tx
        .select(BOT_PUBLIC_FIELDS)
        .from(bots)
        .where(where)
        .orderBy(bots.id)
        .offset(skip)
        .limit(take);
      const [total] = await tx
        .select({ count: count() })
        .from(bots)
        .where(where);
      return { count: total!.count, data };
    });
  }

  async updateBot(
    ownerId: number,
    id: number,
    { name, description }: UpdateBotDto,
  ) {
    return this.updateOwnedBot(ownerId, id, { name, description });
  }

  async rotateKey(ownerId: number, id: number) {
    const { apiKey, digest } = await generateKey();
    await this.updateOwnedBot(ownerId, id, { apiKey: digest });
    return { apiKey };
  }

  async revokeBot(ownerId: number, id: number) {
    await this.updateOwnedBot(ownerId, id, {
      revokedAt: new Date(),
      apiKey: null,
    });
  }

  private async updateOwnedBot(
    ownerId: number,
    id: number,
    changes: PgUpdateSetSource<typeof bots>,
  ) {
    const active = and(eq(bots.id, id), isNull(bots.revokedAt));
    const owned = and(active, eq(bots.ownerId, ownerId));
    const [bot] = Object.values(changes).some(
      (value) => typeof value !== "undefined",
    )
      ? await this.#db
          .update(bots)
          .set(changes)
          .where(owned)
          .returning(BOT_PUBLIC_FIELDS)
      : await this.#db.select(BOT_PUBLIC_FIELDS).from(bots).where(owned);
    if (bot) {
      return bot;
    }
    throw new NotFoundException();
  }
}
