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

import console from "node:console";
import type { BotsService } from "./bots.ts";
import type { ProfilesService } from "./profiles.ts";
import type { UsersService } from "./users.ts";
import type { DecksService, DeckWithDeckModel } from "./decks.ts";
import type { GamesService } from "./games.ts";
import type { DeploymentService } from "./deployment.ts";
import type { MetricsService, RoomMetricsSnapshot } from "./metrics.ts";
import {
  NotFoundException,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  UnauthorizedException,
} from "../errors.ts";
import {
  type GameConfig,
  type GameStateLogEntry,
  GiTcgError,
  Game as InternalGame,
  type Notification,
  type PlayerIO,
  type RpcRequest,
  type RpcResponse,
  serializeGameStateLog,
  CORE_VERSION,
  type GameState,
  setAsyncContext,
} from "@gi-tcg/core";
import {
  base64Decode,
  base64Encode,
  dispatchRpc,
  Notification as PbNotification,
  RpcRequest as PbRpcRequest,
  RpcResponse as PbRpcResponse,
  type Deck,
} from "@gi-tcg/typings";
import type { CompiledProfile, ProfileSummary } from "../profiles/types.ts";
import { flip } from "@gi-tcg/utils";
import {
  BehaviorSubject,
  defer,
  Observable,
  of,
  ReplaySubject,
  Subject,
  concat,
  filter,
  finalize,
  interval,
  map,
  mergeWith,
  takeUntil,
} from "rxjs";
import {
  createPlayerId,
  type PlayerId,
  type PlayerIdentity,
} from "../player.ts";
import type {
  CreateRoomDto,
  GuestCreateRoomDto,
  GuestJoinRoomDto,
  HostDeckVisibility,
  PlayerActionResponseDto,
  UserCreateRoomDto,
} from "../dto.ts";
import { inspect } from "node:util";
import { type S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import type { S3Service } from "./s3.ts";

interface RoomConfig extends Partial<GameConfig> {
  initTotalActionTime: number; // defaults 45
  rerollTime: number; // defaults 40
  roundTotalActionTime: number; // defaults 60
  actionTime: number; // defaults 25
  watchable: boolean; // defaults true
  private: boolean; // defaults false
  allowGuest: boolean; // defaults true
  hostDeckVisibility: HostDeckVisibility; // defaults visible
  profile: ProfileSummary;
}

interface CreateRoomConfig extends RoomConfig {
  hostWho: 0 | 1;
  waitingForBot: boolean;
}

interface PlayerIOWithError extends PlayerIO {
  // notify: (notification: NotificationMessage) => void;
  // rpc: (method: RpcMethod, params: RpcRequest[RpcMethod]) => Promise<any>;
  onError: (e: GiTcgError) => void;
}

export type { PlayerId } from "../player.ts";

type PlayerInfo = PlayerIdentity & {
  name: string;
  deck: Deck;
};

export interface RpcTimer {
  current: number;
  total: number;
}

export interface SSEWaiting {
  type: "waiting";
}

export interface SSEPing {
  type: "ping";
}

export interface SSEInitialized {
  type: "initialized";
  profile: ProfileSummary;
  who: 0 | 1;
  config: RoomConfig | null;
  myPlayerInfo: PlayerInfo;
  oppPlayerInfo: PlayerInfo;
}

export interface SSENotification {
  type: "notification";
  data: string;
}
export interface SSEError {
  type: "error";
  message: string;
}
export interface SSERpc {
  type: "rpc";
  /** The current RPC request. `null` means that the previous RPC has ended. */
  data: {
    id: number;
    timer: RpcTimer;
    request: string;
  } | null;
}
export interface SSEOppRpc {
  type: "oppRpc";
  oppTimer: RpcTimer | null;
}

export type SSEPayload =
  | SSEPing
  | SSERpc
  | SSEWaiting
  | SSEInitialized
  | SSENotification
  | SSEOppRpc
  | SSEError;

interface RpcResolver {
  id: number;
  request: RpcRequest;
  timeout: number;
  readonly totalTimeout: number;
  resolve: (response: any) => void;
}

// Keepalive ping interval (10 seconds to prevent proxy/gateway timeout)
const pingInterval = interval(10 * 1000).pipe(
  map((): SSEPing => ({ type: "ping" })),
);

class Player implements PlayerIOWithError {
  private readonly completeSubject = new Subject<void>();
  private readonly initializedSubject = new ReplaySubject<
    SSEInitialized | SSEWaiting
  >();
  private readonly actionSubject = new Subject<SSERpc>();
  private readonly oppRpcSubject = new Subject<SSEOppRpc>();

  private readonly actionSseSource = defer(() =>
    concat(of(this.currentAction()), this.actionSubject),
  );
  private readonly oppRpcSseSource = defer(() =>
    concat(
      of<SSEOppRpc>({
        type: "oppRpc",
        oppTimer: this._oppPlayer?.getTimer() ?? null,
      }),
      this.oppRpcSubject,
    ),
  );

  private readonly errorSseSource = new BehaviorSubject<SSEError | null>(null);
  private readonly notificationSseSource =
    new BehaviorSubject<SSENotification | null>(null);

  public readonly notificationSse$: Observable<SSEPayload> = concat<
    (SSEPayload | null)[]
  >(this.initializedSubject, this.notificationSseSource).pipe(
    mergeWith(this.errorSseSource),
    filter((data): data is SSEPayload => data !== null),
    mergeWith(this.actionSseSource, this.oppRpcSseSource, pingInterval),
    takeUntil(this.completeSubject),
  );
  public readonly playerInfo: PlayerInfo;

  constructor(playerInfo: PlayerInfo) {
    this.playerInfo = playerInfo;
    this.initializedSubject.next({ type: "waiting" });
  }

  private _nextRpcId = 0;
  private _rpcResolver: RpcResolver | null = null;
  private _timeoutConfig: RoomConfig | null = null;
  private _roundTimeout = Infinity;
  private _initialRoundTimeout = Infinity;
  private _mutationExtraTimeout = 0;

  private _contiguousTimeoutRpcExecuted = 0;
  private _oppPlayer: Player | null = null;

  private _game: InternalGame | null = null;
  private _who: 0 | 1 = 0;

  setTimeoutConfig(config: RoomConfig) {
    this._timeoutConfig = config;
    this._initialRoundTimeout = this._roundTimeout =
      this._timeoutConfig?.initTotalActionTime ?? Infinity;
  }
  resetRoundTimeout() {
    this._initialRoundTimeout = this._roundTimeout =
      this._timeoutConfig?.roundTotalActionTime ?? Infinity;
  }
  currentAction(): SSERpc {
    if (this._rpcResolver) {
      return {
        type: "rpc",
        data: {
          id: this._rpcResolver.id,
          timer: this.getTimer()!,
          request: base64Encode(
            PbRpcRequest.encode(this._rpcResolver.request).finish(),
          ),
        },
      };
    } else {
      return { type: "rpc", data: null };
    }
  }
  getTimer(): RpcTimer | null {
    if (this._rpcResolver) {
      return {
        current: this._rpcResolver.timeout,
        total: this._rpcResolver.totalTimeout,
      };
    } else {
      return null;
    }
  }

  receiveResponse(response: PlayerActionResponseDto) {
    if (!this._rpcResolver) {
      throw new NotFoundException(`No rpc now`);
    } else if (this._rpcResolver.id !== response.id) {
      console.error(this._rpcResolver, response);
      throw new NotFoundException(`Rpc id not match`);
    }
    try {
      const rpcResponse = PbRpcResponse.decode(base64Decode(response.response));
      if (
        !rpcResponse.response ||
        rpcResponse.response.$case !== this._rpcResolver.request.request?.$case
      ) {
        throw new Error("RPC response method mismatch");
      }
      this._rpcResolver.resolve(rpcResponse);
    } catch {
      throw new BadRequestException("Invalid RPC response");
    }
  }

  notify(notification: Notification) {
    this.notificationSseSource.next({
      type: "notification",
      data: base64Encode(PbNotification.encode(notification).finish()),
    });
    this._mutationExtraTimeout += 0.5 * notification.mutation.length;
  }
  sendOppRpc(oppTimer: RpcTimer | null) {
    this.oppRpcSubject.next({
      type: "oppRpc",
      oppTimer,
    });
  }

  private timeoutRpc(request: RpcRequest): Promise<RpcResponse> {
    this._contiguousTimeoutRpcExecuted++;
    if (
      this.playerInfo.kind !== "user" &&
      this._contiguousTimeoutRpcExecuted >= 3
    ) {
      if (this._game && this._who !== null) {
        this._game?.giveUp(this._who);
      }
      throw new Error(
        `${this.playerInfo.kind} gave up after three consecutive RPC timeouts`,
      );
    }
    return dispatchRpc({
      action: async ({ action }) => {
        const declareEndIdx = action.findIndex(
          (c) => c.action?.$case === "declareEnd",
        );
        return {
          chosenActionIndex: declareEndIdx,
          usedDice: [],
        };
      },
      chooseActive: async ({ candidateIds }) => ({
        activeCharacterId: candidateIds[0]!,
      }),
      rerollDice: async () => ({
        diceToReroll: [],
      }),
      switchHands: async () => ({
        removedHandIds: [],
      }),
      selectOption: async () => ({ selectedIndex: 0 }),
      selectCard: async ({ candidateDefinitionIds }) => ({
        selectedDefinitionId: candidateDefinitionIds[0]!,
      }),
    })(request);
  }

  async rpc(request: RpcRequest): Promise<RpcResponse> {
    const id = this._nextRpcId++;
    // 计时器上限
    let totalTimeout = this._initialRoundTimeout;
    // 当前回合剩余时间
    const roundTimeout = this._roundTimeout;
    // 本行动可用时间
    let timeout = Math.ceil(this._mutationExtraTimeout);
    // 行动结束后，计算新的回合剩余时间
    let setRoundTimeout: (remained: number) => void;
    if (request.request?.$case === "rerollDice") {
      const actionTimeout = this._timeoutConfig?.rerollTime ?? Infinity;
      timeout += actionTimeout;
      totalTimeout += actionTimeout;
      setRoundTimeout = () => {
        this._mutationExtraTimeout = 0;
      };
    } else {
      const actionTimeout = this._timeoutConfig?.actionTime ?? Infinity;
      timeout += roundTimeout + actionTimeout;
      totalTimeout += actionTimeout;
      setRoundTimeout = (remain) => {
        this._roundTimeout = Math.min(roundTimeout, remain + 1);
        this._mutationExtraTimeout = 0;
      };
    }
    try {
      return await new Promise<RpcResponse>((resolve, reject) => {
        const resolver: RpcResolver = {
          id,
          request,
          timeout,
          totalTimeout,
          resolve: (r) => {
            clearInterval(interval);
            setRoundTimeout(resolver.timeout);
            this._contiguousTimeoutRpcExecuted = 0;
            resolve(r);
          },
        };
        this._rpcResolver = resolver;
        this.actionSubject.next(this.currentAction());
        this._oppPlayer?.sendOppRpc(this.getTimer()!);
        const interval = setInterval(() => {
          resolver.timeout--;
          if (resolver.timeout <= -2) {
            clearInterval(interval);
            setRoundTimeout(0);
            Promise.try(() => this.timeoutRpc(request))
              .then((r) => resolve(r))
              .catch((e) => reject(e));
          }
        }, 1000);
      });
    } finally {
      this._rpcResolver = null;
      this.actionSubject.next(this.currentAction());
      this._oppPlayer?.sendOppRpc(null);
    }
  }

  onError(e: unknown) {
    const message = typeof e === "string" ? e : inspect(e);
    this.errorSseSource.next({
      type: "error",
      message,
    });
  }
  onInitialized(who: 0 | 1, game: InternalGame, oppPlayer: Player) {
    this._who = who;
    this._game = game;
    this._oppPlayer = oppPlayer;
    this.initializedSubject.next({
      type: "initialized",
      profile: this._timeoutConfig!.profile,
      who,
      config: this._timeoutConfig,
      myPlayerInfo: this.playerInfo,
      oppPlayerInfo: oppPlayer.playerInfo,
    });
    this.initializedSubject.complete();
  }
  complete() {
    this.completeSubject.next();
  }
}

type GameStopHandler = (room: Room, game: InternalGame | null) => void;

type RoomStatus = "waiting" | "waitingForBot" | "playing" | "finished";

interface RoomInfo {
  id: number;
  profile: ProfileSummary;
  config: RoomConfig;
  status: RoomStatus;
  watchable: boolean;
  players: PlayerInfo[];
}

function sendDebugLog(name: string, message: any) {
  if (process.env.DEBUG_LOG_RECEIVE_URL) {
    fetch(process.env.DEBUG_LOG_RECEIVE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${name}.json"`,
      },
      body: JSON.stringify(message),
    })
      .then(() => {
        console.log(
          `Debug log ${name} sent to ${process.env.DEBUG_LOG_RECEIVE_URL}`,
        );
      })
      .catch(() => ({}));
  }
}

