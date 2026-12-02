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

import {
  DamageType,
  DiceType,
  PbHealKind,
  PbReactionType,
  PbSwitchActiveFromAction,
  Reaction,
  type ExposedMutation,
  type SelectOption,
} from "@gi-tcg/typings";
import type {
  AnyState,
  AttachmentState,
  CharacterState,
  EntityType,
  GameState,
} from "./base/state";
import { DetailLogType, type IDetailLogger } from "./log";
import {
  type CreateEntityM,
  type MoveEntityM,
  type RemoveEntityM,
  type Mutation,
  type StepIdM,
  type StepRandomM,
  applyMutation,
  stringifyMutation,
} from "./base/mutation";
import {
  type EntityState,
  StateSymbol,
  PlungingStatus,
  stringifyState,
} from "./base/state";
import {
  allEntitiesAtArea,
  assertValidActionCard,
  getActiveCharacterIndex,
  getEntityArea,
  getEntityById,
  getInsertedStateVariables,
  shouldEnterOverride,
  sortDice,
  type CreateEntityOptions,
  type InsertEntityOptions,
} from "./utils";
import {
  GiTcgCoreInternalError,
  GiTcgDataError,
  GiTcgIoError,
  GiTcgIoNotProvideError,
} from "./error";
import {
  BeforeVariableEventArg,
  type VariableValueChangeInfo,
  type DamageInfo,
  HealEventArg,
  GenericModifyDamageEventArg,
  GenericModifyHealEventArg,
  HandCardInsertedEventArg,
  type HealInfo,
  type HealKind,
  ModifyReactionEventArg,
  ReactionEventArg,
  type ReactionInfo,
  type SelectCardInfo,
  type SkillInfo,
  type StateMutationAndExposedMutation,
  type SwitchActiveInfo,
  type EventAndRequest,
} from "./base/skill";
import {
  type EntityArea,
  type EntityDefinition,
  stringifyEntityArea,
} from "./base/entity";
import { getReaction, type NontrivialDamageType } from "./base/reaction";
import { getReactionDescription, type ReactionDefinition } from "./reaction";
import { exposeHealKind } from "./io";
import type { AttachmentDefinition } from "./base/attachment";
import type { LunarReaction } from "@gi-tcg/typings";
import { EventQueue } from "./event_queue";
import { VARIABLE_NAME_CAN_EMIT_EVENTS } from "./runtime/skill";

export interface NotifyOption {
  /** 即便没有积攒的 mutations，也执行 `onNotify`。适用于首次通知。 */
  readonly force?: boolean;
  readonly canResume?: boolean;
  readonly mutations?: readonly ExposedMutation[];
}

export interface InternalPauseOption {
  readonly state: GameState;
  readonly canResume: boolean;
  /** 自上次通知后，对局状态发生的所有变化 */
  readonly stateMutations: readonly Mutation[];
}
export interface InternalNotifyOption extends InternalPauseOption {
  /** 上层传入的其他变化（可直接输出前端） */
  readonly exposedMutations: readonly ExposedMutation[];
}

export interface MutatorConfig {
  /**
   * 详细日志输出器。
   */
  readonly logger?: IDetailLogger;

  /**
   * `notify` 时调用的接口。
   */
  readonly onNotify: (opt: InternalNotifyOption) => void;

  /**
   * `pause` 时调用的接口。
   */
  readonly onPause: (opt: InternalPauseOption) => Promise<void>;

  readonly howToSwitchHands?: (who: 0 | 1) => Promise<number[]>;
  readonly howToReroll?: (who: 0 | 1) => Promise<number[]>;
  readonly howToSelectCard?: (who: 0 | 1, cards: number[]) => Promise<number>;
  readonly howToSelectOption?: (
    who: 0 | 1,
    prompt: string,
    options: readonly Readonly<SelectOption>[],
  ) => Promise<number>;
  readonly howToChooseActive?: (
    who: 0 | 1,
    candidates: number[],
  ) => Promise<number>;
}

export interface InsertEntityResult {
  /** 若重复入场，给出被覆盖的原实体状态 */
  readonly oldState: EntityState | null;
  /** 若成功入场，给出新建的实体状态 */
  readonly newState: EntityState | null;
}

export interface SwitchActiveOption {
  readonly via?: SkillInfo;
  readonly fast?: boolean | null;
  readonly fromReaction?: Reaction | null;
}

export interface DamageOption {
  readonly via: SkillInfo;
  readonly enabledLunarReactions: readonly LunarReaction[];
}
export interface ApplyOption extends DamageOption {
  readonly fromDamage: DamageInfo | null;
}

export interface InternalHealOption {
  via: SkillInfo;
  kind: HealKind;
}

export interface DisposeOption {
  reason?: RemoveEntityM["reason"];
  /**
   * 是否直接弃置。
   *
   * 默认情况下，在弃置目标有 usage 的前提下，会先清空 usage 后再弃置，从而正确触发那夏镇等；
   * 在部分系统内置结算中（如弃置已有支援区实体以打出支援牌时）不适用，此时需设置 `direct: true`
   */
  direct?: boolean;
}

export interface InternalDisposeOption extends DisposeOption {
  via: SkillInfo;
}

export type InsertHandPayload =
  | (CreateEntityM & {
      target: { type: "hands" };
    })
  | (MoveEntityM & {
      target: { type: "hands" };
    });

export type InsertPilePayload =
  Omit<CreateEntityM, "targetIndex"> | Omit<MoveEntityM, "targetIndex">;

