// Copyright (C) 2024-2025 Guyutongxue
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
  type ActionInfo,
  type CoreSkillResult,
  defineSkillInfo,
  DisposeEventArg,
  EntityEventArg,
  type Event,
  type EventAndRequest,
  EventArg,
  type InitiativeSkillEventArg,
  PlayCardEventArg,
  type PlayCardInfo,
  type PlayCardSkillInfo,
  type PlayCardTarget,
  SelectCardEventArg,
  SelectOptionEventArg,
  type SelectCardInfo,
  type SkillEnvironment,
  type SkillInfo,
  type TriggeredSkillDefinition,
  UseSkillEventArg,
} from "./base/skill";
import {
  type AnyState,
  type CharacterState,
  type EntityState,
  stringifyState,
  PlungingStatus,
} from "./base/state";
import {
  ActionValidity,
  PbSkillType,
  type ExposedMutation,
} from "@gi-tcg/typings";
import {
  allSkills,
  applyAttachmentModifications,
  type CallerAndTriggeredSkill,
  getActiveCharacterIndex,
  getEntityArea,
  getEntityById,
  initiativeSkillsOfPlayer,
  isCharacterInitiativeSkill,
  isChargedPlunging,
  isSkillDisabled,
  getPlayCardTargetCandidates,
  playSkillOfCard,
  shiftLeft,
} from "./utils";
import { flip } from "@gi-tcg/utils";
import { DetailLogType } from "./log";
import {
  StateMutator,
  wrapMutatorWithTemporaryEventQueue,
  type MutatorWithTemporaryEventQueue,
} from "./mutator";
import type { Mutation } from "./base/mutation";
import { EventQueue } from "./event_queue";

export type GeneralSkillArg = EventArg | InitiativeSkillEventArg;

interface SkillExecutorConfig {
  readonly environment: SkillEnvironment;
}

export class SkillExecutor {
  private readonly mutatorEventControl: MutatorWithTemporaryEventQueue;
  constructor(
    private mutator: StateMutator,
    private readonly config: SkillExecutorConfig,
  ) {
    this.mutatorEventControl = wrapMutatorWithTemporaryEventQueue(
      mutator,
      async (emittedEvents) => {
        await this.handleEvent(...emittedEvents);
      },
    );
  }

  get state() {
    return this.mutator.state;
  }

  private mutate(mutation: Mutation) {
    this.mutator.mutate(mutation);
  }

  /**
   * 执行并应用技能效果，返回执行过程中触发的事件列表
   * @param skillInfo
   * @param arg
   * @returns
   */
  private executeSkill(
    skillInfo: SkillInfo,
    arg: GeneralSkillArg,
  ): CoreSkillResult {
    if (this.ended()) {
      return { emittedEvents: [], causeDefeated: false };
    }
    using l = this.mutator.subLog(
      DetailLogType.Skill,
      `Using skill [skill:${skillInfo.definition.id}]`,
    );
    this.mutator.log(
      DetailLogType.Other,
      `skill caller: ${stringifyState(skillInfo.caller)}`,
    );
    const skillDef = skillInfo.definition;
    const callerArea = getEntityArea(this.state, skillInfo.caller.id);

    const oldState = this.state;
    this.mutator.notify();
    const [newState, { innerNotify, emittedEvents, error, causeDefeated }] = (0,
    skillDef.action)(
      this.state,
      {
        ...skillInfo,
        environment: this.config.environment,
        logger: this.mutator.logger,
      },
      arg as any,
    );

    const prependMutations: ExposedMutation[] = [];
    if (
      skillDef.ownerType !== "extension" &&
      skillDef.skillType !== "playCard"
    ) {
      let skillType: PbSkillType;
      switch (skillDef.skillType) {
        case "normal":
          skillType = PbSkillType.NORMAL;
          break;
        case "elemental":
          skillType = PbSkillType.ELEMENTAL;
          break;
        case "burst":
          skillType = PbSkillType.BURST;
          break;
        case "technique":
          skillType = PbSkillType.TECHNIQUE;
          break;
        default: {
          if (skillInfo.caller.definition.type === "character") {
            skillType = PbSkillType.CHARACTER_PASSIVE;
          } else if (skillInfo.caller.definition.type === "attachment") {
            skillType = PbSkillType.TRIGGERED_FROM_ITS_ATTACHMENT;
          } else {
            skillType = PbSkillType.TRIGGERED;
          }
        }
      }
      if (skillDef.initiativeSkillConfig || newState !== oldState) {
        let callerId = skillInfo.caller.id;
        const callerDefinitionId = skillInfo.caller.definition.id;
        if (
          skillInfo.caller.definition.type === "attachment" &&
          "cardId" in callerArea
        ) {
          // 若附属状态触发技能，则 callerId 应为其所属卡牌的 id
          callerId = callerArea.cardId;
        }
        prependMutations.push({
          $case: "skillUsed",
          who: callerArea.who,
          callerId,
          callerDefinitionId,
          skillDefinitionId: Math.floor(skillDef.id),
          skillType,
          triggeredOn: skillDef.triggerOn,
        });
      }
    }

    innerNotify.exposedMutations.unshift(...prependMutations);
    this.mutator.resetState(newState, innerNotify);
    if (error) {
      throw error;
    }
    if (isCharacterInitiativeSkill(skillInfo)) {
      const who = callerArea.who;
      this.mutate({
        type: "setPlungingStatus",
        who,
        value:
          this.state.players[who].plungingStatus === PlungingStatus.ELIGIBLE
            ? PlungingStatus.CONSUMED
            : PlungingStatus.NONE,
      });
    }

    return { emittedEvents, causeDefeated };
  }