class Room implements Disposable {
  public static readonly CORE_VERSION = CORE_VERSION;
  private game: InternalGame | null = null;
  private hostWho: 0 | 1;
  public readonly config: RoomConfig;
  private host: Player | null = null;
  private participant: Player | null = null;
  private stateLog: GameStateLogEntry[] = [];
  private terminated = false;
  private onStopHandlers: GameStopHandler[] = [];
  private startedAt: Date | null = null;
  private endedAt: Date | null = null;

  public readonly id: number;
  public readonly compiledProfile: CompiledProfile;
  private readonly waitingForBot: boolean;
  #ready = false;

  constructor(
    id: number,
    createRoomConfig: CreateRoomConfig,
    compiledProfile: CompiledProfile,
  ) {
    this.id = id;
    this.compiledProfile = compiledProfile;
    const { hostWho, waitingForBot, ...config } = createRoomConfig;
    this.hostWho = hostWho;
    this.waitingForBot = waitingForBot;
    this.config = config;
  }
  getHost() {
    return this.host;
  }
  getParticipant() {
    return this.participant;
  }
  private get players(): [Player | null, Player | null] {
    return this.hostWho === 0
      ? [this.host, this.participant]
      : [this.participant, this.host];
  }
  getPlayer(who: 0 | 1): Player | null {
    return this.players[who];
  }
  getPlayers(): Player[] {
    return this.players.filter((player): player is Player => player !== null);
  }
  get status(): RoomStatus {
    if (!this.game) {
      return this.waitingForBot ? "waitingForBot" : "waiting";
    }
    if (this.terminated) {
      return "finished";
    }
    return "playing";
  }

