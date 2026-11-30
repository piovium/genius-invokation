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

import { Aura } from "@gi-tcg/typings";
import { flip } from "@gi-tcg/utils";
import {
  constructEventAndRequestArg,
  type CoreSkillResult,
  type EventAndRequestNames,
  type EventAndRequestConstructorArgs,
  DamageEventArg,
  ZeroHealthEventArg,
  type EventAndRequest,
  type EventArgOf,
  type HandCardInsertedEventArg,
  type InlineEventNames,
  type SkillInfo,
  type TriggeredSkillDefinition,
  type EventNames,
  EventArg,
} from "./base/skill";
import {
  stringifyState,
  type AnyState,
  type CharacterState,
} from "./base/state";
import { DetailLogType } from "./log";
import type { StateMutator } from "./mutator";
import { allSkills, getEntityArea, getEntityById } from "./utils";

/** Each mutator collects its own batch. Inline skills contribute to their caller's batch. */
export class EventQueue {
  private pending: EventAndRequest[] = [];
  private readonly damageByTarget = new Map<
    number,
    ["onDamageOrHeal", DamageEventArg]
  >();
  private settled: EventAndRequest[] = [];
  private defeated = false;

  constructor(private readonly mutator: StateMutator) {}

  emit<E extends EventAndRequestNames>(
    name: E,
    ...args: EventAndRequestConstructorArgs<E>
  ): void;
  /** @deprecated why we need this? */
  emit<E extends EventNames>(name: E, arg: EventArgOf<E>): void;
  emit(name: EventAndRequestNames, ...args: unknown[]) {
    const arg =
      args[0] instanceof EventArg
        ? args[0]
        : constructEventAndRequestArg(
            name,
            ...(args as EventAndRequestConstructorArgs<typeof name>),
          );
    this.mutator.logger?.log(
      DetailLogType.Other,
      `Event ${name} (${arg.toString()}) emitted`,
    );
    this.enqueue(...([name, arg] as EventAndRequest));
  }

  private enqueue(...event: EventAndRequest) {
    const [name, arg] = event;
    if (name === "onDamageOrHeal" && arg.isDamage()) {
      const previous = this.damageByTarget.get(arg.target.id);
      if (previous) {
        const first = previous[1];
        previous[1] = new DamageEventArg(
          first.onTimeState,
          {
            ...first.damageInfo,
            value: first.damageInfo.value + arg.damageInfo.value,
            causeDefeated:
              first.damageInfo.causeDefeated || arg.damageInfo.causeDefeated,
            fromReaction:
              first.damageInfo.fromReaction || arg.damageInfo.fromReaction,
          },
          first.option,
        );
      } else {
        const entry: ["onDamageOrHeal", DamageEventArg] = [name, arg];
        this.damageByTarget.set(arg.target.id, entry);
        this.pending.push(entry);
      }
    } else {
      this.pending.push(event);
    }
  }

  /** Detach the current batch before dispatching any of its events. */
  drain(): readonly EventAndRequest[] {
    const events = this.pending;
    this.pending = [];
    this.damageByTarget.clear();
    return events;
  }

  emitInline<E extends InlineEventNames>(
    via: SkillInfo,
    name: E,
    arg: EventArgOf<E>,
  ) {
    using l = this.mutator.subLog(
      DetailLogType.Event,
      `Handling inline event ${name} (${arg.toString()}):`,
    );
    for (const { caller, skill } of allSkills(this.mutator.state, name)) {
      this.runInlineSkill(via, caller, skill, arg);
    }
  }

  runInlineSkill<E extends InlineEventNames>(
    via: SkillInfo,
    caller: AnyState,
    definition: TriggeredSkillDefinition<E>,
    arg: EventArgOf<E>,
  ) {
    const mutator = this.mutator;
    const info: SkillInfo = {
      caller,
      definition,
      requestBy: null,
      prepared: false,
      environment: via.environment,
      finalizeMode: "simple",
    };
    arg._currentSkillInfo = info;
    const { filter, action } = definition;
    if (!filter(mutator.state, info, arg)) {
      return;
    }
    using l = mutator.subLog(
      DetailLogType.Skill,
      `Using skill [skill:${definition.id}]`,
    );
    mutator.notify();
    const [state, result] = action(mutator.state, info, arg);
    mutator.resetState(state, result.innerNotify);
    if (result.error) {
      throw result.error;
    }
    for (const event of result.emittedEvents) {
      this.enqueue(...event);
    }
    this.defeated ||= result.causeDefeated;
  }

