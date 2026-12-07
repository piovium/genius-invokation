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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import { checkDice, flip } from "@gi-tcg/utils";
import {
  DiceType,
  type ExposedMutation,
  type RpcMethod,
  type DiceRequirement,
  PbPlayerStatus,
  type RpcRequestPayloadOf,
  type RpcResponsePayloadOf,
  createRpcRequest,
  type PbExposedMutation,
  unFlattenOneof,
  ActionValidity,
  type Deck,
  type SelectOption,
} from "@gi-tcg/typings";
import {
  getDefaultGameConfig,
  getVersionBehavior,
  StateSymbol,
  stringifyState,
  PlungingStatus,
  type EntityState,
  type AnyState,
  type CharacterState,
  type EntityDefinition,
  type ExtensionState,
  type GameConfig,
  type GameState,
  type PlayerState,
  type VersionBehavior,
  type PhaseType,
} from "../base/state";
import { CURRENT_VERSION, type Version } from "../base/version";
import type { Mutation } from "../base/mutation";
import {
  type IoErrorHandler,
  type PauseHandler,
  exposeAction,
  exposeMutation,
  exposeState,
  verifyRpcResponse,
} from "../io";
import {
  elementOfCharacter,
  getActiveCharacterIndex,
  shuffle,
  sortDice,
  isSkillDisabled,
  initiativeSkillsOfPlayer,
  getEntityArea,
  getPlayCardTargetCandidates,
  playSkillOfCard,
  type Writable,
  applyAutoSelectedDiceToAction,
  isChargedPlunging,
  applyAttachmentModifications,
} from "../utils";
import type { GameData } from "../data/registry";
import {
  ActionEventArg,
  type ActionInfo,
  DisposeEventArg,
  type EventOrRequest,
  EventArg,
  ModifyRollEventArg,
  PlayCardEventArg,
  PlayerEventArg,
  type SkillInfo,
  UseSkillEventArg,
  type InitiativeSkillEventArg,
  type InitiativeSkillInfo,
  type PlayCardSkillInfo,
} from "../base/skill";
import {
  GiTcgCoreConflictError,
  GiTcgCoreInternalError,
  GiTcgDataError,
  GiTcgError,
  GiTcgIoError,
} from "../error";
import { DetailLogType, DetailLogger } from "../log";
import {
  type SkillInvocationArg,
  SkillResolver,
} from "../engine/skill_resolver";
import {
  createImmediateOperations,
  createQueryOperations,
  type ImmediateOperations,
} from "../engine/primitive_operations";
import {
  type StateNotification,
  type StateUpdate,
  StateMutator,
} from "../engine/state_mutator";
import { type PreparedAction, ActionPreviewer } from "./action_previewer";
import { Player } from "./player";
import type { CharacterDefinition } from "../base/character";
import { $, runQuery, toExpression, type QueryFn } from "../query";
import type { IQuery } from "../query/utils";
import { runWithAsyncContext } from "../async_context";

export interface DeckConfig extends Deck {
  noShuffle?: boolean;
}

/** A helper class to iterate id when constructing initial state */
class IdIter {
  static readonly INITIAL_ID = -500000;
  #id = IdIter.INITIAL_ID;
  get id() {
    return this.#id--;
  }
}

/** 根据 deck 初始化玩家状态 */
function initPlayerState(
  who: 0 | 1,
  data: GameData,
  deck: DeckConfig,
  idIter: IdIter,
  gameConfig: GameConfig,
): PlayerState {
  let initialPile: EntityDefinition[] = deck.cards.map((id) => {
    const def = data.entities.get(id);
    if (typeof def === "undefined") {
      throw new GiTcgDataError(`Unknown card id ${id}`);
    }
    return def;
  });
  const characterDefs: readonly CharacterDefinition[] = deck.characters.map(
    (id) => {
      const def = data.characters.get(id);
      if (typeof def === "undefined") {
        throw new GiTcgDataError(`Unknown character id ${id}`);
      }
      return def;
    },
  );
  if (!deck.noShuffle) {
    initialPile = shuffle(initialPile);
  }
  // 将秘传牌放在最前面
  let j = 0;
  for (
    let i = 0;
    i < initialPile.length && j < gameConfig.initialHandsCount;
    i++
  ) {
    if (initialPile[i].tags.includes("legend")) {
      [initialPile[i], initialPile[j]] = [initialPile[j], initialPile[i]];
      j++;
    }
  }
  const characters: CharacterState[] = [];
  const pile: EntityState[] = [];
  for (const definition of characterDefs) {
    characters.push({
      [StateSymbol]: "character",
      id: idIter.id,
      definition,
      variables: Object.fromEntries(
        Object.entries(definition.varConfigs).map(
          ([name, { initialValue }]) => [name, initialValue],
        ),
      ) as any,
      entities: [],
    });
  }
  for (const definition of initialPile) {
    pile.push({
      [StateSymbol]: "entity",
      id: idIter.id,
      definition,
      variables: Object.fromEntries(
        Object.entries(definition.varConfigs).map(
          ([name, { initialValue }]) => [name, initialValue],
        ),
      ),
      attachments: [],
    });
  }
  return {
    [StateSymbol]: "player",
    who,
    activeCharacterId: 0,
    characters,
    initialPile,
    pile,
    hands: [],
    dice: [],
    combatStatuses: [],
    summons: [],
    supports: [],
    declaredEnd: false,
    canCharged: false,
    plungingStatus: PlungingStatus.NONE,
    hasDefeated: false,
    legendUsed: false,
    skipNextTurn: false,
    defeatedSwitching: false,
    roundSkillLog: new Map(),
    phaseDamageLog: [],
    phaseReactionLog: [],
    removedEntities: [],
  };
}

