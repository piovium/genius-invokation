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
  type HandCardInsertedEventArg,
  type InlineEventNames,
  type SkillInfo,
  type TriggeredSkillDefinition,
  type QueuedEventNames,
  EventArg,
  type RecordedDamage,
  type DamageRecord,
} from "../base/skill";
import {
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

interface DamageRecordDraft extends Writable<DamageRecord> {
  readonly damages: RecordedDamage[];
}

/** Handles inline skills and gathers damage and deferred events. */
export class EventBatch {
  readonly #pendingEvents: EventOrRequest[] = [];
  readonly #damageByTarget = new Map<number, DamageRecordDraft>();
  readonly #eventsToResolve: EventOrRequest[] = [];
  #causedDefeat = false;
  #hasMainDamage = false;
  readonly #stateMutator: StateMutator;

  constructor(private readonly operations: PrimitiveOperations) {
    this.#stateMutator = operations.stateMutator;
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
    return recordedDamage;
  }

  enqueue<E extends EventOrRequestNames>(
    name: E,
    ...args: EventOrRequestConstructorArgs<E>
  ): void;
  /** Also accepts an argument already constructed by a primitive operation. */
  enqueue<E extends QueuedEventNames>(name: E, arg: EventArgOf<E>): void;
  enqueue(name: EventOrRequestNames, ...args: unknown[]) {
    const arg =
      args[0] instanceof EventArg
        ? args[0]
        : constructEventOrRequestArg(
            name,
            ...(args as EventOrRequestConstructorArgs<typeof name>),
          );
    this.#stateMutator.logger?.log(
      DetailLogType.Other,
      `Event ${name} (${arg.toString()}) emitted`,
    );
    this.#pendingEvents.push([name, arg] as EventOrRequest);
  }

  dispatchInlineEvent<E extends InlineEventNames>(name: E, arg: EventArgOf<E>) {
    using l = this.#stateMutator.subLog(
      DetailLogType.Event,
      `Handling inline event ${name} (${arg.toString()}):`,
    );
    for (const { caller, skill } of allSkills(this.#stateMutator.state, name)) {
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
    if (!filter(this.operations, info, arg)) {
      return;
    }
    using l = this.#stateMutator.subLog(
      DetailLogType.Skill,
      `Using skill [skill:${definition.id}]`,
    );
    action(this.operations, info, arg);
  }

  settleBoundary() {
    const eliminatedPlayers = new Set<0 | 1>();
    const otherEvents: EventOrRequest[] = [];
    const handCardInsertedEvents: Extract<
      EventOrRequest,
      ["onHandCardInserted", unknown]
    >[] = [];
    const nonDefeatingDamageEvents: EventOrRequest[] = [];
    const defeatingDamageEvents: EventOrRequest[] = [];
    for (const [targetId, damageRecord] of this.#damageByTarget) {
      const target = getEntityById(
        this.#stateMutator.state,
        targetId,
      ) as CharacterState;
      if (damageRecord.causeDefeated) {
        const zeroHealthEvent = new ZeroHealthEventArg(
          this.#stateMutator.state,
          target,
        );
        this.dispatchInlineEvent("modifyZeroHealth", zeroHealthEvent);
        if (!zeroHealthEvent._immuneInfo) {
          this.defeatCharacter(target.id, eliminatedPlayers);
          this.#causedDefeat = true;
        } else {
          damageRecord.causeDefeated = false;
        }
      }
      const group = damageRecord.causeDefeated
        ? defeatingDamageEvents
        : nonDefeatingDamageEvents;
      const damageEvent = new DamageEventArg(
        this.#stateMutator.state,
        target,
        damageRecord,
      );
      group.push(["onDamageOrHeal", damageEvent]);
      this.#stateMutator.mutate({
        type: "pushPhaseDamageLog",
        damageEvent,
      });
    }
    for (const event of this.#pendingEvents) {
      const [name, arg] = event;
      if (name === "onHandCardInserted") {
        if (!arg.overflowed) {
          const area = getEntityArea(this.#stateMutator.state, arg.card.id);
          if (area.who !== arg.who || area.type !== "hands") {
            continue;
          }
        }
        handCardInsertedEvents.push(event);
      } else {
        otherEvents.push(event);
      }
    }

    const { players, config } = this.#stateMutator.state;
    if (config.hostRelatedExecution) {
      const cards = [
        ...players[config.hostWho].hands,
        ...players[flip(config.hostWho)].hands,
      ];
      const indexOfHandCardInsertedEvent = (e: HandCardInsertedEventArg) => {
        const index = cards.findIndex((c) => c.id === e.card.id);
        if (index === -1) {
          return Number.POSITIVE_INFINITY;
        }
        return index;
      };
      handCardInsertedEvents.sort(
        ([, a], [, b]) =>
          indexOfHandCardInsertedEvent(a) - indexOfHandCardInsertedEvent(b),
      );
    }

    if (eliminatedPlayers.size > 0) {
      const [who] = eliminatedPlayers;
      const winner = eliminatedPlayers.size === 1 ? flip(who) : null;
      this.#stateMutator.log(
        DetailLogType.Other,
        winner === null
          ? "Both players have no living characters"
          : `Player ${who} has no living characters, player ${winner} wins`,
      );
      this.#stateMutator.mutate({
        type: "changePhase",
        hasChange: true,
        newPhase: "gameEnd",
      });
      if (winner !== null) {
        this.#stateMutator.mutate({ type: "setWinner", winner });
      }
    }
    this.#eventsToResolve.push(
      ...otherEvents,
      ...handCardInsertedEvents,
      ...nonDefeatingDamageEvents,
      ...defeatingDamageEvents,
    );
    this.#pendingEvents.length = 0;
  }

  finish() {
    this.settleBoundary();
    return {
      eventsToResolve: this.#eventsToResolve,
      causedDefeat: this.#causedDefeat,
    };
  }

  private defeatCharacter(id: number, eliminatedPlayers: Set<0 | 1>) {
    const character = getEntityById(
      this.#stateMutator.state,
      id,
    ) as CharacterState;
    if (!character.variables.alive) {
      return;
    }
    this.#stateMutator.log(
      DetailLogType.Primitive,
      `${stringifyState(character)} is defeated (and no immune available)`,
    );
    for (const varName of [
      "alive",
      character.definition.specialEnergy?.variableName ?? "energy",
      "aura",
    ]) {
      this.#stateMutator.mutate({
        type: "modifyEntityVar",
        oldValue: 0,
        state: character,
        varName,
        value: varName === "aura" ? Aura.None : 0,
        direction: varName === "aura" ? null : "decrease",
      });
    }
    const { who } = getEntityArea(this.#stateMutator.state, id);
    this.#stateMutator.mutate({
      type: "setPlayerFlag",
      who,
      flagName: "hasDefeated",
      value: true,
    });
    this.#stateMutator.mutate({
      type: "removeRoundSkillLog",
      caller: getEntityById(this.#stateMutator.state, id) as CharacterState,
    });
    if (
      !this.#stateMutator.state.players[who].characters.some(
        (ch) => ch.variables.alive,
      )
    ) {
      eliminatedPlayers.add(who);
    }
  }
}