  setHost(player: Player) {
    if (this.host !== null) {
      throw new ConflictException("host already set");
    }
    this.host = player;
    return this.hostWho;
  }
  setParticipant(player: Player) {
    if (this.host?.playerInfo.id === player.playerInfo.id) {
      throw new ConflictException("player already occupies the host seat");
    }
    if (this.participant !== null) {
      throw new ConflictException("participant already set");
    }
    this.participant = player;
    return flip(this.hostWho);
  }
  start() {
    if (this.terminated) {
      throw new ConflictException("room terminated");
    }
    const [player0, player1] = this.players;
    if (player0 === null || player1 === null) {
      throw new ConflictException("player not ready");
    }
    let state: GameState;
    try {
      player0.setTimeoutConfig(this.config);
      player1.setTimeoutConfig(this.config);
      state = InternalGame.createInitialState({
        ...this.compiledProfile.profile.gameConfig,
        randomSeed: this.config.randomSeed,
        decks: [player0.playerInfo.deck, player1.playerInfo.deck],
        data: this.compiledProfile.data,
        versionBehavior: this.compiledProfile.profile.versionBehavior,
        hostWho: this.hostWho,
      });
    } catch (e) {
      this.stop();
      throw new InternalServerErrorException(
        `Failed to create initial game state: ${e}; propably due to invalid decks`,
      );
    }
    this.startedAt = new Date();
    const game = new InternalGame(state);
    game.onPause = async (state, mutations, canResume) => {
      this.stateLog.push({ state, canResume });
      for (const mut of mutations) {
        if (mut.type === "changePhase" && mut.newPhase === "roll") {
          player0.resetRoundTimeout();
          player1.resetRoundTimeout();
        }
      }
    };
    game.onIoError = (e) => {
      if (e.who === 0) {
        player0.onError(e);
      } else if (e.who === 1) {
        player1.onError(e);
      }
    };
    game.players[0].io = player0;
    game.players[1].io = player1;
    player0.onInitialized(0, game, player1);
    player1.onInitialized(1, game, player0);
    (async () => {
      try {
        this.game = game;
        await game.start();
      } catch (e) {
        player0.onError(e);
        player1.onError(e);
        sendDebugLog("gameErrorLog", {
          em: inspect(e),
          gv: this.compiledProfile.profile.id,
          profile: this.compiledProfile.profile,
          ...serializeGameStateLog(this.stateLog),
        });
      } finally {
        this.stop();
      }
    })();
  }