export interface InsertHandCardOption {
  /** 临时放入手牌以直接打出，跳过爆牌及加入手牌事件。 */
  forImmediatePlay?: boolean;
}

export type InsertPileStrategy =
  | "top"
  | "bottom"
  | "random"
  | "spaceAround"
  | `topRange${number}`
  | `topIndex${number}`;

type MaybeConsole = {
  log?: (...data: unknown[]) => void;
  warn?: (...data: unknown[]) => void;
  error?: (...data: unknown[]) => void;
  trace?: () => void;
};

declare global {
  var console: MaybeConsole | undefined;
}

/**
 * 管理一个状态和状态的修改；同时也进行日志管理。
 *
 * - 当状态发生修改时，向日志输出；
 * - `notify` 方法会附加所有的修改信息。
 */
export class StateMutator {
  private _state: GameState;
  private readonly areaCache = new Map<number, EntityArea>();
  private _mutationsToBeNotified: Mutation[] = [];
  private _mutationsToBePause: Mutation[] = [];

  constructor(
    initialState: GameState,
    public readonly config: MutatorConfig,
  ) {
    this._state = initialState;
  }

  get state() {
    return this._state;
  }
  get logger() {
    return this.config.logger;
  }

  /**
   * Reset state with `newState`, notify mutations specified in `withMutations`.
   * @param newState
   * @param withMutations
   * @param notifyOpt
   */
  resetState(
    newState: GameState,
    withMutations: StateMutationAndExposedMutation,
    notifyOpt?: Omit<NotifyOption, "mutations">,
  ) {
    if (this._mutationsToBeNotified.length > 0) {
      console?.warn?.("Resetting state with pending mutations not notified");
      console?.warn?.(this._mutationsToBeNotified);
      console?.trace?.();
      // debugger;
    }
    if (newState !== this._state) {
      this._state = newState;
      this._mutationsToBeNotified = [...withMutations.stateMutations];
      this._mutationsToBePause.push(...withMutations.stateMutations);
      this.areaCache.clear();
    }
    this.notify({
      ...notifyOpt,
      mutations: withMutations.exposedMutations,
    });
  }

  log(type: DetailLogType, value: string): void {
    return this.config.logger?.log(type, value);
  }
  subLog(type: DetailLogType, value: string) {
    return this.config.logger?.subLog(type, value);
  }

  public getEntityArea(id: number): EntityArea {
    let area = this.areaCache.get(id);
    if (!area) {
      area = getEntityArea(this.state, id);
      this.areaCache.set(id, area);
    }
    return area;
  }

  private invalidateAreaCache(state: AnyState) {
    this.areaCache.delete(state.id);
    for (const entity of "entities" in state ? state.entities : []) {
      this.invalidateAreaCache(entity);
    }
    for (const attachment of "attachments" in state ? state.attachments : []) {
      this.invalidateAreaCache(attachment);
    }
  }

  mutate(mutation: Mutation) {
    this._state = applyMutation(this.state, mutation);
    const str = stringifyMutation(mutation);
    if (str) {
      this.log(DetailLogType.Mutation, str);
    }
    this._mutationsToBeNotified.push(mutation);
    this._mutationsToBePause.push(mutation);
    if (mutation.type === "moveEntity") {
      this.invalidateAreaCache(mutation.value);
    } else if (mutation.type === "removeEntity") {
      this.invalidateAreaCache(mutation.oldState);
    }
  }

  private createNotifyInternalOption(opt: NotifyOption): InternalNotifyOption {
    const result = {
      state: this.state,
      canResume: opt.canResume ?? false,
      stateMutations: this._mutationsToBeNotified,
      exposedMutations: opt.mutations ?? [],
    };
    this._mutationsToBeNotified = [];
    return result;
  }
  private createPauseInternalOption(opt: NotifyOption): InternalPauseOption {
    const result = {
      state: this.state,
      canResume: opt.canResume ?? false,
      stateMutations: this._mutationsToBePause,
      exposedMutations: opt.mutations ?? [],
    };
    this._mutationsToBePause = [];
    return result;
  }

  notify(opt: NotifyOption = {}) {
    const internalOpt = this.createNotifyInternalOption(opt);
    if (
      opt.force ||
      internalOpt.stateMutations.length > 0 ||
      internalOpt.exposedMutations.length > 0
    ) {
      this.config.onNotify(internalOpt);
    }
  }
  async notifyAndPause(opt: NotifyOption = {}) {
    this.notify(opt);
    const internalPauseOpt = this.createPauseInternalOption(opt);
    await this.config.onPause(internalPauseOpt);
  }

  stepRandom(): number {
    const mut: StepRandomM = {
      type: "stepRandom",
      value: 0,
    };
    this.mutate(mut);
    return mut.value;
  }
  stepId(): number {
    const mut: StepIdM = {
      type: "stepId",
      value: 0,
    };
    this.mutate(mut);
    return mut.value;
  }

  random<T>(items: readonly T[]): T {
    return items[this.stepRandom() % items.length];
  }
  private shuffleTail<T>(items: readonly T[], count: number): T[] {
    const itemsCopy = [...items];
    const stopIndex = Math.max(0, itemsCopy.length - count);
    for (let i = itemsCopy.length - 1; i >= stopIndex; i--) {
      const j = this.stepRandom() % (i + 1);
      [itemsCopy[i], itemsCopy[j]] = [itemsCopy[j], itemsCopy[i]];
    }
    return itemsCopy;
  }
  shuffle<T>(items: readonly T[]): T[] {
    return this.shuffleTail(items, items.length);
  }
  randomSubset<T>(items: readonly T[], count: number): T[] {
    if (count <= 0) return [];
    const partiallyShuffled = this.shuffleTail(
      items,
      Math.min(count, items.length),
    );
    return partiallyShuffled.slice(-count);
  }

