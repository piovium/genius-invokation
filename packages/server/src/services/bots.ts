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

import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type BinaryLike,
} from "node:crypto";
import { promisify } from "node:util";
import { staticDecode } from "@gi-tcg/assets-manager";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { createMiddleware } from "hono/factory";
import type { AllUnionFields } from "type-fest";
import { bots } from "../db/schema.ts";
import {
  BotConfig,
  BotVariantConfig,
  BotPresetDeckConfig,
  type CreateBotDto,
  type PollBotDto,
  type QueryBotsDto,
  type UpdateBotDto,
} from "../dto.ts";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from "../errors.ts";
import type { Database, DbService } from "./db.ts";
import type { DecksService } from "./decks.ts";
import type { ProfilesService } from "./profiles.ts";

interface BotsDeps {
  db: DbService;
  profiles: ProfilesService;
  decks: DecksService;
}

interface ActiveBot {
  config: BotConfig;
  configHash: string;
  presetsForProfile: (profileId: string) => Promise<BotPresetDeckConfig[]>;
  assignable: boolean;
  expiry: NodeJS.Timeout;
  finishPoll?: (error?: Error) => void;
}

export interface Assignment {
  // cuid
  id: string;
  configHash: string;
  roomId: number;
  profileId: string;
  variantId: string;
  deck: { kind: "preset"; presetId: string } | { kind: "custom"; code: string };
  expiresAt: string;
}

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

const BOT_CONFIG_DEEP_PROPS = new Set([
  ...BotConfig.in.props,
  ...BotVariantConfig.in.props,
  ...BotPresetDeckConfig.in.props,
])
  .values()
  .map((prop) => prop.key)
  .toArray();
// 固定 property 顺序，避免影响 hash
function computeConfigHash(config: BotConfig) {
  return createHash("sha256")
    .update(JSON.stringify(config, BOT_CONFIG_DEEP_PROPS))
    .digest("hex");
}

export class BotsService implements AsyncDisposable {
  readonly #db: Database;
  readonly #deps: BotsDeps;

  readonly #active = new Map<number, ActiveBot>();
  // Invitations outlive the configuration and the online session.
  readonly #assignments = new Map<number, Map<string, Assignment>>();

  private constructor(deps: BotsDeps) {
    this.#db = deps.db.db;
    this.#deps = deps;
  }

  static async create(deps: BotsDeps) {
    return new BotsService(deps);
  }

  async [Symbol.asyncDispose]() {
    for (const [id, bot] of this.#active) {
      this.invalidatePoll(id);
      clearTimeout(bot.expiry);
    }
    this.#active.clear();
    this.#assignments.clear();
  }

  static readonly requireBot = createMiddleware<
    {},
    string,
    { out: { param: { id: number } } }
  >(async (c, next) => {
    const { id } = c.req.valid("param");
    const key = c.req
      .header("Authorization")
      ?.match(/^Bearer (sk-pio-[\w-]{43})$/i)?.[1];
    if (!key) {
      throw new UnauthorizedException();
    }
    const [bot] = await c.var.bots.#db
      .select({ digest: bots.apiKey })
      .from(bots)
      .where(and(eq(bots.id, id), isNull(bots.revokedAt)));
    if (!bot?.digest) {
      throw new UnauthorizedException();
    }
    const [salt, hash] = bot.digest.split(":");
    const derived = await scryptAsync(key, salt!, 64);
    if (!timingSafeEqual(derived, Buffer.from(hash!, "hex"))) {
      throw new UnauthorizedException();
    }
    await next();
  });

  private invalidatePoll(id: number) {
    this.#active.get(id)?.finishPoll?.(new UnauthorizedException());
  }

  poll(id: number, rawReq: PollBotDto, signal: AbortSignal) {
    signal.throwIfAborted();
    const previous = this.#active.get(id);
    const assignable = rawReq.assignable ?? false;
    const req = rawReq as AllUnionFields<PollBotDto>;
    const config = req.config ?? previous?.config;
    if (!config || (!req.config && previous?.configHash !== req.configHash)) {
      throw new ConflictException("Resubmit the full bot configuration");
    }
    const configHash = req.configHash ?? computeConfigHash(config);
    const cached = previous?.configHash === configHash ? previous : null;
    if (!cached) {
      const supported = new Set(
        this.#deps.profiles.list().profiles.map(({ id }) => id),
      );
      if (!config.profileIds.every((id) => supported.has(id))) {
        throw new BadRequestException("Unsupported profile");
      }
    }
    const presetsForProfile =
      cached?.presetsForProfile ?? this.preparePresets(config.presetDecks);

    previous?.finishPoll?.();
    const active: ActiveBot = {
      config,
      configHash,
      presetsForProfile,
      assignable,
      expiry:
        previous?.expiry.refresh() ??
        setTimeout(() => this.#active.delete(id), 45_000).unref(),
    };
    this.#active.set(id, active);
    const assignments = assignable ? this.pendingAssignments(id) : [];
    if (!cached || assignments.length) {
      return Promise.resolve({ configHash, assignments });
    }

    const pending = Promise.withResolvers<{
      configHash: string;
      assignments: Assignment[];
    }>();
    const onAbort = () => finish(signal.reason);
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", onAbort);
      delete active.finishPoll;
      if (error) {
        pending.reject(error);
      } else {
        pending.resolve({
          configHash,
          assignments: assignable ? this.pendingAssignments(id) : [],
        });
      }
    };
    const timeout = setTimeout(finish, 20_000);
    active.finishPoll = finish;
    signal.addEventListener("abort", onAbort, { once: true });
    return pending.promise;
  }