  giveUp(userId: PlayerId) {
    if (this.players[0]?.playerInfo.id === userId) {
      this.game?.giveUp(0);
    } else if (this.players[1]?.playerInfo.id === userId) {
      this.game?.giveUp(1);
    } else {
      throw new NotFoundException(`Player ${userId} not found`);
    }
  }

  stop() {
    if (this.terminated) {
      return;
    }
    this.terminated = true;
    this.endedAt = new Date();
    this.players[0]?.complete();
    this.players[1]?.complete();
    for (const cb of this.onStopHandlers) {
      cb(this, this.game);
    }
  }

  onStop(cb: GameStopHandler) {
    this.onStopHandlers.push(cb);
  }

  getStateLog() {
    const players = ([0, 1] as const).map((who) => {
      const player = this.getPlayer(who)?.playerInfo;
      return (
        player && {
          who,
          kind: player.kind,
          id: player.id,
          name: player.name,
          ...(player.kind === "bot" && { botId: player.botId }),
        }
      );
    });
    return {
      ...serializeGameStateLog(this.stateLog),
      gv: this.compiledProfile.profile.id,
      profile: this.compiledProfile.profile,
      m: {
        roomId: this.id,
        startedAt: this.startedAt?.toISOString() ?? null,
        endedAt: this.endedAt?.toISOString() ?? null,
        players,
      },
    };
  }