  randomDice(count: number, alwaysOmni?: boolean): readonly DiceType[] {
    if (alwaysOmni) {
      return new Array<DiceType>(count).fill(DiceType.Omni);
    }
    const result: DiceType[] = [];
    for (let i = 0; i < count; i++) {
      result.push((this.stepRandom() % 8) + 1);
    }
    return result;
  }

  withImmediatePrimitives(
    handleEvents: (events: readonly EventAndRequest[]) => void | Promise<void>,
  ): IImmediatePrimitiveExecutor {
    const wrap =
      <Args extends unknown[], Result>(
        operation: (this: PrimitiveExecutor, ...args: Args) => Result,
      ) =>
      async (...args: Args) => {
        const batch = new PrimitiveExecutor(this);
        const result = await operation.apply(batch, args);
        await handleEvents(batch.events.finish("simple").emittedEvents);
        return result;
      };
    const wrappedOps: any = Object.create(null);
    for (const [key, { value }] of Object.entries(
      Object.getOwnPropertyDescriptors(PrimitiveExecutor.prototype),
    )) {
      if (key !== "constructor" && typeof value === "function") {
        wrappedOps[key] = wrap(value as any);
      }
    }
    return wrappedOps;
  }

  withSessionPrimitives(): ISessionPrimitiveExecutor {
    return new PrimitiveExecutor(this);
  }
}

/**
 * Apply primitive operations (e.g. switchActive etc.)
 * based on an EventQueue and an underlying StateMutator.
 */
class PrimitiveExecutor {
  readonly events: EventQueue;

  constructor(readonly mutator: StateMutator) {
    this.events = new EventQueue(this);
  }

  private get state() {
    return this.mutator.state;
  }

  dispose(
    target: AnyState,
    { reason = "unspecified", direct, via }: InternalDisposeOption,
  ) {
    target = getEntityById(this.state, target.id);
    if (target.definition.type === "character") {
      throw new GiTcgDataError(
        `Character caller cannot be disposed. You may forget an argument when calling \`dispose\``,
      );
    }
    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Dispose ${stringifyState(target)} for ${reason}`,
    );
    if (
      !direct &&
      target.definition.type !== "attachment" &&
      target.variables.usage &&
      target.variables.usage > 0 &&
      target.definition.disposeWhenUsageIsZero
    ) {
      const oldValue = target.variables.usage;
      this.setVariable(
        target,
        {
          varName: "usage",
          oldValue,
          newValue: 0,
          diffValue: -oldValue,
          direction: "decrease",
          cancelled: false,
        },
        via,
      );
      target = getEntityById(this.state, target.id);
    }
    this.events.emit(
      "onDispose",
      this.state,
      target as EntityState,
      reason,
      getEntityArea(this.state, target.id),
      via,
    );
    this.mutator.mutate({
      type: "removeEntity",
      from: getEntityArea(this.state, target.id),
      oldState: target,
      reason,
    });
  }

  setVariable(target: AnyState, info: VariableValueChangeInfo, via: SkillInfo) {
    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Set ${stringifyState(target)}'s variable ${info.varName} to ${
        info.newValue
      } (diff: ${info.diffValue}, direction: ${info.direction})`,
    );