export interface CreateInitialStateConfig extends Writable<
  Partial<GameConfig>
> {
  versionBehavior?: VersionBehavior | Version;
  decks: readonly [DeckConfig, DeckConfig];
  data: GameData;
}

export type ErrorLevel = "strict" | "toleratePreview" | "skipPhase";

export interface GameOption {
  errorLevel: ErrorLevel;
}

const VOID_1_DICE_REQUIREMENT: DiceRequirement = new Map([[DiceType.Void, 1]]);
const EMPTY_DICE_REQUIREMENT: DiceRequirement = new Map();

/**
 * Interrupts the current phase stack once an event has ended the game.
 *
 * Game end is a normal control-flow outcome, rather than an error to expose to
 * callers.  It must nevertheless unwind the phase handler immediately: phase
 * handlers may otherwise issue an RPC after an event has changed the phase to
 * `gameEnd`.
 */
class GameEndInterrupt extends Error {}

export class Game {
  private readonly logger: DetailLogger;
  private readonly option: GameOption;

  private _terminated = false;
  private finishResolvers: PromiseWithResolvers<0 | 1 | null> | null = null;

  private readonly stateMutator: StateMutator;
  private readonly skillResolver: SkillResolver;
  private readonly immediateOperations: ImmediateOperations;
  readonly players: readonly [Player, Player];

  public onPause: PauseHandler | null = null;
  public onIoError: IoErrorHandler | null = null;

  constructor(initialState: GameState, option: Partial<GameOption> = {}) {
    this.logger = new DetailLogger();
    this.option = {
      errorLevel: "strict",
      ...option,
    };
    this.stateMutator = new StateMutator(initialState, {
      logger: this.logger,
      onNotify: (notification) => this.handleStateNotification(notification),
      onPause: (update) => this.handleStatePause(update),
      howToChooseActive: (who, chs) => this.rpcChooseActive(who, chs),
      howToReroll: (who) => this.rpcReroll(who),
      howToSwitchHands: (who) => this.rpcSwitchHands(who),
      howToSelectCard: (who, cards) => this.rpcSelectCard(who, cards),
      howToSelectOption: (who, prompt, options) =>
        this.rpcSelectOption(who, prompt, options),
    });
    this.skillResolver = new SkillResolver(this.stateMutator);
    this.immediateOperations = createImmediateOperations(
      this.stateMutator,
      async (events) => {
        await this.skillResolver.resolveEvents(...events);
        this.interruptIfGameEnded();
      },
    );
    this.players = [new Player(), new Player()];
    // this.initPlayerCards(0);
    // this.initPlayerCards(1);
  }

  static createInitialState(opt: CreateInitialStateConfig): GameState {
    const {
      decks,
      data,
      versionBehavior = CURRENT_VERSION,
      ...partialConfig
    } = opt;
    const extensions = data.extensions
      .values()
      .map<ExtensionState>((v) => ({
        [StateSymbol]: "extension",
        definition: v,
        state: v.initialState,
      }))
      .toArray();
    const config = mergeGameConfigWithDefault(partialConfig);
    const behavior =
      typeof versionBehavior === "string"
        ? getVersionBehavior(versionBehavior)
        : versionBehavior;
    const idIter = new IdIter();
    const state: GameState = {
      [StateSymbol]: "game",
      data,
      config,
      versionBehavior: behavior,
      players: [
        initPlayerState(0, data, decks[0], idIter, config),
        initPlayerState(1, data, decks[1], idIter, config),
      ],
      iterators: {
        random: config.randomSeed,
        id: idIter.id,
      },
      phase: "initHands",
      prevPhase: null,
      currentTurn: 0,
      roundNumber: 0,
      winner: null,
      extensions,
    };
    return state;
  }

  get config() {
    return this.state.config;
  }

  get detailLog() {
    return this.logger.getLogs();
  }

  get state() {
    return this.stateMutator.state;
  }

  mutate(mutation: Mutation) {
    if (!this._terminated) {
      this.stateMutator.mutate(mutation);
    }
  }