  ready() {
    this.#ready = true;
  }

  getRoomInfo(viewerId: PlayerId | null = null): RoomInfo {
    return {
      id: this.id,
      profile: this.config.profile,
      config: this.config,
      status: this.status,
      watchable: this.config.watchable,
      players: this.getPlayers().map((player) => {
        // 房主等待中
        if (
          (this.status === "waiting" || this.status === "waitingForBot") &&
          player === this.host
        ) {
          // 非房主试图查看
          if (viewerId !== this.host.playerInfo.id) {
            const { playerInfo } = player;
            const deck = { ...playerInfo.deck } as Deck & { code?: string };
            switch (this.config.hostDeckVisibility) {
              case "hideAll":
                deck.characters = [];
              // fallthrough
              case "hideCards":
                deck.cards = [];
                delete deck.code;
                break;
            }
            return {
              ...playerInfo,
              deck,
            };
          }
        }
        return player.playerInfo;
      }),
    };
  }

  [Symbol.dispose]() {
    if (!this.#ready) {
      this.stop();
    }
  }
}

function toShuffled<T>(array: readonly T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i]!, result[j]!] = [result[j]!, result[i]!];
  }
  return result;
}

const BLOCKED_ROOM_IDS = new Set([8964]);

interface RoomsDeps {
  bots: BotsService;
  profiles: ProfilesService;
  users: UsersService;
  decks: DecksService;
  games: GamesService;
  metrics: MetricsService;
  deployment: DeploymentService;
  s3: S3Service;
}

export class RoomsService implements AsyncDisposable {
  #s3: S3Client | null;
  private logger = console;

  private roomIdPool = toShuffled(
    Array.from({ length: 10000 }, (_, i) => i).filter(
      (id) => !BLOCKED_ROOM_IDS.has(id),
    ),
  );
  private rooms = new Map<number, Room>();
  private shutdownResolvers: PromiseWithResolvers<void> | null = null;

  private readonly deps: RoomsDeps;

  private constructor(deps: RoomsDeps) {
    this.deps = deps;
    this.#s3 = deps.s3.client;
  }

  static async create(deps: RoomsDeps) {
    await setAsyncContext(true);
    return new RoomsService(deps);
  }

  [Symbol.asyncDispose]() {
    return this.waitForShutdown();
  }

  waitForShutdown() {
    if (!this.shutdownResolvers) {
      this.logger.log(`Waiting for ${this.rooms.size} rooms to stop...`);
      this.shutdownResolvers = Promise.withResolvers<void>();
      if (this.rooms.size === 0) {
        this.shutdownResolvers.resolve();
      }
    }
    return this.shutdownResolvers.promise;
  }

  currentRoom(playerId: PlayerId) {
    for (const room of this.rooms.values()) {
      if (room.status === "finished") {
        continue;
      }
      if (
        room.getPlayers().some((player) => player.playerInfo.id === playerId)
      ) {
        return room.getRoomInfo(playerId);
      }
    }
    return null;
  }