  /** Return only completed boundaries, including when a later batch failed. */
  takeSkillResult(): CoreSkillResult {
    const result = {
      emittedEvents: Object.freeze(this.settled),
      causeDefeated: this.defeated,
    };
    this.settled = [];
    this.defeated = false;
    return result;
  }

  settleBoundary(skill: SkillInfo) {
    if (skill.finalizeMode === "simple") {
      this.settled.push(...this.drain());
      return;
    }
    const failedPlayers = new Set<0 | 1>();
    const otherEvents: EventAndRequest[] = [];
    const hciEvents: Extract<
      EventAndRequest,
      ["onHandCardInserted", unknown]
    >[] = [];
    const safeDamageEvents: EventAndRequest[] = [];
    const criticalDamageEvents: EventAndRequest[] = [];
    // modifyZeroHealth can append events while this batch is being processed.
    for (const event of this.pending) {
      const [name, arg] = event;
      if (name === "onDamageOrHeal" && arg.isDamage()) {
        if (!arg.damageInfo.causeDefeated) {
          safeDamageEvents.push(event);
          continue;
        }
        const zeroHealth = new ZeroHealthEventArg(
          arg.onTimeState,
          arg.damageInfo,
          arg.option,
        );
        this.emitInline(skill, "modifyZeroHealth", zeroHealth);
        if (zeroHealth._immuneInfo) {
          safeDamageEvents.push([
            "onDamageOrHeal",
            new DamageEventArg(
              arg.onTimeState,
              zeroHealth.damageInfo,
              arg.option,
            ),
          ]);
        } else {
          this.defeatCharacter(arg.target.id, failedPlayers);
          criticalDamageEvents.push(event);
          this.defeated = true;
        }
      } else if (name === "onHandCardInserted") {
        if (!arg.overflowed) {
          const area = getEntityArea(this.mutator.state, arg.card.id);
          if (area.who !== arg.who || area.type !== "hands") {
            continue;
          }
        }
        hciEvents.push(event);
      } else {
        otherEvents.push(event);
      }
    }

    const { players, config } = this.mutator.state;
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
      this.mutator.log(
        DetailLogType.Other,
        winner === null
          ? "Both players have no living characters"
          : `Player ${who} has no living characters, player ${winner} wins`,
      );
      this.mutator.mutate({
        type: "changePhase",
        hasChange: true,
        newPhase: "gameEnd",
      });
      if (winner !== null) {
        this.mutator.mutate({ type: "setWinner", winner });
      }
    }

    this.drain();
    this.settled.push(
      ...otherEvents,
      ...hciEvents,
      ...safeDamageEvents,
      ...criticalDamageEvents,
    );
  }

  private defeatCharacter(id: number, failedPlayers: Set<0 | 1>) {
    const mutator = this.mutator;
    const character = getEntityById(mutator.state, id) as CharacterState;
    if (!character.variables.alive) {
      return;
    }
    mutator.log(
      DetailLogType.Primitive,
      `${stringifyState(character)} is defeated (and no immune available)`,
    );
    for (const varName of [
      "alive",
      character.definition.specialEnergy?.variableName ?? "energy",
      "aura",
    ]) {
      mutator.mutate({
        type: "modifyEntityVar",
        oldValue: 0,
        state: character,
        varName,
        value: varName === "aura" ? Aura.None : 0,
        direction: varName === "aura" ? null : "decrease",
      });
    }
    const { who } = getEntityArea(mutator.state, id);
    mutator.mutate({
      type: "setPlayerFlag",
      who,
      flagName: "hasDefeated",
      value: true,
    });
    mutator.mutate({
      type: "removeRoundSkillLog",
      caller: getEntityById(mutator.state, id) as CharacterState,
    });
    if (
      !mutator.state.players[who].characters.some((ch) => ch.variables.alive)
    ) {
      failedPlayers.add(who);
    }
  }
}