  query(who: 0 | 1, query: QueryFn | IQuery): AnyState[] {
    if (typeof query === "function") {
      return runQuery(this.state, who, query($));
    }
    if (toExpression in query) {
      return runQuery(this.state, who, query);
    }
    throw new GiTcgCoreInternalError(`Invalid query: ${String(query)}`);
  }

  // private lastNotifiedState: [string, string] = ["", ""];
  private notifyOneImpl(who: 0 | 1, notification: StateNotification) {
    const playerIo = this.players[who].io;
    const stateMutations = notification.stateMutations
      .map((m) => exposeMutation(who, m))
      .filter((em): em is ExposedMutation => !!em);
    const state = exposeState(who, notification.state);
    state.player[0].status = this.players[0].status;
    state.player[1].status = this.players[1].status;
    const mutation: PbExposedMutation[] = [
      ...stateMutations,
      ...notification.exposedMutations,
    ].map((m) => ({
      mutation: unFlattenOneof<PbExposedMutation["mutation"]>(m),
    }));
    try {
      Promise.resolve(playerIo.notify({ mutation, state })).catch(() => {});
    } catch {
      // Notifications are best-effort and must not interrupt the game.
    }
  }
  private notifyOne(who: 0 | 1, mutation?: ExposedMutation, state?: GameState) {
    this.notifyOneImpl(who, {
      state: state ?? this.state,
      canResume: false,
      stateMutations: [],
      exposedMutations: mutation ? [mutation] : [],
    });
  }

  private handleStateNotification(notification: StateNotification) {
    if (this._terminated) {
      return;
    }
    for (const i of [0, 1] as const) {
      this.notifyOneImpl(i, notification);
    }
  }
  private async handleStatePause(update: StateUpdate) {
    if (this._terminated) {
      return;
    }
    const { state, canResume, stateMutations } = update;
    try {
      await this.onPause?.(state, [...stateMutations], canResume);
    } catch (e) {
      // Pause may also run outside start(), e.g. when a player gives up.
      this.finishResolvers?.reject(e);
      this.terminate();
    }
  }

  async start(): Promise<0 | 1 | null> {
    if (this.finishResolvers !== null) {
      throw new GiTcgCoreInternalError(
        `Game already started. Please use a new Game instance instead of start multiple time.`,
      );
    }
    this.finishResolvers = Promise.withResolvers();
    this.logger.clearLogs();
    const phaseFns: Record<PhaseType, (this: Game) => Promise<PhaseType>> = {
      initHands: this.initHands,
      initActives: this.initActives,
      roll: this.rollPhase,
      action: this.actionPhase,
      end: this.endPhase,
      gameEnd: async () => "gameEnd",
    };
    runWithAsyncContext(
      {
        gameLogger: this.logger,
      },
      async () => {
        try {
          await this.stateMutator.notifyAndPause({
            force: true,
            canResume: true,
          });
          while (!this._terminated) {
            const currentPhase = this.state.phase;
            const phaseFn = phaseFns[currentPhase];
            const newPhase: PhaseType = await phaseFn.call(this).catch((e) => {
              if (
                e instanceof GiTcgError &&
                this.option.errorLevel === "skipPhase"
              ) {
                return this.state.phase;
              } else {
                throw e;
              }
            });
            if (this.state.phase === "gameEnd") {
              return await this.gotWinner(this.state.winner);
            }
            this.mutate({
              type: "changePhase",
              hasChange: this.state.phase !== newPhase,
              newPhase,
            });
            this.mutate({ type: "clearRemovedEntities" });
            this.mutate({ type: "clearPhaseLogs" });
            await this.stateMutator.notifyAndPause({ canResume: true });
          }
        } catch (e) {
          if (e instanceof GameEndInterrupt) {
            await this.gotWinner(this.state.winner);
          } else if (e instanceof GiTcgIoError) {
            this.onIoError?.(e);
            await this.gotWinner(flip(e.who));
          } else if (e instanceof GiTcgError) {
            this.finishResolvers?.reject(e);
          } else if (e instanceof Error) {
            this.finishResolvers?.reject(
              new GiTcgCoreInternalError(e.message, { cause: e }),
            );
          } else {
            this.finishResolvers?.reject(new GiTcgCoreInternalError(String(e)));
          }
        }
      },
    );
    return this.finishResolvers.promise;
  }

  giveUp(who: 0 | 1) {
    this.gotWinner(flip(who));
  }

  /** 胜负已定，切换到 gameEnd 阶段 */
  private async gotWinner(winner: 0 | 1 | null) {
    if (this.state.phase !== "gameEnd") {
      this.mutate({
        type: "changePhase",
        hasChange: true,
        newPhase: "gameEnd",
      });
      if (winner !== null && winner !== this.state.winner) {
        this.mutate({
          type: "setWinner",
          winner,
        });
      }
      await this.stateMutator.notifyAndPause();
    }
    this.finishResolvers?.resolve(winner);
    if (!this._terminated) {
      this._terminated = true;
      Object.freeze(this);
    }
  }
  /** 强制终止游戏，不再进行额外改动 */
  terminate() {
    this.finishResolvers?.reject(
      new GiTcgCoreInternalError("User call terminate."),
    );
    if (!this._terminated) {
      this._terminated = true;
      Object.freeze(this);
    }
  }