  getRoomMetricsSnapshot(): RoomMetricsSnapshot {
    const snapshot: RoomMetricsSnapshot = {
      activeRooms: 0,
      roomPlayers: 0,
      roomsByStatus: {
        waiting: 0,
        waitingForBot: 0,
        playing: 0,
        finished: 0,
      },
    };

    for (const room of this.rooms.values()) {
      switch (room.status) {
        case "waiting":
        case "waitingForBot":
        case "playing": {
          snapshot.roomsByStatus[room.status]++;
          snapshot.activeRooms++;
          snapshot.roomPlayers += room.getPlayers().length;
          break;
        }
        case "finished":
          snapshot.roomsByStatus.finished++;
          break;
      }
    }

    return snapshot;
  }

  async createRoomFromUser(userId: number, params: UserCreateRoomDto) {
    const user = await this.deps.users.findById(userId);
    if (user === null) {
      throw new NotFoundException(`User ${userId} not found`);
    }
    if (this.currentRoom(userId) !== null) {
      throw new ConflictException(`User ${userId} is already in a room`);
    }
    const deck = await this.deps.decks.getDeck(userId, params.hostDeckId);
    if (deck === null) {
      throw new NotFoundException(`Deck ${params.hostDeckId} not found`);
    }
    const playerInfo: PlayerInfo = {
      kind: "user",
      id: userId,
      name: user.name ?? user.login,
      deck,
    };
    const room = await this.createRoom(playerInfo, params);
    return { room };
  }

  async createRoomFromGuest(params: GuestCreateRoomDto) {
    const playerId = createPlayerId("guest");
    const playerInfo: PlayerInfo = {
      kind: "guest",
      id: playerId,
      name: params.name,
      deck: params.deck,
      avatarUrl: params.avatarUrl,
    };
    const room = await this.createRoom(playerInfo, params);
    return {
      playerId,
      room,
    };
  }

  private async createRoom(playerInfo: PlayerInfo, params: CreateRoomDto) {
    if (this.shutdownResolvers || (await this.deps.deployment.isDeploying())) {
      throw new ConflictException(
        "Creating room is disabled now; we are planning a maintenance",
      );
    }

    const hostWho =
      typeof params.hostFirst === "undefined"
        ? Math.random() > 0.5
          ? 0
          : 1
        : params.hostFirst
          ? 0
          : 1;

    const compiledProfile = this.deps.profiles.get(params.profileId);
    const roomConfig: CreateRoomConfig = {
      hostWho,
      randomSeed: params.randomSeed,
      profile: compiledProfile.summary,
      initTotalActionTime: params.initTotalActionTime ?? 45,
      rerollTime: params.rerollTime ?? 40,
      roundTotalActionTime: params.roundTotalActionTime ?? 60,
      actionTime: params.actionTime ?? 25,
      watchable: params.watchable ?? false,
      private: params.private ?? false,
      allowGuest: params.allowGuest ?? true,
      waitingForBot: !!params.requestBot,
      hostDeckVisibility: params.hostDeckVisibility ?? "visible",
    };

    await this.deps.decks.verifyRoomDeck(playerInfo.deck, compiledProfile);
    using botInvitation = await this.deps.bots.createInvitation(
      params.requestBot,
      compiledProfile,
    );
    if (botInvitation) {
      await this.deps.decks.verifyRoomDeck(botInvitation.deck, compiledProfile);
    }

    const roomId = this.roomIdPool[0];
    if (typeof roomId === "undefined") {
      throw new InternalServerErrorException("no room available");
    }
    using room = new Room(roomId, roomConfig, compiledProfile);
    this.rooms.set(roomId, room);
    this.roomIdPool.shift();
    this.deps.metrics.incrementCreatedRooms();
    this.logger.log(`Room ${room.id} created, host is ${playerInfo.name}`);

    room.onStop(async (room, game) => {
      if (game) {
        this.deps.metrics.incrementFinishedRooms();
        const keepRoomDuration =
          (this.shutdownResolvers || (await this.deps.deployment.isDeploying())
            ? 1
            : 5) * 60_000;
        this.logger.log(
          `Room ${room.id} stopped, status ${room.status}, keep it for ${keepRoomDuration} ms`,
        );
        this.logger.log(`Room ${room.id} game phase: ${game.state.phase}`);
        await new Promise((r) => setTimeout(r, keepRoomDuration));
        await this.deps.deployment.untrackRoom(room.id);
      }
      this.logger.log(`Room ${room.id} removed`);

      this.rooms.delete(room.id);
      this.roomIdPool.push(room.id);
      if (this.rooms.size === 0) {
        this.shutdownResolvers?.resolve();
      }
    });
    const host = new Player(playerInfo);
    room.setHost(host);

    if (botInvitation) {
      this.deps.bots.assignRoomForInvitation(botInvitation, room.id);
      botInvitation.onSettle((x) => {
        if (x.rejectReason !== null) {
          host.onError(x.rejectReason);
          room.stop();
        }
      });
      room.onStop(() => botInvitation.settle());
    } else {
      // 闲置五分钟后删除房间
      const idleTimeout = setTimeout(
        () => {
          if (room.status === "waiting") {
            room.stop();
          }
        },
        5 * 60 * 1000,
      );
      room.onStop(() => clearTimeout(idleTimeout));
    }
    room.ready();
    return room.getRoomInfo(playerInfo.id);
  }

