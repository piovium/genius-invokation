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

import { Aura, DamageType, type Reaction } from "@gi-tcg/typings";
import { flip } from "@gi-tcg/utils";
import {
  constructEventAndRequestArg,
  type CoreSkillResult,
  type EventAndRequestNames,
  type EventAndRequestConstructorArgs,
  DamageEventArg,
  type DamagedRecord,
  type DamageInfo,
  ZeroHealthEventArg,
  type EventAndRequest,
  type EventArgOf,
  type HandCardInsertedEventArg,
  type InlineEventNames,
  type SkillInfo,
  type TriggeredSkillDefinition,
  type EventNames,
  EventArg,
  type BakedDamageInfo,
} from "./base/skill";
import {
  stringifyState,
  type AnyState,
  type GameState,
  type CharacterState,
} from "./base/state";
import { DetailLogType } from "./log";
import type { ISessionPrimitiveExecutor } from "./mutator";
import {
  allSkills,
  getEntityArea,
  getEntityById,
  isCharacterInitiativeSkill,
} from "./utils";
import { getReaction } from "./base/reaction";

class MutableDamagedRecord implements DamagedRecord {
  readonly damages: BakedDamageInfo[] = [];
  totalValue = 0;
  causeDefeated = false;
}

/** Inline skills contribute their events to the running batch. */
export class EventQueue {
  private readonly pending: EventAndRequest[] = [];
  private readonly damageByTarget = new Map<number, MutableDamagedRecord>();
  private readonly emittedEvents: EventAndRequest[] = [];
  private defeated = false;
  private haveMainDamage = false;

  constructor(private readonly session: ISessionPrimitiveExecutor) {}

  private get mutator() {
    return this.session.mutator;
  }

  recordDamage(damage: DamageInfo, log: string = "") {
    const { target } = damage;
    const newHealth = Math.max(0, target.variables.health - damage.value);
    const { newAura, reaction } = getReaction(damage);
    let isSkillMainDamage = false;
    if (
      !this.haveMainDamage &&
      isCharacterInitiativeSkill(damage.via) &&
      !damage.fromReaction &&
      damage.type !== DamageType.Piercing
    ) {
      isSkillMainDamage = true;
      this.haveMainDamage = true;
    }
    const baked: BakedDamageInfo = {
      ...damage,
      reaction,
      newHealth,
      newAura,
      isSkillMainDamage,
      log,
    };
    let record = this.damageByTarget.get(target.id);
    if (!record) {
      record = new MutableDamagedRecord();
      this.damageByTarget.set(target.id, record);
    }
    record.damages.push(baked);
    record.totalValue += damage.value;
    record.causeDefeated ||= newHealth === 0;
    return baked;
  }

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
    this.pending.push([name, arg] as EventAndRequest);
  }

  handleInlineEvent<E extends InlineEventNames>(
    via: SkillInfo,
    name: E,
    arg: EventArgOf<E>,
  ) {
    using l = this.mutator.subLog(
      DetailLogType.Event,
      `Handling inline event ${name} (${arg.toString()}):`,
    );
    for (const { caller, skill } of allSkills(this.mutator.state, name)) {
      this.executeInlineSkill(via, caller, skill, arg);
    }
  }

  executeInlineSkill<E extends InlineEventNames>(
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
    if (action.runInline) {
      action.runInline(this.session, info, arg);
      return;
    }
    // Low-level skill definitions can return state and events directly.
    mutator.notify();
    const [state, result] = action(mutator.state, info, arg);
    mutator.resetState(state, result.innerNotify);
    if (result.error) {
      throw result.error;
    }
    this.pending.push(...result.emittedEvents);
    this.defeated ||= result.causeDefeated;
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
    for (const [targetId, record] of this.damageByTarget) {
      const target = getEntityById(
        this.mutator.state,
        targetId,
      ) as CharacterState;
      if (record.causeDefeated) {
        // TODO what ???
        const zeroHealthEvent = new ZeroHealthEventArg(
          this.mutator.state,
          target,
        );
        this.handleInlineEvent(
          /* TODO */ null!,
          "modifyZeroHealth",
          zeroHealthEvent,
        );
        if (!zeroHealthEvent._immuneInfo) {
          this.defeatCharacter(target.id, failedPlayers);
          record.causeDefeated = true;
          this.defeated = true;
        }
      }
      const group = record.causeDefeated
        ? criticalDamageEvents
        : safeDamageEvents;
      group.push([
        "onDamageOrHeal",
        new DamageEventArg(this.mutator.state, target, record),
      ]);
    }
    for (const event of this.pending) {
      const [name, arg] = event;
      if (name === "onHandCardInserted") {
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
    this.emittedEvents.push(
      ...otherEvents,
      ...hciEvents,
      ...safeDamageEvents,
      ...criticalDamageEvents,
    );
    this.pending.length = 0;
  }

  finish(mode: SkillInfo["finalizeMode"] = "standard"): CoreSkillResult {
    this.settleBoundary(mode);
    // Phase queries can see live damage, but publish it to immutable state only when complete.
    for (const damageEvent of this.damageEvents()) {
      this.mutator.mutate({ type: "pushPhaseDamageLog", damageEvent });
    }
    return { emittedEvents: this.emittedEvents, causeDefeated: this.defeated };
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