  private setPlayerStatus(who: 0 | 1, method: RpcMethod | null) {
    let status;
    switch (method) {
      case "action":
        status = PbPlayerStatus.ACTING;
        break;
      case "chooseActive":
        status = PbPlayerStatus.CHOOSING_ACTIVE;
        break;
      case "selectCard":
        status = PbPlayerStatus.SELECTING_CARDS;
        break;
      case "selectOption":
        status = PbPlayerStatus.SELECTING_OPTIONS;
        break;
      case "rerollDice":
        status = PbPlayerStatus.REROLLING;
        break;
      case "switchHands":
        status = PbPlayerStatus.SWITCHING_HANDS;
        break;
      default:
        status = PbPlayerStatus.UNSPECIFIED;
    }
    // @ts-expect-error writing private props
    this.players[who]._status = status;
    this.stateMutator.notify({
      exposedMutations: [
        {
          $case: "playerStatusChange",
          who,
          status,
        },
      ],
    });
  }

  private async rpc<M extends RpcMethod>(
    who: 0 | 1,
    method: M,
    request: RpcRequestPayloadOf<M>,
  ): Promise<RpcResponsePayloadOf<M>> {
    this.interruptIfGameEnded();
    if (this._terminated) {
      throw new GiTcgCoreInternalError(`Game has been terminated`);
    }
    try {
      this.setPlayerStatus(who, method);
      const resp = await this.players[who].io.rpc(
        createRpcRequest(method, request as any),
      );
      const { value } = resp.response!;
      verifyRpcResponse(method, value);
      return value;
    } catch (e) {
      if (e instanceof Error) {
        throw new GiTcgIoError(who, e.message, { cause: e });
      } else {
        throw new GiTcgIoError(who, String(e));
      }
    } finally {
      this.setPlayerStatus(who, null);
    }
  }

  private async rpcChooseActive(
    who: 0 | 1,
    candidateIds: number[],
  ): Promise<number> {
    const { activeCharacterId } = await this.rpc(who, "chooseActive", {
      candidateIds,
    });
    if (!candidateIds.includes(activeCharacterId)) {
      throw new GiTcgIoError(
        who,
        `Invalid active character id ${activeCharacterId}`,
      );
    }
    this.notifyOne(who);
    return activeCharacterId;
  }

