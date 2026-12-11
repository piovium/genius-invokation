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

import { Aura, DamageType } from "@gi-tcg/typings";
import { flip } from "@gi-tcg/utils";
import {
  constructEventOrRequestArg,
  type EventOrRequestNames,
  type EventOrRequestConstructorArgs,
  DamageEventArg,
  type DamageInfo,
  ZeroHealthEventArg,
  type EventOrRequest,
  type EventArgOf,
  type InlineEventNames,
  type SkillInfo,
  type TriggeredSkillDefinition,
  type QueuedEventNames,
  EventArg,
  type RecordedDamage,
  type RecordedDamageSet,
} from "../base/skill";
import {
  StateSymbol,
  EntryStatus,
  stringifyState,
  type AnyState,
  type CharacterState,
} from "../base/state";
import { DetailLogType } from "../log";
import type { PrimitiveOperations } from "./primitive_operations";
import type { StateMutator } from "./state_mutator";
import {
  allSkills,
  getEntityArea,
  getEntityById,
  isCharacterInitiativeSkill,
  type Writable,
} from "../utils";
import { getReaction } from "../base/reaction";

interface DamageRecordDraft extends Writable<RecordedDamageSet> {
  readonly damages: RecordedDamage[];
}

/**
 * 收集伤害和事件，并按 boundary 处理、重排为完整事件列表
 */
export class EventBatch {
  readonly #pendingEvents: EventOrRequest[] = [];
  readonly #pendingDamageTargets = new Set<number>();
  // 跨 boundary 共享同一目标的伤害记录
  readonly #damageByTarget = new Map<number, DamageRecordDraft>();
  readonly #eventsToResolve: EventOrRequest[] = [];
  #causeDefeated = false;
  #hasMainDamage = false;
  readonly #mutator: StateMutator;

  constructor(private readonly ops: PrimitiveOperations) {
    this.#mutator = ops.mutator;
  }

  recordDamage(damage: DamageInfo, log: string = "") {
    const { target } = damage;
    const oldHealth = target.variables.health;
    const newHealth = Math.max(0, oldHealth - damage.value);
    const { newAura, reaction } = getReaction(damage);
    const isSkillMainDamage =
      !this.#hasMainDamage &&
      isCharacterInitiativeSkill(damage.via, true) &&
      damage.fromReaction === null &&
      damage.type !== DamageType.Piercing;
    const recordedDamage: RecordedDamage = {
      ...damage,
      reaction,
      newHealth,
      newAura,
      isSkillMainDamage,
      log,
    };
    if (isSkillMainDamage) {
      this.#hasMainDamage = true;
    }
    let record = this.#damageByTarget.get(target.id);
    if (!record) {
      record = {
        damages: [],
        totalValue: 0,
        causeDefeated: false,
      };
      this.#damageByTarget.set(target.id, record);
    }
    record.damages.push(recordedDamage);
    record.totalValue += damage.value;
    record.causeDefeated ||= oldHealth > 0 && newHealth === 0;
    this.#pendingDamageTargets.add(target.id);
    return recordedDamage;
  }