  async finalizeSkill(
    skillInfo: SkillInfo,
    arg: GeneralSkillArg,
  ): Promise<void> {
    const { emittedEvents, causeDefeated } = this.executeSkill(skillInfo, arg);
    if (this.ended()) {
      return;
    }
    if (
      skillInfo.caller.definition.type === "character" &&
      skillInfo.definition.triggerOn === "initiative"
    ) {
      // 增加此回合技能计数
      const ch = getEntityById(
        this.state,
        skillInfo.caller.id,
      ) as CharacterState;
      this.mutate({
        type: "pushRoundSkillLog",
        // intentional bug here: 使用技能发起时的定义 id 而非当前的定义 id
        // e.g. 艾琳不会对导致变身的若陀龙王的技能计数
        caller: /* ch */ skillInfo.caller as CharacterState,
        skillId: skillInfo.definition.id,
      });
      // 增加充能
      if (skillInfo.definition.initiativeSkillConfig.gainEnergy) {
        if (ch.variables.alive && !ch.definition.specialEnergy) {
          this.mutator.log(
            DetailLogType.Other,
            `using skill gain 1 energy for ${stringifyState(ch)}`,
          );
          const currentEnergy = ch.variables.energy;
          const newEnergy = Math.min(currentEnergy + 1, ch.variables.maxEnergy);
          this.mutate({
            type: "modifyEntityVar",
            oldValue: 0,
            state: ch,
            varName: "energy",
            value: newEnergy,
            direction: "increase",
          });
          await this.mutator.notifyAndPause();
        }
      }
    }

    await this.handleEvent(...emittedEvents);

    // 接下来处理出战角色倒下后的切人
    // 仅当**本次**技能的使用造成倒下时才会处理
    if (this.ended() || !causeDefeated) {
      return;
    }

    const savedSwitchingFlags = this.state.players.map(
      (p) => p.defeatedSwitching,
    );
    const switchPromises = this.state.players.map(async (player, who) => {
      const [activeCh] = shiftLeft(
        player.characters,
        getActiveCharacterIndex(player),
      );
      if (activeCh.variables.alive) {
        return null;
      }
      this.mutator.log(
        DetailLogType.Other,
        `Active character of player ${who} is defeated. Waiting user choice`,
      );
      this.mutator.mutate({
        type: "setPlayerFlag",
        who,
        flagName: "defeatedSwitching",
        value: true,
      });
      const to = await this.mutator.chooseActive(who);
      const switchInfo = {
        type: "switchActive",
        who,
        from: activeCh,
        to,
        fromReaction: false,
        fast: null,
      };
      return switchInfo;
    });
    const switchInfos = await Promise.all(switchPromises);
    this.mutator.postChooseActive(
      ...switchInfos.map((info) => info?.to ?? null),
    );
    const currentTurn = this.state.currentTurn;
    for (const who of [currentTurn, flip(currentTurn)]) {
      const info = switchInfos[who];
      if (!info) {
        continue;
      }
      using l = this.mutator.subLog(
        DetailLogType.Primitive,
        `Player ${info.who} switch active from ${
          info.from ? stringifyState(info.from) : "(null)"
        } to ${stringifyState(info.to)}`,
      );
      await this.mutatorEventControl((mut) =>
        mut.switchActive(info.who, info.to),
      );
    }
    for (const who of [0, 1] as const) {
      this.mutator.mutate({
        type: "setPlayerFlag",
        who,
        flagName: "defeatedSwitching",
        value: savedSwitchingFlags[who],
      });
    }
  }

