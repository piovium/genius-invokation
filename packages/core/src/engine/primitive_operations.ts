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
  PbPreviewHintType,
  PbReactionType,
  PbSwitchActiveFromAction,
  Reaction,
  type ExposedMutation,
  type LunarReaction,
  type SelectOption,
} from "@gi-tcg/typings";
import { DetailLogType } from "../log";
import type {
  CreateEntityM,
  MoveEntityM,
  RemoveEntityM,
} from "../base/mutation";
import {
  type AnyState,
  type AttachmentState,
  type CharacterState,
  type EntityType,
  type EntityState,
  StateSymbol,
  EntryStatus,
  PlungingStatus,
  stringifyState,
} from "../base/state";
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
} from "../utils";
import {
  GiTcgCoreInternalError,
  GiTcgDataError,
  GiTcgIoError,
  GiTcgIoNotProvideError,
} from "../error";
import {
  BeforeVariableEventArg,
  type VariableValueChangeInfo,
  type DamageInfo,
  GenericModifyDamageEventArg,
  GenericModifyHealEventArg,
  type HealInfo,
  type HealKind,
  ModifyReactionEventArg,
  ReactionEventArg,
  type ReactionInfo,
  type SelectCardInfo,
  type SkillInfo,
  type SwitchActiveInfo,
  type EventOrRequest,
  type ResolutionMode,
  type EventOrRequestNames,
  type EventOrRequestConstructorArgs,
  CustomEventEventArg,
} from "../base/skill";
import {
  type EntityArea,
  type EntityDefinition,
  stringifyEntityArea,
} from "../base/entity";
import { getReaction, type NontrivialDamageType } from "../base/reaction";
import {
  getReactionSkill,
  type ReactionSkillDefinition,
} from "../runtime/reaction_skills";
import { exposeHealKind } from "../io";
import type { AttachmentDefinition } from "../base/attachment";
import { EventBatch } from "./event_batch";
import type { StateMutator } from "./state_mutator";
import { flip, type InlineCustomEvent } from "../data";

/** Variables that trigger modifyChangeVariable and onChangeVariable. */
const VARIABLES_WITH_CHANGE_EVENTS = ["usage", "nightsoul", "effect"];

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

export interface ApplyAuraOptions {
  readonly via: SkillInfo;
  readonly enabledLunarReactions: readonly LunarReaction[];
  readonly fromDamage: DamageInfo | null;
}

export interface PrimitiveHealOptions {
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

export interface PrimitiveDisposeOptions extends DisposeOption {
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

/** Game operations that share a state mutator and an event batch. */
export class PrimitiveOperations {
  readonly #events: EventBatch;

  constructor(
    readonly mutator: StateMutator,
    readonly mode: ResolutionMode,
  ) {
    this.#events = new EventBatch(this);
  }

  private expose(mutation: ExposedMutation) {
    this.mutator.notify({ exposedMutations: [mutation] });
  }

  get state() {
    return this.mutator.state;
  }

  eventBoundary() {
    this.#events.settleBoundary();
  }
  enqueueEvent<E extends EventOrRequestNames>(
    event: E,
    ...args: EventOrRequestConstructorArgs<E>
  ) {
    this.#events.enqueue(event, ...args);
  }
  dispatchCustomEventInline<T>(
    caller: AnyState,
    event: InlineCustomEvent<T>,
    arg?: T,
  ) {
    const eventArg = new CustomEventEventArg(this.state, caller, event, arg);
    this.#events.dispatchInlineEvent("onCustomEventInline", eventArg);
  }
  finishEvents() {
    this.#events.settleBoundary();
    return this.#events.result;
  }

