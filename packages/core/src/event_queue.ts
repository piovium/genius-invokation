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
  constructEventAndRequestArg,
  type CoreSkillResult,
  type EventAndRequestNames,
  type EventAndRequestConstructorArgs,
  DamageEventArg,
  type DamageInfo,
  ZeroHealthEventArg,
  type EventAndRequest,
  type EventArgOf,
  type HandCardInsertedEventArg,
  type InlineEventNames,
  type SkillInfo,
  type TriggeredSkillDefinition,
  type QueuedEventNames,
  EventArg,
  type BakedDamageInfo,
  type DamagedRecordDraft,
} from "./base/skill";
import {
  stringifyState,
  type AnyState,
  type CharacterState,
} from "./base/state";
import { DetailLogType } from "./log";
import type { ISessionPrimitiveExecutor, StateMutator } from "./mutator";
import {
  allSkills,
  getEntityArea,
  getEntityById,
  isCharacterInitiativeSkill,
} from "./utils";
import { getReaction } from "./base/reaction";

/** Inline skills contribute their events to the running batch. */
export class EventQueue {
  readonly #events: EventAndRequest[] = [];
  readonly #damageByTarget = new Map<number, DamagedRecordDraft>();
  // A target emits once per boundary, with the skill's cumulative damage record.
  readonly #boundaryDamage = new Map<number, DamageEventArg>();
  readonly #settledEvents: EventAndRequest[] = [];
  #defeated = false;
  #mainDamage: BakedDamageInfo | null = null;

  get mainDamage() {
    return this.#mainDamage;
  }
  readonly #mutator: StateMutator;

  constructor(private readonly primitiveExecutor: ISessionPrimitiveExecutor) {
    this.#mutator = primitiveExecutor.mutator;
  }

  recordDamage(damage: DamageInfo, log: string = "") {
    const { target } = damage;
    const oldHealth = target.variables.health;
    const newHealth = Math.max(0, oldHealth - damage.value);
    const { newAura, reaction } = getReaction(damage);
    const isSkillMainDamage =
      this.#mainDamage === null &&
      isCharacterInitiativeSkill(damage.via, true) &&
      damage.fromReaction === null &&
      damage.type !== DamageType.Piercing;
    const baked: BakedDamageInfo = {
      ...damage,
      reaction,
      newHealth,
      newAura,
      isSkillMainDamage,
      log,
    };
    if (isSkillMainDamage) {
      this.#mainDamage = baked;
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
    record.damages.push(baked);
    record.totalValue += damage.value;
    if (!this.#boundaryDamage.has(target.id)) {
      this.#boundaryDamage.set(
        target.id,
        new DamageEventArg(this.#mutator.state, target, record),
      );
    }
    return baked;
  }

  emit<E extends EventAndRequestNames>(
    name: E,
    ...args: EventAndRequestConstructorArgs<E>
  ): void;
  /** @deprecated why we need this? */
  emit<E extends QueuedEventNames>(name: E, arg: EventArgOf<E>): void;
  emit(name: EventAndRequestNames, ...args: unknown[]) {
    const arg =
      args[0] instanceof EventArg
        ? args[0]
        : constructEventAndRequestArg(
            name,
            ...(args as EventAndRequestConstructorArgs<typeof name>),
          );
    this.#mutator.logger?.log(
      DetailLogType.Other,
      `Event ${name} (${arg.toString()}) emitted`,
    );
    this.#events.push([name, arg] as EventAndRequest);
  }

  handleInlineEvent<E extends InlineEventNames>(name: E, arg: EventArgOf<E>) {
    using l = this.#mutator.subLog(
      DetailLogType.Event,
      `Handling inline event ${name} (${arg.toString()}):`,
    );
    for (const { caller, skill } of allSkills(this.#mutator.state, name)) {
      this.executeInlineSkill(caller, skill, arg);
    }
  }

  executeInlineSkill<E extends InlineEventNames>(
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
    const callInfo = { ...info, executor: this.primitiveExecutor };
    if (!filter(this.#mutator.state, callInfo, arg)) {
      return;
    }
    using l = this.#mutator.subLog(
      DetailLogType.Skill,
      `Using skill [skill:${definition.id}]`,
    );
    action(this.#mutator.state, callInfo, arg);
  }

  settleBoundary() {
    const failedPlayers = new Set<0 | 1>();
    const otherEvents: EventAndRequest[] = [];
    const hciEvents: Extract<
      EventAndRequest,
      ["onHandCardInserted", unknown]
    >[] = [];
    const safeDamageEvents: EventAndRequest[] = [];
    const criticalDamageEvents: EventAndRequest[] = [];
    // Immunity skills may contribute more damage and ordinary events to this boundary.
    for (const [targetId, dmgEvent] of this.#boundaryDamage) {
      const target = getEntityById(
        this.#mutator.state,
        targetId,
      ) as CharacterState;
      if (target.variables.alive && target.variables.health === 0) {
        const zeroHealthEvent = new ZeroHealthEventArg(
          this.#mutator.state,
          target,
        );
        this.handleInlineEvent("modifyZeroHealth", zeroHealthEvent);
        if (!zeroHealthEvent._immuneInfo) {
          this.defeatCharacter(target.id, failedPlayers);
          this.#damageByTarget.get(targetId)!.causeDefeated = true;
          this.#defeated = true;
        }
      }
      const group = dmgEvent.causeDefeated
        ? criticalDamageEvents
        : safeDamageEvents;
      group.push(["onDamageOrHeal", dmgEvent]);
    }
    for (const event of this.#events) {
      const [name, arg] = event;
      if (name === "onHandCardInserted") {
        if (!arg.overflowed) {
          const area = getEntityArea(this.#mutator.state, arg.card.id);
          if (area.who !== arg.who || area.type !== "hands") {
            continue;
          }
        }
        hciEvents.push(event);
      } else {
        otherEvents.push(event);
      }
    }

    const { players, config } = this.#mutator.state;
    if (config.hostRelatedExecution) {
      const cards = [
        ...players[config.hostWho].hands,
        ...players[flip(config.hostWho)].hands,
      ];
      const indexOfHciEvent = (e: HandCardInsertedEventArg) => {
        const index = cards.findIndex((c) => c.id === e.card.id);
        if (index === -1) {
          return Number.POSITIVE_INFINITY;
        }
        return index;
      };
      hciEvents.sort(([, a], [, b]) => indexOfHciEvent(a) - indexOfHciEvent(b));
    }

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
    this.#settledEvents.push(
      ...otherEvents,
      ...hciEvents,
      ...safeDamageEvents,
      ...criticalDamageEvents,
    );
    this.#events.length = 0;
    this.#boundaryDamage.clear();
  }

  *damageEvents() {
    for (const [name, arg] of this.#settledEvents) {
      if (name === "onDamageOrHeal" && arg.isDamage()) {
        yield arg;
      }
    }
    yield* this.#boundaryDamage.values();
  }

  finish(): CoreSkillResult {
    this.settleBoundary();
    // Publish records once all hits have been added, including hits across boundaries.
    for (const damageEvent of this.damageEvents()) {
      this.#mutator.mutate({ type: "pushPhaseDamageLog", damageEvent });
    }
    return {
      emittedEvents: this.#settledEvents,
      causeDefeated: this.#defeated,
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
      !this.#mutator.state.players[who].characters.some((ch) => ch.variables.alive)
    ) {
      failedPlayers.add(who);
    }
  }
}