  /**
   * 将事件广播到当前棋盘，查找响应该事件的全部技能定义
   * @param event
   * @returns 响应该事件的技能定义及其 caller 的列表
   */
  private broadcastEvent(event: Event) {
    const [name, arg] = event;
    const callerAndSkills: CallerAndTriggeredSkill[] = [];
    // 对于弃置事件，额外地使被弃置的实体本身也能响应
    if (arg instanceof DisposeEventArg) {
      const caller = arg.entity as AnyState;
      const onDisposeSkills = caller.definition.skills.filter(
        (sk): sk is TriggeredSkillDefinition => sk.triggerOn === name,
      );
      callerAndSkills.push(
        ...onDisposeSkills.map((skill) => ({ caller, skill })),
      );
    }
    // 收集其它待响应技能
    callerAndSkills.push(...allSkills(this.state, name));
    return callerAndSkills;
  }

  private createHandleEventNotifies(name: string) {
    this.mutator.notify({
      mutations: [
        {
          $case: "handleEvent",
          isClose: false,
          eventName: name,
        },
      ],
    });
    return {
      [Symbol.dispose]: () => {
        this.mutator.notify({
          mutations: [
            {
              $case: "handleEvent",
              isClose: true,
              eventName: name,
            },
          ],
        });
      },
    };
  }