  private async initHands(): Promise<PhaseType> {
    using l = this.stateMutator.subLog(
      DetailLogType.Phase,
      `In initHands phase:`,
    );
    for (const who of [0, 1] as const) {
      await this.immediateOperations.drawCards(
        who,
        this.config.initialHandsCount,
      );
    }
    await this.stateMutator.notifyAndPause();
    await this.immediateOperations.switchHands(0, 1);
    return "initActives";
  }
  private async initActives(): Promise<PhaseType> {
    using l = this.stateMutator.subLog(
      DetailLogType.Phase,
      `In initActive phase:`,
    );
    const [a0, a1] = await this.immediateOperations.chooseActive(0, 1);
    await this.switchActive(0, a0, null);
    await this.switchActive(1, a1, null);
    await this.resolveEvent("onBattleBegin", new EventArg(this.state));
    this.mutate({
      type: "stepRound",
    });
    return "roll";
  }
  private async rollPhase(): Promise<PhaseType> {
    using l = this.stateMutator.subLog(
      DetailLogType.Phase,
      `In roll phase (round ${this.state.roundNumber}):`,
    );
    await this.resolveEvent("onRoundBegin", new EventArg(this.state));
    // onRoll event
    interface RollParams {
      fixed: readonly DiceType[];
      count: number;
    }
    const rollParams: RollParams[] = [];
    for (const who of [0, 1] as const) {
      const rollModifier = new ModifyRollEventArg(this.state, who);
      await this.resolveEvent("modifyRoll", rollModifier);
      rollParams.push({
        fixed: rollModifier._fixedDice,
        count: 1 + rollModifier._extraRerollCount,
      });
    }

    await Promise.all(
      ([0, 1] as const).map(async (who) => {
        const { fixed, count } = rollParams[who];
        const initDice = sortDice(this.state.players[who], [
          ...fixed,
          ...this.stateMutator.randomDice(
            Math.max(0, this.config.initialDiceCount - fixed.length),
            this.players[who].config.alwaysOmni,
          ),
        ]);
        this.mutate({
          type: "resetDice",
          who,
          value: initDice,
          reason: "roll",
        });
        this.notifyOne(who);
        await this.immediateOperations.reroll(who, count);
      }),
    );
    return "action";
  }
  private async actionPhase(): Promise<PhaseType> {
    if (this.state.prevPhase === "roll") {
      await this.resolveEvent("onActionPhase", new EventArg(this.state));
    }
    const who = this.state.currentTurn;
    // 使用 getter 防止状态变化后原有 player 过时的问题
    const player = () => this.state.players[who];
    const activeCh = () =>
      player().characters[getActiveCharacterIndex(player())];
    if (player().declaredEnd) {
      this.mutate({
        type: "switchTurn",
      });
    } else if (player().skipNextTurn) {
      this.mutate({
        type: "setPlayerFlag",
        who,
        flagName: "skipNextTurn",
        value: false,
      });
      this.mutate({
        type: "switchTurn",
      });
    } else {
      using l = this.stateMutator.subLog(
        DetailLogType.Phase,
        `In action phase (round ${this.state.roundNumber}, turn ${this.state.currentTurn}):`,
      );
      await this.resolveEvent(
        "onBeforeAction",
        new PlayerEventArg(this.state, who),
      );
      this.mutate({
        type: "setPlayerFlag",
        who,
        flagName: "canCharged",
        value: player().dice.length % 2 === 0,
      });
      // A test reported that there do have a clearPhaseLog between onBeforeAction and action.
      // See packages/test/__tests__/superconduct_blessing.test.tsx involving Heizou's one
      this.mutate({ type: "clearPhaseLogs" });
      const replacementEventArg = new PlayerEventArg(this.state, who);
      const replacementSkill =
        this.skillResolver.findReplacementSkill(replacementEventArg);
      if (replacementSkill) {
        this.stateMutator.log(
          DetailLogType.Other,
          `Found replaced action from ${stringifyState(
            replacementSkill.caller,
          )}`,
        );
        await this.resolveSkill(replacementSkill, replacementEventArg);
        this.mutate({
          type: "switchTurn",
        });
      } else {
        const actions = await this.availableActions();
        const { chosenActionIndex, usedDice } = await this.rpc(who, "action", {
          action: actions.map(exposeAction),
        });
        if (chosenActionIndex < 0 || chosenActionIndex >= actions.length) {
          throw new GiTcgIoError(who, `User chosen index out of range`);
        }
        const actionInfo = actions[chosenActionIndex];
        if (actionInfo.validity !== ActionValidity.VALID) {
          throw new GiTcgIoError(
            who,
            `User-selected action is invalid: ${
              ActionValidity[actionInfo.validity]
            }`,
          );
        }
        // 第一遍确认玩家选择的骰子确实存在；此时不存在为 player 负责的 IoError
        const selectedDice = [...player().dice];
        for (const type of usedDice) {
          const idx = selectedDice.indexOf(type as DiceType);
          if (idx === -1) {
            throw new GiTcgIoError(
              who,
              `Selected dice ${type} doesn't found in player`,
            );
          }
          selectedDice.splice(idx, 1);
        }
        await this.resolveEvent("modifyAction0", actionInfo.eventArg);
        await this.resolveEvent("modifyAction1", actionInfo.eventArg);
        await this.resolveEvent("modifyAction2", actionInfo.eventArg);
        await this.resolveEvent("modifyAction3", actionInfo.eventArg);
        await this.resolveEvent("modifyAction4", actionInfo.eventArg);

        // 检查骰子
        if (!checkDice(actionInfo.cost, usedDice as DiceType[])) {
          throw new GiTcgIoError(
            who,
            `Selected dice doesn't meet requirement:\nRequired: ${JSON.stringify(
              Object.fromEntries(actionInfo.cost.entries()),
            )}, selected: ${JSON.stringify(usedDice)}`,
          );
        }
        if (
          !this.players[who].config.allowTuningAnyDice &&
          actionInfo.type === "elementalTuning" &&
          (usedDice[0] === DiceType.Omni || usedDice[0] === actionInfo.result)
        ) {
          throw new GiTcgIoError(
            who,
            `Elemental tuning cannot use omni dice or active character's element`,
          );
        }
        // 消耗骰子，同时第二遍检查骰子存在性；
        // 由于 modifyAction 级联结算可能已（意外地合法）消耗所选骰子，根据 config 决定如何处理
        const operatingDice = [...player().dice];
        let shouldConsumeDice = true;
        let skipAction = false;
        for (const type of usedDice) {
          const idx = operatingDice.indexOf(type as DiceType);
          if (idx === -1) {
            const behavior = this.state.config.unexpectedInsufficientDice;
            if (behavior === "throw") {
              throw new GiTcgCoreConflictError(
                `Due to action modification, selected dice ${type} doesn't found in player ${who}. Current dice: ${JSON.stringify(player().dice)}`,
              );
            }
            console?.warn?.(
              `Selected dice ${JSON.stringify(usedDice)} were consumed during action modification; applying unexpectedInsufficientDice: ${behavior}`,
            );
            shouldConsumeDice = false;
            skipAction = behavior === "skipAction";
            break;
          }
          operatingDice.splice(idx, 1);
        }
        if (shouldConsumeDice) {
          this.mutate({
            type: "resetDice",
            who,
            value: operatingDice,
            reason: "consume",
          });
          // 消耗能量
          const requiredEnergy = actionInfo.cost.get(DiceType.Energy) ?? 0;
          const currentEnergy = activeCh().variables.energy;
          if (requiredEnergy > 0) {
            if (currentEnergy < requiredEnergy) {
              throw new GiTcgIoError(
                who,
                `Active character does not have enough energy`,
              );
            }
            this.mutate({
              type: "modifyEntityVar",
              oldValue: 0,
              state: activeCh(),
              varName: "energy",
              value: currentEnergy - requiredEnergy,
              direction: "decrease",
            });
          }
          // 消耗秘传揭令
          const requiredLegend = actionInfo.cost.get(DiceType.Legend) ?? 0;
          if (requiredLegend > 0) {
            if (player().legendUsed) {
              throw new GiTcgIoError(who, `Player has already used legend`);
            }
            this.mutate({
              type: "setPlayerFlag",
              who,
              flagName: "legendUsed",
              value: true,
            });
          }
        }
        if (!skipAction) {
          switch (actionInfo.type) {
            case "useSkill": {
              const callerArea = getEntityArea(this.state, activeCh().id);
              await this.resolveEvent(
                "onBeforeUseSkill",
                new UseSkillEventArg(this.state, callerArea, actionInfo.skill),
              );
              await this.resolveSkill(actionInfo.skill, {
                targets: actionInfo.targets,
              });
              await this.resolveEvent(
                "onUseSkill",
                new UseSkillEventArg(this.state, callerArea, actionInfo.skill),
              );
              break;
            }
            case "playCard": {
              const card = actionInfo.skill.caller;
              await this.resolveEvent(
                "onBeforePlayCard",
                new PlayCardEventArg(this.state, actionInfo),
              );
              // 无效化
              if (actionInfo.willBeEffectless) {
                this.mutate({
                  type: "removeEntity",
                  from: { who, type: "hands", cardId: card.id },
                  oldState: card,
                  reason: "eventCardPlayNoEffect",
                });
              } else {
                await this.resolveSkill(actionInfo.skill, {
                  targets: actionInfo.targets,
                });
              }
              await this.resolveEvent(
                "onPlayCard",
                new PlayCardEventArg(this.state, actionInfo),
              );
              break;
            }
            case "switchActive": {
              await this.switchActive(who, actionInfo.to, actionInfo.fast);
              break;
            }
            case "elementalTuning": {
              const tuneCardEventArg = new DisposeEventArg(
                this.state,
                actionInfo.card,
                "elementalTuning",
                { who, type: "hands", cardId: actionInfo.card.id },
                null,
              );
              this.mutate({
                type: "removeEntity",
                from: { who, type: "hands", cardId: actionInfo.card.id },
                oldState: actionInfo.card,
                reason: "elementalTuning",
              });
              const targetDice = actionInfo.result;
              this.mutate({
                type: "resetDice",
                who,
                value: sortDice(player(), [...player().dice, targetDice]),
                reason: "elementalTuning",
                conversionTargetHint: targetDice,
              });
              await this.resolveEvent("onDispose", tuneCardEventArg);
              break;
            }
            case "declareEnd": {
              this.mutate({
                type: "setPlayerFlag",
                who,
                flagName: "declaredEnd",
                value: true,
              });
              await this.resolveEvent(
                "onDeclareEnd",
                new PlayerEventArg(this.state, who),
              );
              break;
            }
          }
          await this.resolveEvent(
            "onAction",
            new ActionEventArg(this.state, actionInfo),
          );
        }
        if (!actionInfo.fast) {
          this.mutate({
            type: "switchTurn",
          });
        }
      }
    }
    if (
      this.state.players[0].declaredEnd &&
      this.state.players[1].declaredEnd
    ) {
      // 进入结束阶段时，清空双方的宣布结束 flag。
      // 这会完全模拟“看到那小子挣钱”在结束阶段仍然触发生骰的行为
      // 也会保证“自由的新风”在结束阶段可以生效使下回合连续行动一次
      // 参见 test package 的 fresh_wind_of_freedom.test.tsx
      for (const who of [0, 1] as const) {
        this.mutate({
          type: "setPlayerFlag",
          who,
          flagName: "declaredEnd",
          value: false,
        });
      }
      return "end";
    } else {
      return "action";
    }
  }
  private async endPhase(): Promise<PhaseType> {
    using l = this.stateMutator.subLog(
      DetailLogType.Phase,
      `In end phase (round ${this.state.roundNumber}, turn ${this.state.currentTurn}):`,
    );
    await this.resolveEvent("onEndPhase", new EventArg(this.state));
    for (const who of [this.state.currentTurn, flip(this.state.currentTurn)]) {
      await this.immediateOperations.drawCards(who, 2);
    }
    await this.resolveEvent("onRoundEnd", new EventArg(this.state));
    for (const who of [0, 1] as const) {
      this.mutate({
        type: "setPlungingStatus",
        who,
        value: PlungingStatus.NONE,
      });
      this.mutate({
        type: "setPlayerFlag",
        who,
        flagName: "hasDefeated",
        value: false,
      });
    }
    this.mutate({
      type: "clearRoundLogs",
    });
    this.mutate({
      type: "stepRound",
    });
    if (this.state.roundNumber >= this.config.maxRoundsCount) {
      return "gameEnd";
    } else {
      return "roll";
    }
  }

