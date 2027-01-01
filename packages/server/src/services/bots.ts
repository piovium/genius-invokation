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

import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { bots } from "../db/schema.ts";
import type { CreateBotDto, UpdateBotDto } from "../dto.ts";
import { ForbiddenException, NotFoundException } from "../errors.ts";
import type { Database, DbService } from "./db.ts";

const botInfo = { id: bots.id, name: bots.name, description: bots.description };

function generateKey() {
  const apiKey = `sk-pio-${randomBytes(32).toString("base64url")}`;
  return { apiKey, digest: createHash("sha256").update(apiKey).digest("hex") };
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
    const { apiKey, digest } = generateKey();
    const [bot] = await this.#db
      .insert(bots)
      .values({ ownerId, name, description, apiKey: digest })
      .returning(botInfo);
    return { ...bot, apiKey };
  }

  async listBots(ownerId: number) {
    return this.#db
      .select(botInfo)
      .from(bots)
      .where(and(eq(bots.ownerId, ownerId), isNull(bots.revokedAt)))
      .orderBy(bots.id);
  }

  async updateBot(
    ownerId: number,
    id: number,
    { name, description }: UpdateBotDto,
  ) {
    return this.updateOwnedBot(ownerId, id, { name, description });
  }

  async rotateKey(ownerId: number, id: number) {
    const { apiKey, digest } = generateKey();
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
    changes: UpdateBotDto & { apiKey?: string | null; revokedAt?: Date },
  ) {
    const active = and(eq(bots.id, id), isNull(bots.revokedAt));
    const owned = and(active, eq(bots.ownerId, ownerId));
    const [bot] = Object.values(changes).some(
      (value) => typeof value !== "undefined",
    )
      ? await this.#db.update(bots).set(changes).where(owned).returning(botInfo)
      : await this.#db.select(botInfo).from(bots).where(owned);
    if (bot) {
      return bot;
    }
    const [existing] = await this.#db
      .select({ id: bots.id })
      .from(bots)
      .where(active);
    if (existing) {
      throw new ForbiddenException();
    }
    throw new NotFoundException();
  }
}