  /**
   * 处理事件 `events`。监听它们的技能将会被递归结算。
   * @param events
   */
  async handleEvent(...events: readonly EventAndRequest[]) {
    for (const event of events) {
      if (this.ended()) {
        return;
      }
      const [name, arg] = event;
      using guard = this.createHandleEventNotifies(name);
      if (name === "requestReroll") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `request player ${arg.who} to reroll`,
        );
        await this.mutator.reroll(arg.who, arg.times);
      } else if (name === "requestSwitchHands") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `request player ${arg.who} to switch hands`,
        );
        await this.mutatorEventControl((mut) => mut.switchHands(arg.who));
      } else if (name === "requestSelectOption") {
        const selectedIndex = await this.mutator.selectOption(
          arg.who,
          arg.prompt,
          arg.options,
        );
        await this.handleEvent([
          "onSelectOption",
          new SelectOptionEventArg(
            this.state,
            arg.who,
            arg.via,
            arg.prompt,
            arg.options,
            selectedIndex,
          ),
        ]);
      } else if (name === "requestSelectCard") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `request player ${arg.who} to select card`,
        );
        await this.mutatorEventControl((mut) =>
          mut.selectCard(arg.who, arg.via, arg.info),
        );
        await this.handleEvent([
          "onSelectCard",
          new SelectCardEventArg(this.state, arg.who, arg.info),
        ]);
      } else if (name === "requestUseSkill") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `another skill [skill:${arg.requestingSkillId}] is requested:`,
        );
        const player = this.state.players[arg.who];
        const availableSkills = initiativeSkillsOfPlayer(player, true);
        const activeCh = player.characters[getActiveCharacterIndex(player)];
        const skillDisabled = isSkillDisabled(activeCh);
        if (skillDisabled) {
          this.mutator.log(
            DetailLogType.Other,
            `Skill [skill:${
              arg.requestingSkillId
            }] (requested by ${stringifyState(
              arg.via.caller,
            )}) is requested, but current active character ${stringifyState(
              activeCh,
            )} is marked as skill-disabled`,
          );
          continue;
        }
        const skillAndCaller = availableSkills.find(
          ({ skill }) => skill.id === arg.requestingSkillId,
        );
        if (!skillAndCaller) {
          this.mutator.log(
            DetailLogType.Other,
            `Skill [skill:${
              arg.requestingSkillId
            }] (requested by ${stringifyState(
              arg.via.caller,
            )}) is not available on current active character ${stringifyState(
              activeCh,
            )}`,
          );
          continue;
        }
        const { caller, skill } = skillAndCaller;
        const skillInfo = defineSkillInfo({
          caller,
          definition: skill,
          requestBy: arg.via,
          prepared: arg.requestOption.asPrepared ?? false,
        });
        const callerArea = getEntityArea(this.state, caller.id);
        await this.handleEvent([
          "onBeforeUseSkill",
          new UseSkillEventArg(this.state, callerArea, skillInfo),
        ]);
        await this.finalizeSkill(skillInfo, { targets: [] });
        await this.handleEvent([
          "onUseSkill",
          new UseSkillEventArg(this.state, callerArea, skillInfo),
        ]);
      } else if (name === "requestPlayCard") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `request player ${arg.who} to play card ${stringifyState(arg.card)}`,
        );

        let played = false;
        using disposeViaSelectCard_ = {
          [Symbol.dispose]: () => {
            if (arg.requestOption.viaSelect && !played) {
              this.mutate({
                type: "removeEntity",
                from: { who: arg.who, type: "hands", cardId: arg.card.id },
                oldState: arg.card,
                reason: "selectedCardNotPlayed",
              });
            }
          },
        };

        const skillDef = playSkillOfCard(arg.card.definition);
        if (!skillDef) {
          this.mutator.log(
            DetailLogType.Other,
            `Card ${stringifyState(arg.card)} has no play skill, skip playing`,
          );
          continue;
        }
        const skillInfo = defineSkillInfo({
          caller: arg.card,
          definition: skillDef,
          requestBy: arg.via,
        });
        const targets = this.resolvePlayCardTargets(
          arg.who,
          arg.card,
          skillInfo,
          arg.requestOption.target,
        );
        if (!targets) {
          this.mutator.log(
            DetailLogType.Other,
            `Card ${stringifyState(arg.card)} has no valid requested targets, skip playing`,
          );
          continue;
        }
        const { shouldFast, requiredCost, willBeEffectless } =
          applyAttachmentModifications(this.state, arg.card);
        const playCardInfo: Extract<ActionInfo, PlayCardInfo> = {
          type: "playCard",
          who: arg.who,
          skill: skillInfo,
          targets: targets.targets,
          willBeEffectless,
          cost: requiredCost,
          originalCost: requiredCost,
          fast: shouldFast,
          originalFast: shouldFast,
          autoSelectedDice: [],
          validity: ActionValidity.VALID,
        };
        if (!arg.requestOption.viaSelect) {
          await this.handleEvent([
            "onBeforePlayCard",
            new PlayCardEventArg(this.state, playCardInfo),
          ]);
        }
        if (playCardInfo.willBeEffectless) {
          this.mutate({
            type: "removeEntity",
            from: { who: arg.who, type: "hands", cardId: arg.card.id },
            oldState: arg.card,
            reason: "eventCardPlayNoEffect",
          });
        } else {
          await this.finalizeSkill(skillInfo, targets);
        }
        played = true;
        if (!arg.requestOption.viaSelect) {
          await this.handleEvent([
            "onPlayCard",
            new PlayCardEventArg(this.state, playCardInfo),
          ]);
        }
      } else if (name === "requestAdventure") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `request player ${arg.who} to adventure`,
        );
        const hisSupports = this.state.players[arg.who].supports;
        const currentSpot = hisSupports.find((et) =>
          et.definition.tags.includes("adventureSpot"),
        );
        if (currentSpot) {
          this.mutate({
            type: "modifyEntityVar",
            oldValue: 0,
            state: currentSpot,
            varName: "exp",
            value: currentSpot.variables.exp! + 1,
            direction: "increase",
          });
          await this.handleEvent([
            "onAdventure",
            new EntityEventArg(this.state, currentSpot),
          ]);
        } else {
          const spots = this.state.data.entities
            .values()
            .filter((d) => d.tags.includes("adventureSpot"))
            .toArray();
          const selectCardInfo: SelectCardInfo = {
            type: "requestPlayCard",
            cards: this.mutator.randomSubset(
              spots,
              this.state.config.adventureSpotCandidatesCount,
            ),
            target: "skipIfRequired",
          };
          await this.mutatorEventControl((mut) =>
            mut.selectCard(arg.who, arg.via, selectCardInfo),
          );
          await this.handleEvent([
            "onSelectCard",
            new SelectCardEventArg(this.state, arg.who, selectCardInfo),
          ]);
        }
      } else if (name === "requestTriggerEndPhaseSkill") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `Triggering end phase skills of ${arg.requestedEntity}`,
        );
        for (const skill of arg.requestedEntity.definition.skills) {
          if (skill.triggerOn !== "onEndPhase") {
            continue;
          }
          const skillInfo = defineSkillInfo({
            caller: arg.requestedEntity,
            definition: skill,
            requestBy: arg.via,
          });
          const eventArg = new EventArg(this.state);
          if (!(0, skill.filter)(this.state, skillInfo, eventArg)) {
            continue;
          }
          await this.finalizeSkill(skillInfo, eventArg);
        }
      } else {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `Handling event ${name} (${arg.toString()}):`,
        );
        const callerAndSkills = this.broadcastEvent(event);
        for (const { caller, skill } of callerAndSkills) {
          const skillInfo = defineSkillInfo({
            caller,
            definition: skill,
          });
          arg._currentSkillInfo = skillInfo;
          if (!(0, skill.filter)(this.state, skillInfo, arg)) {
            continue;
          }
          await this.finalizeSkill(skillInfo, arg);
        }
        if (
          name === "onUseSkill" &&
          this.state.players[arg.who].plungingStatus === PlungingStatus.CONSUMED
        ) {
          this.mutate({
            type: "setPlungingStatus",
            who: arg.who,
            value: PlungingStatus.NONE,
          });
        }
      }
    }
  }

  private ended() {
    return this.state.phase === "gameEnd";
  }

  private resolvePlayCardTargets(
    who: 0 | 1,
    card: EntityState,
    skillInfo: PlayCardSkillInfo,
    target: PlayCardTarget,
  ): InitiativeSkillEventArg | null {
    const skill = skillInfo.definition;
    if (Array.isArray(target)) {
      const arg = { targets: [...target] };
      return (0, skill.filter)(this.state, skillInfo, arg) ? arg : null;
    }

    const candidates = getPlayCardTargetCandidates(
      this.state,
      who,
      card,
      skillInfo,
    ).filter((arg) => (0, skill.filter)(this.state, skillInfo, arg));
    if (target === "skipIfRequired") {
      return candidates.find((arg) => arg.targets.length === 0) ?? null;
    }
    if (candidates.length === 0) {
      return null;
    }
    if (target === "first") {
      return candidates[0];
    }
    const randomValue = this.mutator.stepRandom();
    return candidates[randomValue % candidates.length];
  }

  static async executeSkill(
    mutator: StateMutator,
    skill: SkillInfo,
    arg: GeneralSkillArg,
  ) {
    const executor = new SkillExecutor(mutator, { environment: "normal" });
    await executor.finalizeSkill(skill, arg);
    return executor.state;
  }
  static async handleEvent(mutator: StateMutator, ...event: EventAndRequest) {
    return SkillExecutor.handleEvents(mutator, [event]);
  }
  static async handleEvents(
    mutator: StateMutator,
    events: readonly EventAndRequest[],
  ) {
    const executor = new SkillExecutor(mutator, { environment: "normal" });
    await executor.handleEvent(...events);
    return executor.state;
  }
}