  addAssignment(id: number, assignment: Assignment) {
    const assignments =
      this.#assignments.get(id) ?? new Map<string, Assignment>();
    this.#assignments.set(id, assignments);
    assignments.set(assignment.id, assignment);
    const active = this.#active.get(id);
    if (active?.assignable) {
      active.finishPoll?.();
    }
  }

  removeAssignment(id: number, assignmentId: string) {
    const assignments = this.#assignments.get(id);
    if (assignments?.delete(assignmentId) && !assignments.size) {
      this.#assignments.delete(id);
    }
  }

  private pendingAssignments(id: number) {
    const now = Date.now();
    return [...(this.#assignments.get(id)?.values() ?? [])].filter(
      (assignment) => Date.parse(assignment.expiresAt) > now,
    );
  }

  private activeBots(profileId?: string) {
    if (typeof profileId === "undefined") {
      return new Map(this.#active);
    }
    this.#deps.profiles.get(profileId);
    return new Map(
      [...this.#active].filter(([, { config }]) =>
        config.profileIds.includes(profileId),
      ),
    );
  }

  private preparePresets(presets: BotPresetDeckConfig[]) {
    const decks = presets.map((preset) => {
      try {
        return staticDecode(preset.code, { requireComplete: true });
      } catch {
        throw new BadRequestException(`Invalid preset deck: ${preset.id}`);
      }
    });
    const cache = new Map<string, Promise<BotPresetDeckConfig[]>>();
    return (profileId: string) => {
      const cached = cache.get(profileId);
      if (cached) {
        return cached;
      }
      const result = this.#deps.decks
        .filterByProfile(profileId, decks)
        .then((matches) => presets.filter((_, i) => matches[i]));
      cache.set(profileId, result);
      result.catch(() => cache.delete(profileId));
      return result;
    };
  }

  async listActiveBots(profileId?: string) {
    const active = this.activeBots(profileId);
    const rows = await this.#db
      .select(BOT_PUBLIC_FIELDS)
      .from(bots)
      .where(and(isNull(bots.revokedAt), inArray(bots.id, [...active.keys()])))
      .orderBy(bots.id);
    const results = await Promise.all(
      rows.map(async (row) => {
        const {
          assignable,
          config: { variants, presetDecks, acceptCustomDeck },
          presetsForProfile,
        } = active.get(row.id)!;
        const config = { variants, presetDecks, acceptCustomDeck };
        if (typeof profileId !== "undefined") {
          config.presetDecks = await presetsForProfile(profileId);
        }
        return { ...row, assignable, config };
      }),
    );
    return { bots: results };
  }

  async createBot(ownerId: number, { name, description }: CreateBotDto) {
    const { apiKey, digest } = await generateKey();
    const [bot] = await this.#db
      .insert(bots)
      .values({ ownerId, name, description, apiKey: digest })
      .returning(BOT_PUBLIC_FIELDS);
    return { ...bot, apiKey };
  }

  async listOwnedBots(
    ownerId: number,
    { skip = 0, take = 10, profileId }: QueryBotsDto,
  ) {
    const where = and(
      eq(bots.ownerId, ownerId),
      isNull(bots.revokedAt),
      typeof profileId === "undefined"
        ? void 0
        : inArray(bots.id, [...this.activeBots(profileId).keys()]),
    );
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
    this.invalidatePoll(id);
    return { apiKey };
  }

  async revokeBot(ownerId: number, id: number) {
    await this.updateOwnedBot(ownerId, id, {
      revokedAt: new Date(),
      apiKey: null,
    });
    this.invalidatePoll(id);
    clearTimeout(this.#active.get(id)?.expiry);
    this.#active.delete(id);
    this.#assignments.delete(id);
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