  enqueue<E extends EventOrRequestNames>(
    name: E,
    ...args: EventOrRequestConstructorArgs<E>
  ): void;
  /** @deprecated why we need this? */
  enqueue<E extends QueuedEventNames>(name: E, arg: EventArgOf<E>): void;
  enqueue(name: EventOrRequestNames, ...args: unknown[]) {
    const arg =
      args[0] instanceof EventArg
        ? args[0]
        : constructEventOrRequestArg(
            name,
            ...(args as EventOrRequestConstructorArgs<typeof name>),
          );
    this.#mutator.logger?.log(
      DetailLogType.Other,
      `Event ${name} (${arg.toString()}) emitted`,
    );
    this.#pendingEvents.push([name, arg] as EventOrRequest);
  }

  dispatchInlineEvent<E extends InlineEventNames>(name: E, arg: EventArgOf<E>) {
    using l = this.#mutator.subLog(
      DetailLogType.Event,
      `Handling inline event ${name} (${arg.toString()}):`,
    );
    for (const { caller, skill } of allSkills(this.#mutator.state, name)) {
      this.runInlineSkill(caller, skill, arg);
    }
  }

  runInlineSkill<E extends InlineEventNames>(
    caller: AnyState,
    definition: TriggeredSkillDefinition<E>,
    arg: EventArgOf<E>,
  ) {
    const info: SkillInfo = {
      caller,
      definition,
      requestBy: null,
    };
    arg._currentSkillInfo = info;
    const { filter, action } = definition;
    if (!filter(this.ops, info, arg)) {
      return;
    }
    using l = this.#mutator.subLog(
      DetailLogType.Skill,
      `Using skill [skill:${definition.id}]`,
    );
    action(this.ops, info, arg);
  }

  settleBoundary() {
    const failedPlayers = new Set<0 | 1>();
    const safeDamageEvents: EventOrRequest[] = [];
    const criticalDamageEvents: EventOrRequest[] = [];
    for (const targetId of this.#pendingDamageTargets) {
      const dmgRecord = this.#damageByTarget.get(targetId)!;
      const target = getEntityById(
        this.#mutator.state,
        targetId,
      ) as CharacterState;
      if (dmgRecord.causeDefeated) {
        const zeroHealthEvent = new ZeroHealthEventArg(
          this.#mutator.state,
          target,
        );
        this.dispatchInlineEvent("modifyZeroHealth", zeroHealthEvent);
        if (!zeroHealthEvent._immuneInfo) {
          this.defeatCharacter(target.id, failedPlayers);
          this.#causeDefeated = true;
        } else {
          dmgRecord.causeDefeated = false;
        }
      }
      const group = dmgRecord.causeDefeated
        ? criticalDamageEvents
        : safeDamageEvents;
      const damageEvent = new DamageEventArg(
        this.#mutator.state,
        target,
        dmgRecord,
      );
      group.push(["onDamageOrHeal", damageEvent]);
      this.#mutator.mutate({
        type: "pushPhaseDamageLog",
        damageEvent,
      });
    }
    this.collectEntryEvents();

    if (failedPlayers.size > 0) {
      const [who] = failedPlayers;
      const winner = failedPlayers.size === 1 ? flip(who) : null;
      this.#mutator.log(
        DetailLogType.Other,
        winner === null
          ? "Both players have no living characters"
          : `Player ${who} has no living characters, player ${winner} wins`,
      );
      this.#mutator.mutate({
        type: "changePhase",
        hasChange: true,
        newPhase: "gameEnd",
      });
      if (winner !== null) {
        this.#mutator.mutate({ type: "setWinner", winner });
      }
    }
    this.#eventsToResolve.push(
      ...this.#pendingEvents,
      ...safeDamageEvents,
      ...criticalDamageEvents,
    );
    this.#pendingEvents.length = 0;
    this.#pendingDamageTargets.clear();
  }

  private collectEntryEvents() {
    const state = this.#mutator.state;
    if (
      state.phase === "initHands" ||
      state.phase === "initActives" ||
      state.phase === "roll"
    ) {
      return;
    }
    const { hostWho } = state.config;
    const playerOrder = [hostWho, flip(hostWho)];
    for (const who of playerOrder) {
      for (const ch of state.players[who].characters) {
        if (ch.entryStatus === EntryStatus.Pending) {
          this.enqueue("onCharacterActivated", state, ch);
          this.#mutator.mutate({
            type: "markEntryStatus",
            value: ch,
            status: EntryStatus.Settled,
          });
        }
      }
    }
    // 爆牌的在 removedEntities 区域保持 EntryStatus.Pending[FromDrawn]，收入以触发抓牌后
    for (const area of ["hands", "removedEntities"] as const) {
      for (const who of playerOrder) {
        for (const card of state.players[who][area]) {
          if (
            card[StateSymbol] === "entity" &&
            card.entryStatus !== EntryStatus.Settled
          ) {
            this.enqueue(
              "onHandCardInserted",
              state,
              who,
              card,
              area === "removedEntities",
            );
            this.#mutator.mutate({
              type: "markEntryStatus",
              value: card,
              status: EntryStatus.Settled,
            });
          }
        }
      }
    }
  }

  get result() {
    return {
      eventsToResolve: this.#eventsToResolve,
      causeDefeated: this.#causeDefeated,
    };
  }

  private defeatCharacter(id: number, failedPlayers: Set<0 | 1>) {
    const character = getEntityById(this.#mutator.state, id) as CharacterState;
    if (!character.variables.alive) {
      return;
    }
    this.#mutator.log(
      DetailLogType.Primitive,
      `${stringifyState(character)} is defeated (and no immune available)`,
    );
    for (const varName of [
      "alive",
      character.definition.specialEnergy?.variableName ?? "energy",
      "aura",
    ]) {
      this.#mutator.mutate({
        type: "modifyEntityVar",
        oldValue: 0,
        state: character,
        varName,
        value: varName === "aura" ? Aura.None : 0,
        direction: varName === "aura" ? null : "decrease",
      });
    }
    const { who } = getEntityArea(this.#mutator.state, id);
    this.#mutator.mutate({
      type: "setPlayerFlag",
      who,
      flagName: "hasDefeated",
      value: true,
    });
    this.#mutator.mutate({
      type: "removeRoundSkillLog",
      caller: getEntityById(this.#mutator.state, id) as CharacterState,
    });
    if (
      !this.#mutator.state.players[who].characters.some(
        (ch) => ch.variables.alive,
      )
    ) {
      failedPlayers.add(who);
    }
  }
}