    let state = getEntityById(this.state, target.id);
    if (VARIABLE_NAME_CAN_EMIT_EVENTS.includes(info.varName)) {
      const modifyEventArg = new BeforeVariableEventArg(
        this.state,
        state,
        info,
      );
      this.events.handleInlineEvent(
        via,
        "modifyChangeVariable",
        modifyEventArg,
      );
      info = modifyEventArg.info;
      if (info.cancelled) {
        return;
      }
    }
    this.mutator.mutate({
      type: "modifyEntityVar",
      oldValue: 0,
      state,
      varName: info.varName,
      value: info.newValue,
      direction: info.direction,
    });
    state = getEntityById(this.state, target.id);
    this.events.emit("onChangeVariable", this.state, state, info);
  }

  private recordReaction(info: ReactionInfo) {
    const reactionEvent = new ReactionEventArg(this.state, info);
    this.mutator.mutate({ type: "pushPhaseReactionLog", reactionEvent });
    this.events.emit("onReaction", reactionEvent);
  }

  apply(target: CharacterState, type: NontrivialDamageType, opt: ApplyOption) {
    if (!target.variables.alive) {
      return;
    }
    const aura = target.variables.aura;
    const { newAura, reaction } = getReaction({
      type,
      targetAura: aura,
      enabledLunarReactions: opt.enabledLunarReactions,
    });
    const applyAura = () => {
      this.mutator.mutate({
        type: "modifyEntityVar",
        oldValue: 0,
        state: target,
        varName: "aura",
        value: newAura,
        direction: null,
      });
      if (!opt.fromDamage) {
        this.mutator.notify({
          mutations: [
            {
              $case: "applyAura",
              elementType: type,
              targetId: target.id,
              targetDefinitionId: target.definition.id,
              reactionType: reaction ?? PbReactionType.UNSPECIFIED,
              oldAura: aura,
              newAura,
            },
          ],
        });
      }
    };
    if (reaction !== null) {
      this.mutator.log(
        DetailLogType.Other,
        `Apply reaction ${reaction} to ${stringifyState(target)}`,
      );
      const reactionInfo: ReactionInfo = {
        target: target,
        type: reaction,
        via: opt.via,
        fromDamage: opt.fromDamage,
      };
      // Damage queues its reaction before the remaining damage modifiers; only record for pure applies.
      if (!opt.fromDamage) {
        this.recordReaction(reactionInfo);
      }
      const modifyReactionEvent = new ModifyReactionEventArg(
        this.state,
        reactionInfo,
      );
      this.events.handleInlineEvent(
        opt.via,
        "modifyReaction",
        modifyReactionEvent,
      );
      if (!modifyReactionEvent._cancelApplyAura) {
        applyAura();
      }
      let reactionDescription: ReactionDefinition | null;
      if (
        !modifyReactionEvent._cancelCoreEffects &&
        (reactionDescription = getReactionDescription(reaction))
      ) {
        this.events.executeInlineSkill(
          opt.via,
          opt.via.caller,
          reactionDescription,
          modifyReactionEvent,
        );
      }
    } else {
      applyAura();
    }
  }

  heal(value: number, targetState: CharacterState, opt: InternalHealOption) {
    const damageType = DamageType.Heal;
    if (!targetState.variables.alive) {
      if (opt.kind === "revive") {
        this.mutator.log(
          DetailLogType.Other,
          `Before healing ${stringifyState(targetState)}, revive him.`,
        );
        this.mutator.mutate({
          type: "modifyEntityVar",
          oldValue: 0,
          state: targetState,
          varName: "alive",
          value: 1,
          direction: "increase",
        });
        this.events.emit("onRevive", this.state, targetState);
      } else {
        // Cannot apply non-revive heal on a dead character
        return;
      }
    } else if (
      (targetState.variables.health === 0) !==
      (opt.kind === "immuneDefeated")
    ) {
      throw new GiTcgCoreInternalError(
        `Cannot apply heal kind '${opt.kind}' on character with health ${targetState.variables.health}.`,
      );
    }
    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Heal ${value} to ${stringifyState(targetState)}`,
    );
    const targetInjury =
      targetState.variables.maxHealth - targetState.variables.health;
    const finalValue = Math.min(value, targetInjury);

    const healId = this.mutator.stepId();
    let healInfo: HealInfo = {
      id: healId,
      type: damageType,
      cancelled: false,
      expectedValue: value,
      value: finalValue,
      healKind: opt.kind,
      source: opt.via.caller,
      via: opt.via,
      target: targetState,
    };
    const modifier = new GenericModifyHealEventArg(this.state, healInfo);
    for (const eventName of ["modifyHeal0", "modifyHeal1"] as const) {
      this.events.handleInlineEvent(opt.via, eventName, modifier);
    }
    if (modifier.cancelled) {
      return;
    }
    healInfo = modifier.healInfo;
    const newHealth =
      opt.kind === "immuneDefeated"
        ? healInfo.value
        : targetState.variables.health + healInfo.value;
    this.mutator.mutate({
      type: "modifyEntityVar",
      oldValue: 0,
      state: targetState,
      varName: "health",
      value: newHealth,
      direction: "increase",
    });
    this.mutator.notify({
      mutations: [
        {
          $case: "damage",
          damageType: healInfo.type,
          sourceId: opt.via.caller.id,
          sourceDefinitionId: opt.via.caller.definition.id,
          value: healInfo.value,
          targetId: targetState.id,
          targetDefinitionId: targetState.definition.id,
          isSkillMainDamage: false,
          reactionType: PbReactionType.UNSPECIFIED,
          causeDefeated: false,
          oldAura: targetState.variables.aura,
          newAura: targetState.variables.aura,
          oldHealth: targetState.variables.health,
          newHealth: targetState.variables.health + healInfo.value,
          healKind: exposeHealKind(healInfo.healKind),
        },
      ],
    });
    this.events.emit("onDamageOrHeal", this.state, healInfo, "HEAL");
  }

  damage(damageInfo: DamageInfo, opt: DamageOption) {
    const target = damageInfo.target;
    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Deal ${damageInfo.value} [damage:${
        damageInfo.type
      }] damage to ${stringifyState(target)}`,
    );
    if (damageInfo.type !== DamageType.Piercing) {
      const modifier = new GenericModifyDamageEventArg(
        this.state,
        damageInfo,
        opt,
      );
      for (const eventName of [
        "modifyDamage0",
        "$REACTION",
        "modifyDamage1",
        "modifyDamage2",
        "modifyDamage3",
      ] as const) {
        if (eventName === "$REACTION") {
          const reaction = modifier.increaseDamageByReaction();
          if (reaction !== null) {
            this.recordReaction({
              type: reaction,
              target,
              via: opt.via,
              fromDamage: modifier.damageInfo,
            });
          }
        } else {
          this.events.handleInlineEvent(opt.via, eventName, modifier);
        }
      }
      damageInfo = modifier.damageInfo;
    }
    this.mutator.log(
      DetailLogType.Other,
      `Damage info: ${damageInfo.log || "(no modification)"}`,
    );
    const finalHealth = Math.max(0, target.variables.health - damageInfo.value);
    this.mutator.mutate({
      type: "modifyEntityVar",
      oldValue: 0,
      state: target,
      varName: "health",
      value: finalHealth,
      direction: "decrease",
    });
    const { newAura, reaction } = getReaction({
      ...damageInfo,
      enabledLunarReactions: opt.enabledLunarReactions,
    });
    if (target.variables.alive) {
      this.mutator.notify({
        mutations: [
          {
            $case: "damage",
            damageType: damageInfo.type,
            sourceId: damageInfo.source.id,
            sourceDefinitionId: damageInfo.source.definition.id,
            value: damageInfo.value,
            targetId: target.id,
            targetDefinitionId: target.definition.id,
            isSkillMainDamage: damageInfo.isSkillMainDamage,
            reactionType: reaction ?? PbReactionType.UNSPECIFIED,
            causeDefeated: finalHealth === 0,
            oldAura: damageInfo.targetAura,
            newAura, // FIX ME: wrong for modifyReaction calls :e.cancelApplyAura()
            oldHealth: target.variables.health,
            newHealth: finalHealth,
            healKind: PbHealKind.NOT_A_HEAL,
          },
        ],
      });
    }
    this.events.recordDamage(damageInfo, reaction, opt);
    if (
      damageInfo.type !== DamageType.Physical &&
      damageInfo.type !== DamageType.Piercing
    ) {
      this.apply(target, damageInfo.type, {
        fromDamage: damageInfo,
        ...opt,
      });
    }
    return damageInfo;
  }

  insertHandCard(payload: InsertHandPayload, opt: InsertHandCardOption = {}) {
    const who = payload.target.who;
    const reason =
      payload.type === "createEntity" ? ("create" as const) : payload.reason;
    this.mutator.mutate(payload);
    if (opt.forImmediatePlay) {
      return;
    }
    const state: EntityState = {
      ...payload.value,
      [StateSymbol]: "entity",
    };
    let overflowed = false;
    if (
      this.state.players[who].hands.length > this.state.config.maxHandsCount
    ) {
      this.mutator.mutate({
        type: "removeEntity",
        from: payload.target,
        oldState: state,
        reason: "overflow",
      });
      overflowed = true;
    }
    this.events.emit(
      "onHandCardInserted",
      this.state,
      who,
      state,
      reason,
      overflowed,
    );
  }

  drawCards(who: 0 | 1, count: number) {
    const cards: EntityState[] = [];
    for (let i = 0; i < count; i++) {
      const card = this.state.players[who].pile[0];
      if (!card) {
        break;
      }
      cards.push(card);
      this.insertHandCard({
        type: "moveEntity",
        from: { who, type: "pile", cardId: 0 },
        target: { who, type: "hands", cardId: 0 },
        value: card,
        reason: "draw",
      });
    }
    return cards;
  }

  createHandCard(
    who: 0 | 1,
    definition: EntityDefinition,
    opt: InsertHandCardOption = {},
  ) {
    if (
      !(["support", "equipment", "eventCard"] as EntityType[]).includes(
        definition.type,
      )
    ) {
      throw new GiTcgDataError(
        `Cannot create entity of type '${definition.type}' in hand.`,
      );
    }
    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Create hand card [card:${definition.id}]`,
    );
    const cardState: EntityState = {
      [StateSymbol]: "entity",
      id: 0,
      definition,
      variables: Object.fromEntries(
        Object.entries(definition.varConfigs).map(
          ([name, { initialValue }]) => [name, initialValue] as const,
        ),
      ),
      attachments: [],
    };
    this.insertHandCard(
      {
        type: "createEntity",
        target: { who, type: "hands", cardId: 0 },
        value: cardState,
      },
      opt,
    );
    return cardState;
  }

  insertPileCards(
    payloads: InsertPilePayload[],
    strategy: InsertPileStrategy,
    who: 0 | 1,
  ) {
    const target: EntityArea = { who, type: "pile", cardId: 0 };
    const player = this.state.players[who];
    const pileCount = player.pile.length;
    payloads = payloads.slice(
      0,
      Math.max(0, this.state.config.maxPileCount - pileCount),
    );
    if (payloads.length === 0) {
      return;
    }
    const count = payloads.length;
    switch (strategy) {
      case "top":
        for (const mut of payloads) {
          this.mutator.mutate({
            ...mut,
            target,
            targetIndex: 0,
          });
        }
        break;
      case "bottom":
        for (const mut of payloads) {
          const targetIndex = player.pile.length;
          this.mutator.mutate({
            ...mut,
            target,
            targetIndex,
          });
        }
        break;
      case "random":
        for (let i = 0; i < count; i++) {
          const randomValue = this.mutator.stepRandom();
          const index = randomValue % (player.pile.length + 1);
          this.mutator.mutate({
            ...payloads[i],
            target,
            targetIndex: index,
          });
        }
        break;
      case "spaceAround":
        const spaces = count + 1;
        const step = Math.floor(player.pile.length / spaces);
        const rest = player.pile.length % spaces;
        for (let i = 0, j = step; i < count; i++, j += step) {
          if (i < rest) {
            j++;
          }
          this.mutator.mutate({
            ...payloads[i],
            target,
            targetIndex: i + j,
          });
        }
        break;
      default: {
        if (strategy.startsWith("topRange")) {
          let range = Number(strategy.slice(8));
          if (Number.isNaN(range)) {
            throw new GiTcgDataError(`Invalid strategy ${strategy}`);
          }
          range = Math.min(range, player.pile.length);
          for (let i = 0; i < count; i++) {
            const randomValue = this.mutator.stepRandom();
            const index = randomValue % range;
            this.mutator.mutate({
              ...payloads[i],
              target,
              targetIndex: index,
            });
          }
        } else if (strategy.startsWith("topIndex")) {
          let index = Number(strategy.slice(8));
          if (Number.isNaN(index)) {
            throw new GiTcgDataError(`Invalid strategy ${strategy}`);
          }
          index = Math.min(index, player.pile.length);
          for (let i = 0; i < count; i++) {
            this.mutator.mutate({
              ...payloads[i],
              target,
              targetIndex: index,
            });
          }
        } else {
          throw new GiTcgDataError(`Invalid strategy ${strategy}`);
        }
      }
    }
  }

  insertEntityOnStage(
    stateOrDef: EntityState | { definition: EntityDefinition },
    area: EntityArea,
    via: SkillInfo,
    opt: InsertEntityOptions = {},
  ): InsertEntityResult {
    if (area.type === "hands" || area.type === "pile") {
      throw new GiTcgDataError(
        `insertEntityOnStage is for the 'on stage' area, not for hands or pile.
- For action cards, use createHandCard or insertPileCards instead.
- For attachments, use createAttachment instead.`,
      );
    }
    const { definition } = stateOrDef;

    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Insert entity [${definition.type}:${
        definition.id
      }] at ${stringifyEntityArea(area)}`,
    );
    let entitiesAtArea = allEntitiesAtArea(this.state, area) as EntityState[];
    // handle immuneControl vs disableSkill;
    // do not generate Frozen etc. on those characters
    const immuneControl = entitiesAtArea.find(
      (e) =>
        e.definition.type === "status" &&
        e.definition.tags.includes("immuneControl"),
    );
    if (
      immuneControl &&
      definition.type === "status" &&
      definition.tags.includes("disableSkill")
    ) {
      this.mutator.log(
        DetailLogType.Other,
        "Because of immuneControl, entities with disableSkill cannot be created",
      );
      return { oldState: null, newState: null };
    }
    const oldState = shouldEnterOverride(entitiesAtArea, definition);
    if (definition.conflictWith) {
      const { ids, crossCharacter } = definition.conflictWith;
      const candidates =
        crossCharacter && area.type === "characters"
          ? this.state.players[area.who].characters.flatMap((ch) => ch.entities)
          : entitiesAtArea;
      for (const entity of candidates) {
        if (
          entity.id !== oldState?.id &&
          !("id" in stateOrDef && entity.id === stateOrDef.id) &&
          ids.includes(entity.definition.id)
        ) {
          this.dispose(entity, { via });
        }
      }
      entitiesAtArea = allEntitiesAtArea(this.state, area) as EntityState[];
    }
    const newVariables = getInsertedStateVariables({
      state: this.state,
      oldState,
      newStateTemplate: stateOrDef as any,
      opt,
    });

    let newStateId: number;
    const moveFrom =
      "id" in stateOrDef ? getEntityArea(this.state, stateOrDef.id) : null;

    if (oldState) {
      if (moveFrom) {
        if (opt.moveReason !== "equip") {
          throw new GiTcgCoreInternalError(
            `Override existing state by moving entity is only allowed for reason=equip.`,
          );
        }
        this.mutator.mutate({
          type: "removeEntity",
          from: moveFrom,
          oldState: stateOrDef as EntityState,
          reason: "equipOverridden",
        });
      }

      this.mutator.log(
        DetailLogType.Other,
        `Found existing entity ${stringifyState(
          oldState,
        )} at same area. Rewriting variables`,
      );
      for (const [varName, value] of Object.entries(newVariables)) {
        this.mutator.mutate({
          type: "modifyEntityVar",
          oldValue: 0,
          state: oldState,
          varName,
          value: value!,
          direction: "increase",
        });
      }
      newStateId = oldState.id;
    } else {
      if (
        area.type === "summons" &&
        entitiesAtArea.length >= this.state.config.maxSummonsCount
      ) {
        return { oldState: null, newState: null };
      }
      if (
        area.type === "supports" &&
        entitiesAtArea.length >= this.state.config.maxSupportsCount
      ) {
        return { oldState: null, newState: null };
      }

      if (moveFrom) {
        const state = stateOrDef as EntityState;
        for (const attachment of state.attachments) {
          this.mutator.mutate({
            type: "removeEntity",
            from: moveFrom,
            oldState: attachment,
            reason: "parentMoved",
          });
        }
        this.mutator.mutate({
          type: "moveEntity",
          from: moveFrom,
          target: area,
          value: state,
          reason: opt.moveReason ?? "unspecified",
        });
        newStateId = state.id;
      } else {
        const stateTemplate: EntityState = {
          [StateSymbol]: "entity",
          id: 0,
          definition,
          variables: newVariables,
          attachments: [],
        };
        this.mutator.mutate({
          type: "createEntity",
          target: area,
          value: stateTemplate,
        });
        newStateId = stateTemplate.id;
      }
    }
    const newState = getEntityById(this.state, newStateId) as EntityState;
    if (!moveFrom) {
      this.events.emit("onEnter", this.state, {
        overridden: oldState,
        newState,
      });
    }
    return { oldState, newState };
  }

  createAttachment(
    host: EntityState,
    definition: AttachmentDefinition,
    opt: CreateEntityOptions,
  ) {
    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Create attachment [attachment:${definition.id}] on ${stringifyState(
        host,
      )}`,
    );
    const target = getEntityArea(this.state, host.id);
    if (target.type !== "hands" && target.type !== "pile") {
      throw new GiTcgDataError(
        `Attachments can only be created on hand or pile entities.`,
      );
    }
    const oldState = shouldEnterOverride(host.attachments, definition);
    const newVariables = getInsertedStateVariables({
      state: this.state,
      oldState,
      newStateTemplate: { definition },
      opt,
    });
    let newStateId: number;
    if (oldState) {
      this.mutator.log(
        DetailLogType.Other,
        `Found existing attachment ${stringifyState(
          oldState,
        )} on same host. Rewriting variables`,
      );
      for (const [varName, value] of Object.entries(newVariables)) {
        this.mutator.mutate({
          type: "modifyEntityVar",
          oldValue: 0,
          state: oldState,
          varName,
          value: value!,
          direction: "increase",
        });
      }
      newStateId = oldState.id;
    } else {
      const stateTemplate: AttachmentState = {
        [StateSymbol]: "attachment",
        id: 0,
        definition,
        variables: newVariables,
      };
      this.mutator.mutate({
        type: "createAttachment",
        target,
        value: stateTemplate,
      });
      newStateId = stateTemplate.id;
    }
    const newState = getEntityById(this.state, newStateId) as AttachmentState;
    this.events.emit("onEnter", this.state, {
      overridden: oldState,
      newState,
    });
    return { oldState, newState };
  }

  switchActive(
    who: 0 | 1,
    target: CharacterState,
    opt: SwitchActiveOption = {},
  ) {
    let from: CharacterState | null;
    if (this.state.players[who].activeCharacterId === 0) {
      from = null;
    } else {
      from =
        this.state.players[who].characters[
          getActiveCharacterIndex(this.state.players[who])
        ];
    }
    if (from?.id === target.id) {
      return;
    }
    let immuneControlStatus: EntityState | undefined;
    if (
      opt.via &&
      (immuneControlStatus = from?.entities.find((st) =>
        st.definition.tags.includes("immuneControl"),
      ))
    ) {
      this.mutator.log(
        DetailLogType.Other,
        `Switch active from ${
          from ? stringifyState(from) : "(null)"
        } to ${stringifyState(target)}, but ${stringifyState(
          immuneControlStatus,
        )} disabled this!`,
      );
      return;
    }
    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Switch active from ${
        from ? stringifyState(from) : "(null)"
      } to ${stringifyState(target)}`,
    );
    this.mutator.mutate({
      type: "switchActive",
      who,
      value: target,
    });
    const fromReaction = opt.fromReaction ?? null;
    const switchInfo: SwitchActiveInfo = {
      type: "switchActive",
      who,
      from,
      via: opt.via,
      to: target,
      fromReaction: fromReaction !== null,
      fast: opt.fast ?? null,
    };
    this.postSwitchActive(switchInfo);
    this.events.emit("onSwitchActive", this.state, switchInfo);
  }

  private postSwitchActive(switchInfo: SwitchActiveInfo) {
    // 处理切人时额外的操作：
    // - 通知前端
    // - 设置下落攻击 flag
    this.mutator.notify({
      mutations: [
        {
          $case: "switchActive",
          who: switchInfo.who,
          characterId: switchInfo.to.id,
          characterDefinitionId: switchInfo.to.definition.id,
          viaSkillDefinitionId: switchInfo.fromReaction
            ? Reaction.Overloaded
            : switchInfo.via
              ? Math.floor(switchInfo.via.definition.id)
              : void 0,
          fromAction:
            switchInfo.fast === null
              ? PbSwitchActiveFromAction.NONE
              : switchInfo.fast
                ? PbSwitchActiveFromAction.FAST
                : PbSwitchActiveFromAction.SLOW,
        },
      ],
    });
    this.mutator.mutate({
      type: "setPlungingStatus",
      who: switchInfo.who,
      value: PlungingStatus.ELIGIBLE,
    });
  }

  // --- ASYNC OPERATIONS ---

  async reroll(who: 0 | 1, times: number) {
    const howToReroll = this.mutator.config.howToReroll;
    if (!howToReroll) {
      throw new GiTcgIoNotProvideError();
    }
    for (let i = 0; i < times; i++) {
      const oldDice = [...this.state.players[who].dice];
      const diceToReroll: readonly number[] = await howToReroll(who);
      if (diceToReroll.length === 0) {
        return;
      }
      for (const dice of diceToReroll) {
        const index = oldDice.indexOf(dice);
        if (index === -1) {
          throw new GiTcgIoError(
            who,
            `Requested to-be-rerolled dice ${dice} does not exists`,
          );
        }
        oldDice.splice(index, 1);
      }
      this.mutator.mutate({
        type: "resetDice",
        who,
        value: sortDice(this.state.players[who], [
          ...oldDice,
          ...this.mutator.randomDice(diceToReroll.length),
        ]),
        reason: "roll",
      });
      this.mutator.notify();
    }
  }

  async switchHands(...players: (0 | 1)[]) {
    // Both mulligans run concurrently. Dispatch insertions in player order.
    const insertions = (
      await Promise.all(players.map((who) => this.switchHandsByPlayer(who)))
    ).flat();
    for (const insertion of insertions) {
      this.events.emit("onHandCardInserted", ...insertion);
    }
  }

  private async switchHandsByPlayer(who: 0 | 1) {
    if (!this.mutator.config.howToSwitchHands) {
      throw new GiTcgIoNotProvideError();
    }
    const removedHands = await this.mutator.config.howToSwitchHands(who);
    const player = () => this.state.players[who];
    // swapIn: 从手牌到牌堆
    // swapOut: 从牌堆到手牌
    const count = removedHands.length;
    const swapInCards = removedHands.map((id) => {
      const card = player().hands.find((c) => c.id === id);
      if (typeof card === "undefined") {
        throw new GiTcgIoError(who, `switchHands return unknown card ${id}`);
      }
      return card;
    });
    const swapInCardIds = swapInCards.map((c) => c.definition.id);

    for (const card of swapInCards) {
      const randomValue = this.mutator.stepRandom();
      const index = randomValue % (player().pile.length + 1);
      this.mutator.mutate({
        type: "moveEntity",
        from: { who, type: "hands", cardId: card.id },
        target: { who, type: "pile", cardId: card.id },
        value: card,
        targetIndex: index,
        reason: "switch",
      });
    }
    // 如果牌堆顶的手牌是刚刚换入的同名牌，那么暂时不选它
    type Insertion = ConstructorParameters<typeof HandCardInsertedEventArg>;
    const insertions: Insertion[] = [];
    let topIndex = 0;
    for (let i = 0; i < count; i++) {
      let candidate: EntityState;
      while (
        topIndex < player().pile.length &&
        swapInCardIds.includes(player().pile[topIndex].definition.id)
      ) {
        topIndex++;
      }
      if (topIndex >= player().pile.length) {
        // 已经跳过了所有同名牌，只能从头开始
        candidate = player().pile[0];
      } else {
        candidate = player().pile[topIndex];
      }
      this.mutator.mutate({
        type: "moveEntity",
        from: { who, type: "pile", cardId: candidate.id },
        target: { who, type: "hands", cardId: candidate.id },
        value: candidate,
        reason: "switch",
      });
      insertions.push([this.state, who, candidate, "switch", false]);
    }
    this.mutator.notify();
    return insertions;
  }

  async selectOption(
    who: 0 | 1,
    prompt: string,
    options: readonly Readonly<SelectOption>[],
  ) {
    if (!this.mutator.config.howToSelectOption) {
      throw new GiTcgIoNotProvideError();
    }
    return this.mutator.config.howToSelectOption(who, prompt, options);
  }

  async selectCard(who: 0 | 1, via: SkillInfo, info: SelectCardInfo) {
    if (!this.mutator.config.howToSelectCard) {
      throw new GiTcgIoNotProvideError();
    }
    const selected = await this.mutator.config.howToSelectCard(
      who,
      info.cards.map((def) => def.id),
    );
    switch (info.type) {
      case "createHandCard": {
        const def = this.state.data.entities.get(selected);
        if (!def) {
          throw new GiTcgDataError(`Unknown card definition id ${selected}`);
        }
        assertValidActionCard(def);
        this.createHandCard(who, def);
        return;
      }
      case "createEntity": {
        const def = this.state.data.entities.get(selected);
        if (!def) {
          throw new GiTcgDataError(`Unknown card definition id ${selected}`);
        }
        if (def.type !== "summon") {
          throw new GiTcgDataError(`Entity type ${def.type} not supported now`);
        }
        const entityArea: EntityArea = {
          who,
          type: "summons",
        };
        this.insertEntityOnStage({ definition: def }, entityArea, via);
        return;
      }
      case "requestPlayCard": {
        const cardDefinition = this.state.data.entities.get(selected);
        if (!cardDefinition) {
          throw new GiTcgDataError(`Unknown card definition id ${selected}`);
        }
        // 临时将这张卡放到我方手牌，随后执行其打出后效果
        const state = this.createHandCard(who, cardDefinition, {
          forImmediatePlay: true,
        });
        this.events.emit("requestPlayCard", via, who, state, {
          target: info.target,
          viaSelect: true,
        });
        return;
      }
      default: {
        const _: never = info;
        throw new GiTcgDataError(`Not recognized selectCard type`);
      }
    }
  }

  async chooseActive(...players: (0 | 1)[]) {
    const choices = await Promise.all(
      players.map((who) => this.chooseActiveByPlayer(who)),
    );
    for (const [index, character] of choices.entries()) {
      this.mutator.notify({
        mutations: [
          {
            $case: "chooseActiveDone",
            who: players[index],
            characterId: character.id,
            characterDefinitionId: character.definition.id,
          },
        ],
      });
    }
    return choices;
  }

  private async chooseActiveByPlayer(who: 0 | 1) {
    if (!this.mutator.config.howToChooseActive) {
      throw new GiTcgIoNotProvideError();
    }
    const player = this.state.players[who];
    const candidates = player.characters.filter(
      (ch) => ch.variables.alive && ch.id !== player.activeCharacterId,
    );
    if (candidates.length === 0) {
      throw new GiTcgCoreInternalError(
        `No available candidate active character for player ${who}.`,
      );
    }
    const activeChId = await this.mutator.config.howToChooseActive(
      who,
      candidates.map((c) => c.id),
    );
    return getEntityById(this.state, activeChId) as CharacterState;
  }
}

