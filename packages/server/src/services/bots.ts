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
import { createId as createCuid } from "@paralleldrive/cuid2";
import type { AllUnionFields } from "type-fest";
import { bots, users } from "../db/schema.ts";
import {
  BotConfig,
  BotVariantConfig,
  BotPresetDeckConfig,
  type BotDeckRequest,
  type CreateRoomBotRequest,
  type CreateBotDto,
  type PollBotDto,
  type QueryBotsDto,
  type UpdateBotDto,
} from "../dto.ts";
import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from "../errors.ts";
import type { CompiledProfile } from "../profiles/types.ts";
import type { Deck } from "@gi-tcg/typings";
import type { Database, DbService } from "./db.ts";
import type { DecksService } from "./decks.ts";
import type { ProfilesService } from "./profiles.ts";

interface BotsDeps {
  db: DbService;
  profiles: ProfilesService;
  decks: DecksService;
}

interface ActiveBot {
  id: number;
  config: BotConfig;
  configHash: string;
  presetsForProfile: (profileId: string) => Promise<BotPresetDeckConfig[]>;
  assignable: boolean;
  expiry: NodeJS.Timeout;
  finishPoll?: (error?: Error) => void;
}

const BOT_PUBLIC_FIELDS = {
  id: bots.id,
  name: bots.name,
  description: bots.description,
};