  deleteRoom(playerId: PlayerId, roomId: number) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new NotFoundException(`Room ${roomId} not found`);
    }
    if (room.status !== "waiting" && room.status !== "waitingForBot") {
      throw new ConflictException(
        `${roomId} has status ${room.status}, while only waiting room can be deleted`,
      );
    }
    if (room.getHost()?.playerInfo.id !== playerId) {
      throw new UnauthorizedException(`You are not the host of room ${roomId}`);
    }
    room.stop();
  }

  async joinRoomFromUser(userId: number, roomId: number, deckId: number) {
    const user = await this.deps.users.findById(userId);
    if (user === null) {
      throw new NotFoundException(`User ${userId} not found`);
    }
    const deck = await this.deps.decks.getDeck(userId, deckId);
    if (deck === null) {
      throw new NotFoundException(`Deck ${deckId} not found`);
    }
    const playerInfo: PlayerInfo = {
      kind: "user",
      id: userId,
      name: user.name ?? user.login,
      deck,
    };
    return this.joinRoom(playerInfo, roomId);
  }

  async joinRoomFromGuest(roomId: number, params: GuestJoinRoomDto) {
    const playerId = createPlayerId("guest");
    const playerInfo: PlayerInfo = {
      kind: "guest",
      id: playerId,
      name: params.name,
      deck: params.deck,
      avatarUrl: params.avatarUrl,
    };
    await this.joinRoom(playerInfo, roomId);
    return { playerId };
  }

  private async joinRoom(playerInfo: PlayerInfo, roomId: number) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new NotFoundException(`Room ${roomId} not found`);
    }
    if (room.status !== "waiting") {
      throw new ConflictException(`Room ${roomId} is not waiting`);
    }
    if (playerInfo.kind === "guest" && !room.config.allowGuest) {
      throw new UnauthorizedException(`Room ${roomId} does not allow guest`);
    }
    if (this.currentRoom(playerInfo.id) !== null) {
      throw new ConflictException(
        `Player ${playerInfo.id} is already in a room`,
      );
    }

    await this.deps.decks.verifyRoomDeck(playerInfo.deck, room.compiledProfile);

    return this.startRoom(room, playerInfo);
  }

  async acceptInvitation(botId: number, invitationId: string) {
    const { roomId, botName, deck } = this.deps.bots.acceptInvitation(
      botId,
      invitationId,
    );
    const room = this.rooms.get(roomId!);
    if (!room) {
      throw new NotFoundException(`Assigned room ${roomId} not found`);
    }
    const playerId = createPlayerId("bot");
    await this.startRoom(room, {
      kind: "bot",
      id: playerId,
      botId,
      name: botName,
      deck,
    });
    return { playerId, roomId: room.id };
  }

  private async startRoom(room: Room, playerInfo: PlayerInfo) {
    room.setParticipant(new Player(playerInfo));
    // Add to game database when room stopped
    room.onStop((room, game) => {
      if (!game) {
        return;
      }
      const players = room.getPlayers().map((p) => p.playerInfo);
      const gameData = JSON.stringify(room.getStateLog());
      if (this.#s3) {
        const now = new Date().toISOString();
        const date = now.slice(0, 10);
        const time = now.slice(11, 19).replaceAll(":", "");
        const s3Prefix = process.env.S3_PREFIX;
        const keyPrefix = s3Prefix ? `${s3Prefix}/` : "";
        const command = new PutObjectCommand({
          Bucket: process.env.S3_BUCKET!,
          Key: `${keyPrefix}logs/${date}/${time}-${room.id}.json`,
          Body: gameData,
          ContentType: "application/json",
        });
        this.#s3.send(command).catch((error) => {
          this.logger.warn(
            `Failed to upload room ${room.id} game log: ${error}`,
          );
        });
      }
      if (!players.every((player) => player.kind !== "guest")) {
        return;
      }
      this.deps.games
        .addGame({
          coreVersion: Room.CORE_VERSION,
          gameVersion: room.compiledProfile.profile.id,
          profile: room.compiledProfile.profile,
          data: gameData,
          winnerWho: game.state.winner,
          players,
        })
        .catch((error) => {
          this.logger.error(`Failed to store room ${room.id} game: ${error}`);
        });
    });
    room.start();
    try {
      await this.deps.deployment.trackRoom(room.id, room.config);
    } catch (e) {
      this.logger.warn(
        `Failed to update meta:active_rooms for room ${room.id}: ${e}`,
      );
    }
    this.deps.metrics.incrementStartedRooms();
  }

  getRoom(roomId: number, viewerId: PlayerId | null): RoomInfo {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new NotFoundException(`Room not found`);
    }
    return room.getRoomInfo(viewerId);
  }

  getRoomGameLog(playerId: PlayerId, roomId: number) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new NotFoundException(`Room not found`);
    }
    if (room.status !== "finished") {
      throw new ConflictException(`Room ${roomId} is not finished`);
    }
    if (
      room.config.watchable ||
      room.getPlayers().some((p) => p.playerInfo.id === playerId)
    ) {
      return room.getStateLog();
    } else {
      throw new UnauthorizedException(
        `Room ${roomId} is not watchable, and you are not in the room`,
      );
    }
  }

  getAllRooms(guest: boolean): RoomInfo[] {
    const result: RoomInfo[] = [];
    for (const room of this.rooms.values()) {
      if (room.status === "finished") {
        continue;
      }
      if (room.config.private) {
        continue;
      }
      if (guest && !room.config.allowGuest) {
        continue;
      }
      result.push(room.getRoomInfo());
    }
    return result;
  }

  playerNotification(
    roomId: number,
    visitorPlayerId: PlayerId | null,
    watchingPlayerId: PlayerId,
  ): Observable<{ data: SSEPayload }> {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new NotFoundException(`Room not found`);
    }
    const players = room.getPlayers();
    const playerIds = players.map((player) => player.playerInfo.id);
    if (!playerIds.includes(watchingPlayerId)) {
      throw new NotFoundException(`Player ${watchingPlayerId} not in room`);
    }
    if (!room.config.watchable && visitorPlayerId !== watchingPlayerId) {
      throw new UnauthorizedException(
        `Room ${roomId} cannot be watched by other`,
      );
    }
    if (
      visitorPlayerId !== null &&
      playerIds.includes(visitorPlayerId) &&
      visitorPlayerId !== watchingPlayerId
    ) {
      throw new UnauthorizedException(
        `You cannot watch ${watchingPlayerId}, he is your opponent!`,
      );
    }
    for (const player of players) {
      if (player.playerInfo.id === watchingPlayerId) {
        const observable = player.notificationSse$;
        return observable.pipe(
          finalize(() => {
            if (
              visitorPlayerId === watchingPlayerId &&
              room.status !== "finished"
            ) {
              this.logger.warn(
                `Player ${visitorPlayerId} disconnected from room ${roomId} while game not finished (status=${room.status})`,
              );
            }
          }),
          map((data) => ({ data })),
        );
      }
    }
    throw new InternalServerErrorException("unreachable");
  }

  receivePlayerResponse(
    roomId: number,
    playerId: PlayerId,
    response: PlayerActionResponseDto,
  ) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new NotFoundException(`Room not found`);
    }
    const players = room.getPlayers();
    for (const player of players) {
      if (player.playerInfo.id === playerId) {
        player.receiveResponse(response);
        return;
      }
    }
    throw new NotFoundException(`Player ${playerId} not in room`);
  }

  receivePlayerGiveUp(roomId: number, playerId: PlayerId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new NotFoundException(`Room not found`);
    }
    room.giveUp(playerId);
  }
}