type Fn = (...args: any[]) => any;

type PrimitiveNames = {
  [K in keyof PrimitiveExecutor]: PrimitiveExecutor[K] extends Fn ? K : never;
}[keyof PrimitiveExecutor];

export interface IPrimitiveExecutor extends Pick<
  PrimitiveExecutor,
  PrimitiveNames
> {}

export interface ISessionPrimitiveExecutor extends Pick<
  PrimitiveExecutor,
  PrimitiveNames | "events" | "mutator"
> {}

type WrapPromise<T> = T extends Promise<any> ? T : Promise<T>;

type PromisifyFn<F extends Fn> = F extends {
  (...args: infer A1): infer R1;
  (...args: infer A2): infer R2;
  (...args: infer A3): infer R3;
  (...args: infer A4): infer R4;
  (...args: infer A5): infer R5;
}
  ? ((...args: A1) => WrapPromise<R1>) &
      ((...args: A2) => WrapPromise<R2>) &
      ((...args: A3) => WrapPromise<R3>) &
      ((...args: A4) => WrapPromise<R4>) &
      ((...args: A5) => WrapPromise<R5>)
  : never;

export type IImmediatePrimitiveExecutor = {
  [K in keyof IPrimitiveExecutor]: PromisifyFn<IPrimitiveExecutor[K]>;
};