  async availableActions(): Promise<PreparedAction[]> {
    const who = this.state.currentTurn;
    const player = this.state.players[who];
    const activeCh = player.characters[getActiveCharacterIndex(player)];
    const result: ActionInfo[] = [];

    // Skills
    const skillDisabled = isSkillDisabled(activeCh);
    for (const { caller, skill } of initiativeSkillsOfPlayer(player)) {
      const skillInfo: InitiativeSkillInfo = {
        caller,
        definition: skill,
        requestBy: null,
      };
      const actionInfoBase = {
        type: "useSkill" as const,
        who,
        skill: skillInfo,
        targets: [],
        fast: skill.initiativeSkillConfig.shouldFast,
        originalFast: skill.initiativeSkillConfig.shouldFast,
        cost: skill.initiativeSkillConfig.requiredCost,
        originalCost: skill.initiativeSkillConfig.requiredCost,
        autoSelectedDice: [],
      };
      if (skillDisabled) {
        const fakeActionInfo: ActionInfo = {
          ...actionInfoBase,
          validity: ActionValidity.DISABLED,
        };
        result.push(fakeActionInfo);
        continue;
      }
      const allTargets = (0, skill.initiativeSkillConfig.getTarget)(
        createQueryOperations(this.stateMutator),
        skillInfo,
      );
      if (allTargets.length === 0) {
        const fakeActionInfo: ActionInfo = {
          ...actionInfoBase,
          validity: ActionValidity.NO_TARGET,
        };
        result.push(fakeActionInfo);
        continue;
      }
      for (const arg of allTargets) {
        if (
          !(0, skill.filter)(
            createQueryOperations(this.stateMutator),
            skillInfo,
            arg,
          )
        ) {
          const fakeActionInfo: ActionInfo = {
            ...actionInfoBase,
            validity: ActionValidity.CONDITION_NOT_MET,
          };
          result.push(fakeActionInfo);
          continue;
        }
        const actionInfo: ActionInfo = {
          ...actionInfoBase,
          targets: arg.targets,
          validity: ActionValidity.VALID,
        };
        result.push(actionInfo);
      }
    }

    // Cards & Elemental Tuning
    const defaultTunedToType = elementOfCharacter(activeCh.definition);
    for (const card of player.hands) {
      let allTargets: InitiativeSkillEventArg[];
      const {
        disableTuning,
        willBeEffectless,
        shouldFast,
        requiredCost,
        tunedToType = defaultTunedToType,
      } = applyAttachmentModifications(this.state, card);
      const skillDef = playSkillOfCard(card.definition);
      if (skillDef) {
        const skillInfo: PlayCardSkillInfo = {
          caller: card,
          definition: skillDef,
          requestBy: null,
        };
        const actionInfoBase = {
          type: "playCard" as const,
          who,
          skill: skillInfo,
          cost: requiredCost,
          originalCost: requiredCost,
          fast: shouldFast,
          originalFast: shouldFast,
          autoSelectedDice: [],
          targets: [],
          willBeEffectless,
        };
        allTargets = getPlayCardTargetCandidates(
          createQueryOperations(this.stateMutator),
          who,
          skillInfo,
        );
        if (allTargets.length === 0) {
          const fakeActionInfo: ActionInfo = {
            ...actionInfoBase,
            validity: ActionValidity.NO_TARGET,
          };
          result.push(fakeActionInfo);
        } else {
          for (const arg of allTargets) {
            if (
              !(0, skillDef.filter)(
                createQueryOperations(this.stateMutator),
                skillInfo,
                arg,
              )
            ) {
              const fakeActionInfo: ActionInfo = {
                ...actionInfoBase,
                validity: ActionValidity.CONDITION_NOT_MET,
              };
              result.push(fakeActionInfo);
              continue;
            }
            const actionInfo: ActionInfo = {
              ...actionInfoBase,
              targets: arg.targets,
              validity: ActionValidity.VALID,
            };
            result.push(actionInfo);
          }
        }
      } else {
        console?.warn?.(
          `Card ${card.definition.id} has no play skill defined.`,
        );
      }

      result.push({
        type: "elementalTuning" as const,
        card,
        who,
        result: tunedToType,
        allowTuningAnyDice: this.players[who].config.allowTuningAnyDice,
        fast: true,
        originalFast: true,
        cost: VOID_1_DICE_REQUIREMENT,
        originalCost: VOID_1_DICE_REQUIREMENT,
        autoSelectedDice: [],
        validity: disableTuning
          ? ActionValidity.DISABLED
          : ActionValidity.VALID,
      });
    }

    // Switch Active
    result.push(
      ...player.characters
        .filter((ch) => ch.variables.alive && ch.id !== activeCh.id)
        .map((ch) => ({
          type: "switchActive" as const,
          who,
          from: activeCh,
          to: ch,
          fromReaction: false,
          fast: false,
          originalFast: false,
          cost: VOID_1_DICE_REQUIREMENT,
          originalCost: VOID_1_DICE_REQUIREMENT,
          autoSelectedDice: [],
          validity: ActionValidity.VALID,
        })),
    );

    // Declare End
    result.push({
      type: "declareEnd",
      who,
      fast: false,
      originalFast: false,
      cost: EMPTY_DICE_REQUIREMENT,
      originalCost: EMPTY_DICE_REQUIREMENT,
      autoSelectedDice: [],
      validity: ActionValidity.VALID,
    });

    // Add preview and apply modifyAction
    const skipError = (
      ["toleratePreview", "skipPhase"] as ErrorLevel[]
    ).includes(this.option.errorLevel);
    const actionPreviewer = new ActionPreviewer(this.state, who, skipError);
    return await Promise.all(
      result.map((a) =>
        actionPreviewer
          .modifyAndPreview(a)
          .then((a) =>
            applyAutoSelectedDiceToAction(a, player, this.players[who].config),
          ),
      ),
    );
  }