  dispose(
    target: AnyState,
    { reason = "unspecified", direct, via }: PrimitiveDisposeOptions,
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
    const from = getEntityArea(this.state, target.id);
    this.#events.enqueue(
      "onDispose",
      this.state,
      target as EntityState,
      reason,
      from,
      via,
    );
    this.mutator.mutate({
      type: "removeEntity",
      from,
      oldState: target,
      reason,
    });
    // 舍弃和弃置标记已入场，但爆牌不标记，从而正确响应爆牌的 HCI
    this.mutator.mutate({
      type: "markEntryStatus",
      value: target as EntityState,
      status: EntryStatus.Settled,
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
    if (VARIABLES_WITH_CHANGE_EVENTS.includes(info.varName)) {
      const modifyEventArg = new BeforeVariableEventArg(
        this.state,
        state,
        info,
      );
      this.#events.dispatchInlineEvent("modifyChangeVariable", modifyEventArg);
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
    this.#events.enqueue("onChangeVariable", this.state, state, info);
  }

  private recordReaction(info: ReactionInfo) {
    const reactionEvent = new ReactionEventArg(this.state, info);
    this.mutator.mutate({ type: "pushPhaseReactionLog", reactionEvent });
    // TODO remove this; reaction log should use plain info object
    this.#events.enqueue("onReaction", reactionEvent);
  }

  apply(
    target: CharacterState,
    type: NontrivialDamageType,
    opt: ApplyAuraOptions,
  ) {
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
        this.expose({
          $case: "applyAura",
          elementType: type,
          targetId: target.id,
          targetDefinitionId: target.definition.id,
          reactionType: reaction ?? PbReactionType.UNSPECIFIED,
          oldAura: aura,
          newAura,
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
      this.#events.dispatchInlineEvent("modifyReaction", modifyReactionEvent);
      if (!modifyReactionEvent._cancelApplyAura) {
        applyAura();
      }
      let reactionSkill: ReactionSkillDefinition | null;
      if (
        !modifyReactionEvent._cancelCoreEffects &&
        (reactionSkill = getReactionSkill(reaction))
      ) {
        this.#events.runInlineSkill(
          opt.via.caller,
          reactionSkill,
          modifyReactionEvent,
        );
      }
    } else {
      applyAura();
    }
  }

  heal(value: number, targetState: CharacterState, opt: PrimitiveHealOptions) {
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
        this.mutator.mutate({
          type: "markEntryStatus",
          value: targetState,
          status: EntryStatus.Pending,
        });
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
      this.#events.dispatchInlineEvent(eventName, modifier);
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
    this.expose({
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
    });
    this.#events.enqueue("onDamageOrHeal", this.state, healInfo, "HEAL");
  }

  damage(damageInfo: DamageInfo) {
    const target = damageInfo.target;
    using l = this.mutator.subLog(
      DetailLogType.Primitive,
      `Deal ${damageInfo.value} [damage:${
        damageInfo.type
      }] damage to ${stringifyState(target)}`,
    );
    let damageLog = "";
    if (damageInfo.type !== DamageType.Piercing) {
      const modifier = new GenericModifyDamageEventArg(this.state, damageInfo);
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
              via: damageInfo.via,
              fromDamage: modifier.damageInfo,
            });
          }
        } else {
          this.#events.dispatchInlineEvent(eventName, modifier);
        }
      }
      damageInfo = modifier.damageInfo;
      damageLog = modifier.log;
    }
    this.mutator.log(
      DetailLogType.Other,
      `Damage info: ${damageLog || "(no modification)"}`,
    );
    const recordedDamage = this.#events.recordDamage(damageInfo, damageLog);
    this.mutator.mutate({
      type: "modifyEntityVar",
      oldValue: 0,
      state: target,
      varName: "health",
      value: recordedDamage.newHealth,
      direction: "decrease",
    });
    this.expose({
      $case: "damage",
      damageType: damageInfo.type,
      sourceId: damageInfo.source.id,
      sourceDefinitionId: damageInfo.source.definition.id,
      value: damageInfo.value,
      targetId: target.id,
      targetDefinitionId: target.definition.id,
      isSkillMainDamage: recordedDamage.isSkillMainDamage,
      reactionType: recordedDamage.reaction ?? PbReactionType.UNSPECIFIED,
      // TODO check if we used this
      causeDefeated: recordedDamage.newHealth === 0,
      oldAura: damageInfo.targetAura,
      newAura: recordedDamage.newAura,
      oldHealth: target.variables.health,
      newHealth: recordedDamage.newHealth,
      healKind: PbHealKind.NOT_A_HEAL,
    });
    if (
      damageInfo.type !== DamageType.Physical &&
      damageInfo.type !== DamageType.Piercing
    ) {
      this.apply(target, damageInfo.type, {
        fromDamage: damageInfo,
        via: damageInfo.via,
        enabledLunarReactions: damageInfo.enabledLunarReactions,
      });
    }
    return damageInfo;
  }

  insertHandCard(payload: InsertHandPayload, opt: InsertHandCardOption = {}) {
    const who = payload.target.who;
    this.mutator.mutate(payload);
    if (opt.forImmediatePlay) {
      return;
    }
    if (
      this.state.players[who].hands.length > this.state.config.maxHandsCount
    ) {
      this.mutator.mutate({
        type: "removeEntity",
        from: payload.target,
        oldState: {
          ...payload.value,
          [StateSymbol]: "entity",
        },
        reason: "overflow",
      });
    }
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
      entryStatus: opt.forImmediatePlay
        ? EntryStatus.Settled
        : EntryStatus.Pending,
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
      if (this.mode === "preview") {
        const REFRESH_PREVIEW_HINT_MAP: Partial<
          Record<EntityType, PbPreviewHintType>
        > = {
          summon: PbPreviewHintType.REFRESH_SUMMON,
          equipment: PbPreviewHintType.REFRESH_EQUIPMENT,
        };
        if (definition.type in REFRESH_PREVIEW_HINT_MAP) {
          this.expose({
            $case: "previewHint",
            who: area.who,
            type: REFRESH_PREVIEW_HINT_MAP[definition.type]!,
          });
        }
      }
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
        if (this.mode === "preview") {
          this.expose({
            $case: "previewHint",
            who: area.who,
            type: PbPreviewHintType.SUMMON_ZONE_FULL,
          });
        }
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
          entryStatus: EntryStatus.Settled,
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
      this.#events.enqueue("onEnter", this.state, {
        overridden: oldState,
        newState,
      });
    }
    return { oldState, newState };
  }

  equip(
    stateOrDef: EntityState | { definition: EntityDefinition },
    target: CharacterState,
    via: SkillInfo,
    opt: CreateEntityOptions,
  ) {
    const area = getEntityArea(this.state, target.id);
    // Remove existing artifact/weapon/technique first
    for (const tag of ["artifact", "weapon", "technique"] as const) {
      if (stateOrDef.definition.tags.includes(tag)) {
        const exist = target.entities.find(
          (v) =>
            v.definition.type === "equipment" &&
            v.definition.tags.includes(tag),
        );
        if (exist) {
          if (this.mode === "preview") {
            this.expose({
              $case: "previewHint",
              who: area.who,
              type: PbPreviewHintType.REPLACE_EQUIPMENT,
            });
          }
          this.dispose(exist, {
            reason: "equipmentReplaced",
            direct: true,
            via,
          });
        }
      }
    }
    return this.insertEntityOnStage(stateOrDef, area, via, {
      ...opt,
      moveReason: "equip",
    });
  }

  settleEntry(isBattleBegin: boolean) {
    if (
      this.state.phase === "initHands" ||
      this.state.phase === "initActives" ||
      this.state.phase === "roll"
    ) {
      return;
    }
    const { hostWho } = this.state.config;
    const playerOrder = [hostWho, flip(hostWho)];
    for (const who of playerOrder) {
      // 爆牌的在 removedEntities 区域保持 EntryStatus.Pending[FromDrawn]，收入以触发抓牌后
      for (const area of ["characters", "hands", "removedEntities"] as const) {
        for (const st of this.state.players[who][area]) {
          if ("entryStatus" in st && st.entryStatus !== EntryStatus.Settled) {
            this.#events.enqueue(
              "onEntrySettled",
              this.state,
              st,
              isBattleBegin,
            );
            this.mutator.mutate({
              type: "markEntryStatus",
              value: st,
              status: EntryStatus.Settled,
            });
          }
        }
      }
    }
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
    this.#events.enqueue("onEnter", this.state, {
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
    this.#events.enqueue("onSwitchActive", this.state, switchInfo);
  }

  private postSwitchActive(switchInfo: SwitchActiveInfo) {
    // 处理切人时额外的操作：
    // - 通知前端
    // - 设置下落攻击 flag
    this.expose({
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
    await Promise.all(players.map((who) => this.switchHandsByPlayer(who)));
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
    }
    this.mutator.notify();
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
        this.#events.enqueue("requestPlayCard", via, who, state, {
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
      this.expose({
        $case: "chooseActiveDone",
        who: players[index],
        characterId: character.id,
        characterDefinitionId: character.definition.id,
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

type Fn = (...args: any[]) => unknown;

type PrimitiveOperationNames = {
  [K in keyof PrimitiveOperations]: PrimitiveOperations[K] extends Fn
    ? K
    : never;
}[keyof PrimitiveOperations];

type WrapPromise<T> = T extends Promise<unknown> ? T : Promise<T>;

type PromisifyOperation<F extends Fn> = F extends {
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

export type ImmediateOperations = {
  [K in PrimitiveOperationNames]: PromisifyOperation<PrimitiveOperations[K]>;
};