const BOT_LIST_FIELDS = {
  ...BOT_PUBLIC_FIELDS,
  ownerId: bots.ownerId,
  ownerName: users.name,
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

interface InvitationInit {
  readonly botName: string;
  readonly variantId: string;
  readonly profile: CompiledProfile;
  readonly deckRequest: BotDeckRequest;
}

interface InvitationResponse {
  readonly id: string;
  readonly configHash: string;
  readonly roomId: number;
  readonly profileId: string;
  readonly variantId: string;
  readonly deck: BotDeckRequest;
  readonly expiresAt: string;
}

interface Invitation extends InvitationInit {}

class Invitation implements Disposable {
  readonly id: string;

  readonly botId: number;
  readonly botConfig: BotConfig;
  readonly botConfigHash: string;
  readonly deck: Deck;
  readonly expiresAt: string;
  readonly expiresTimer: NodeJS.Timeout;

  roomId: number | null = null;

  private onSettleHandlers: ((invitation: Invitation) => void)[] = [];

  #rejectReason: string | null = null;
  get rejectReason() {
    return this.#rejectReason;
  }
  #settled = false;

  constructor(init: InvitationInit, bot: ActiveBot) {
    Object.assign(this, init);
    this.id = createCuid();

    this.botId = bot.id;
    this.botConfig = bot.config;
    this.botConfigHash = bot.configHash;

    if (!this.botConfig.profileIds.includes(this.profile.summary.id)) {
      throw new BadRequestException("Unsupported bot profile");
    }
    if (
      !this.botConfig.variants.some((variant) => variant.id === this.variantId)
    ) {
      throw new BadRequestException("Unknown bot variant");
    }

    const { deckRequest } = this;
    const code =
      deckRequest.kind === "preset"
        ? this.botConfig.presetDecks.find(
            (preset) => preset.id === deckRequest.presetId,
          )?.code
        : this.botConfig.acceptCustomDeck && deckRequest.code;
    if (!code) {
      throw new BadRequestException("Unknown preset or custom decks disabled");
    }
    this.deck = decodeBotDeck(code);

    this.expiresAt = new Date(Date.now() + INVITATION_TIMEOUT).toISOString();
    this.expiresTimer = setTimeout(() => {
      this.settle("Bot invitation timed out");
    }, INVITATION_TIMEOUT);
  }

  verifyBotIntegrity(latest: ActiveBot) {
    if (this.#settled) {
      throw new ConflictException("Invitation expired");
    }
    if (this.botId !== latest.id) {
      throw new InternalServerErrorException(
        "Bot ID mismatch (this should not happen)",
      );
    }
    if (!latest?.assignable || latest.configHash !== this.botConfigHash) {
      throw new ConflictException("Bot availability or configuration changed");
    }
  }

  onSettle(onSettle: (invitation: Invitation) => void) {
    this.onSettleHandlers.push(onSettle);
  }

  isPendingBy(botId: number): InvitationResponse | null {
    if (this.botId !== botId || this.roomId === null || this.#settled) {
      return null;
    }
    return {
      id: this.id,
      configHash: this.botConfigHash,
      roomId: this.roomId,
      profileId: this.profile.summary.id,
      variantId: this.variantId,
      deck: this.deckRequest,
      expiresAt: this.expiresAt,
    };
  }

  settle(rejectReason: string | null = null) {
    if (this.#settled) {
      return;
    }
    this.#settled = true;
    this.#rejectReason = rejectReason;
    clearTimeout(this.expiresTimer);
    for (const handler of this.onSettleHandlers) {
      handler(this);
    }
    Object.freeze(this);
  }

  [Symbol.dispose]() {
    if (this.roomId === null) {
      this.settle("Verification failed before assigning a room");
    }
  }
}

const INVITATION_TIMEOUT = 45_000;

export class BotsService implements AsyncDisposable {
  readonly #db: Database;
  readonly #deps: BotsDeps;

  readonly #active = new Map<number, ActiveBot>();
  // Invitations outlive the configuration and the online session.
  readonly #invitations = new Map<string, Invitation>();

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
    for (const inv of this.#invitations.values()) {
      inv.settle("Server shutting down");
    }
    this.#invitations.clear();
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
      id,
      config,
      configHash,
      presetsForProfile,
      assignable,
      expiry:
        previous?.expiry.refresh() ??
        setTimeout(() => this.#active.delete(id), 45_000).unref(),
    };
    this.#active.set(id, active);
    const invitations = assignable ? this.pendingInvitations(id) : [];
    if (!cached || invitations.length) {
      return Promise.resolve({ configHash, invitations });
    }

    const pending = Promise.withResolvers<{
      configHash: string;
      invitations: InvitationResponse[];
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
          invitations: assignable ? this.pendingInvitations(id) : [],
        });
      }
    };
    const timeout = setTimeout(finish, 20_000);
    active.finishPoll = finish;
    signal.addEventListener("abort", onAbort, { once: true });
    return pending.promise;
  }

  async createInvitation(
    request: CreateRoomBotRequest | undefined,
    profile: CompiledProfile,
  ): Promise<Invitation | null> {
    if (!request) {
      return null;
    }
    const [bot] = await this.#db
      .select({ name: bots.name })
      .from(bots)
      .where(and(eq(bots.id, request.id), isNull(bots.revokedAt)));
    if (!bot) {
      throw new NotFoundException("Bot not found");
    }
    const active = this.#active.get(request.id);
    if (!active?.assignable) {
      throw new ConflictException("Bot is unavailable");
    }
    const invitation = new Invitation(
      {
        botName: bot.name,
        deckRequest: request.deck,
        variantId: request.variantId,
        profile,
      },
      active,
    );
    this.#invitations.set(invitation.id, invitation);
    invitation.onSettle((inv) => {
      this.#invitations.delete(inv.id);
    });
    return invitation;
  }

  private getInvitation(botId: number, invitationId: string) {
    const inv = this.#invitations.get(invitationId);
    if (!inv?.isPendingBy(botId)) {
      throw new NotFoundException("Invitation not found");
    }
    return inv;
  }

  assignRoomForInvitation(inv: Invitation, roomId: number) {
    const active = this.#active.get(inv.botId);
    if (!active) {
      throw new ConflictException("Bot is unavailable");
    }
    inv.verifyBotIntegrity(active);
    inv.roomId = roomId;
    active.finishPoll?.();
  }

  acceptInvitation(botId: number, invitationId: string) {
    const inv = this.getInvitation(botId, invitationId);
    const active = this.#active.get(botId);
    if (!active) {
      throw new ConflictException("Bot is unavailable");
    }
    inv.settle();
    return inv;
  }
  rejectInvitation(botId: number, invitationId: string, reason?: string) {
    const inv = this.getInvitation(botId, invitationId);
    inv.settle(reason ?? "No reason provided");
  }

  private pendingInvitations(id: number): InvitationResponse[] {
    return [...this.#invitations.values()].flatMap((inv) => {
      const response = inv.isPendingBy(id);
      return response ? [response] : [];
    });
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
    const decks = presets.map((preset) => decodeBotDeck(preset.code));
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
      .select(BOT_LIST_FIELDS)
      .from(bots)
      .innerJoin(users, eq(bots.ownerId, users.id))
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
    const [data, [total]] = await Promise.all([
      this.#db
        .select(BOT_LIST_FIELDS)
        .from(bots)
        .innerJoin(users, eq(bots.ownerId, users.id))
        .where(where)
        .orderBy(bots.id)
        .offset(skip)
        .limit(take),
      this.#db.select({ count: count() }).from(bots).where(where),
    ]);
    return {
      count: total!.count,
      data: data.map((bot) => {
        const { config = null, assignable = false } =
          this.#active.get(bot.id) ?? {};
        return { ...bot, config, assignable };
      }),
    };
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
    for (const inv of this.#invitations.values()) {
      if (inv.isPendingBy(id)) {
        inv.settle("Bot has been revoked");
      }
    }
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

function decodeBotDeck(code: string) {
  try {
    return staticDecode(code, { requireComplete: true });
  } catch {
    throw new BadRequestException("Invalid bot deck code");
  }
}