  private async rpcSwitchHands(who: 0 | 1) {
    const { removedHandIds } = await this.rpc(who, "switchHands", {});
    this.notifyOne(who, {
      $case: "switchHandsDone",
      who,
      count: removedHandIds.length,
    });
    this.notifyOne(flip(who), {
      $case: "switchHandsDone",
      who,
      count: removedHandIds.length,
    });
    return removedHandIds;
  }

  private async rpcReroll(who: 0 | 1) {
    const { diceToReroll } = await this.rpc(who, "rerollDice", {});
    this.notifyOne(who, {
      $case: "rerollDone",
      who,
      count: diceToReroll.length,
    });
    this.notifyOne(flip(who), {
      $case: "rerollDone",
      who,
      count: 0,
    });
    return diceToReroll;
  }

  private async rpcSelectOption(
    who: 0 | 1,
    prompt: string,
    options: readonly Readonly<SelectOption>[],
  ) {
    const { selectedIndex } = await this.rpc(who, "selectOption", {
      prompt,
      options: [...options],
    });
    if (selectedIndex < 0 || selectedIndex >= options.length) {
      throw new GiTcgIoError(who, "Selected option not in candidates");
    }
    const option = options[selectedIndex];
    const notification = {
      $case: "selectOptionDone" as const,
      who,
      selectedTitle: option.title ?? option.text,
      selectedImage: option.image,
    };
    this.notifyOne(who, {
      ...notification,
      prompt,
      selectedIndex,
      selectedKey: option.key,
    });
    this.notifyOne(flip(who), notification);
    return selectedIndex;
  }

  private async rpcSelectCard(who: 0 | 1, candidateDefinitionIds: number[]) {
    const { selectedDefinitionId } = await this.rpc(who, "selectCard", {
      candidateDefinitionIds,
    });
    if (!candidateDefinitionIds.includes(selectedDefinitionId)) {
      throw new GiTcgIoError(who, `Selected card not in candidates`);
    }
    this.notifyOne(who, {
      $case: "selectCardDone",
      who,
      selectedDefinitionId,
    });
    this.notifyOne(flip(who), {
      $case: "selectCardDone",
      who,
      selectedDefinitionId: 0,
    });
    return selectedDefinitionId;
  }

  private async switchActive(
    who: 0 | 1,
    to: CharacterState,
    fast: boolean | null,
  ) {
    await this.immediateOperations.switchActive(who, to, { fast });
  }

  private async resolveSkill(skillInfo: SkillInfo, arg: SkillInvocationArg) {
    await this.skillResolver.resolveSkill(skillInfo, arg);
    this.interruptIfGameEnded();
  }
  private async resolveEvent(...event: EventOrRequest) {
    await this.skillResolver.resolveEvents(event);
    this.interruptIfGameEnded();
  }
  private interruptIfGameEnded() {
    if (this.state.phase === "gameEnd") {
      throw new GameEndInterrupt();
    }
  }
}

export function mergeGameConfigWithDefault(
  config?: Partial<GameConfig>,
): GameConfig {
  config = JSON.parse(JSON.stringify(config ?? {}));
  return {
    ...getDefaultGameConfig(),
    ...config,
  };
}
