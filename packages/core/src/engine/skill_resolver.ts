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
  DisposeEventArg,
  EntityEventArg,
  type EventOrRequest,
  EventArg,
  type InitiativeSkillEventArg,
  PlayCardEventArg,
  type PlayerEventArg,
  type PlayCardInfo,
  type PlayCardSkillInfo,
  type PlayCardTarget,
  type QueuedEvent,
  SelectCardEventArg,
  SelectOptionEventArg,
  type SelectCardInfo,
  type ResolutionMode,
  type SkillInfo,
  type TriggeredSkillDefinition,
  UseSkillEventArg,
  type InitiativeSkillInfo,
} from "../base/skill";
import {
  type AnyState,
  type CharacterState,
  stringifyState,
  PlungingStatus,
} from "../base/state";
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
  isSkillDisabled,
  getPlayCardTargetCandidates,
  playSkillOfCard,
} from "../utils";
import { flip } from "@gi-tcg/utils";
import { DetailLogType } from "../log";
import { type ImmediateOperations } from "./primitive_operations";
import type { StateMutator } from "./state_mutator";
import type { Mutation } from "../base/mutation";
import type { EntityArea } from "../base/entity";

export type SkillInvocationArg = EventArg | InitiativeSkillEventArg;

export class SkillResolver {
  private readonly imOps: ImmediateOperations;
  constructor(
    private readonly mutator: StateMutator,
    private readonly mode: ResolutionMode = "normal",
  ) {
    this.imOps = mutator.createImmediateOperations(
      (events) => this.resolveEvents(...events),
      mode,
    );
  }

  private get state() {
    return this.mutator.state;
  }

  private mutate(mutation: Mutation) {
    this.mutator.mutate(mutation);
  }

  private invokeSkill(skillInfo: SkillInfo, arg: SkillInvocationArg) {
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
    const who = callerArea.who;
    const isPlungingStatus = (st: PlungingStatus) =>
      this.state.players[who].plungingStatus === st;

    if (isCharacterInitiativeSkill(skillInfo)) {
      this.mutator.mutate({
        type: "setPlungingStatus",
        who,
        value: isPlungingStatus(PlungingStatus.Eligible)
          ? PlungingStatus.Consuming
          : PlungingStatus.None,
      });
    }
    const { ops, commit } = this.mutator.createBatchOperation(this.mode);
    let result;
    try {
      (0, skillDef.action)(ops, skillInfo, arg as any);
      result = ops.finishEvents();
    } finally {
      const showSkillUsed =
        skillDef.ownerType !== "extension" &&
        skillDef.skillType !== "playCard" &&
        (skillDef.initiativeSkillConfig || ops.state !== this.state);
      commit(showSkillUsed ? [skillUsedMutation(skillInfo, callerArea)] : []);
    }
    if (
      isCharacterInitiativeSkill(skillInfo) &&
      // 技能执行中新产出的切人，此时进入的 Eligible 态需保持不被 Consumed
      !isPlungingStatus(PlungingStatus.Eligible)
    ) {
      this.mutate({
        type: "setPlungingStatus",
        who,
        value: isPlungingStatus(PlungingStatus.Consuming)
          ? PlungingStatus.Consumed
          : PlungingStatus.None,
      });
    }

    return result;
  }

  async resolveSkill(
    skillInfo: SkillInfo,
    arg: SkillInvocationArg,
  ): Promise<void> {
    if (this.gameEnded()) {
      return;
    }
    const { eventsToResolve, causeDefeated: causedDefeat } = this.invokeSkill(
      skillInfo,
      arg,
    );
    if (this.gameEnded()) {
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

    await this.resolveEvents(...eventsToResolve);

    // 接下来处理出战角色倒下后的切人
    // 仅当**本次**技能的使用造成倒下时才会处理
    if (this.gameEnded() || !causedDefeat) {
      return;
    }

    const savedSwitchingFlags = this.state.players.map(
      (p) => p.defeatedSwitching,
    );
    const activeCharacters = this.state.players.map(
      (player) => player.characters[getActiveCharacterIndex(player)],
    );
    const defeatedPlayers = ([0, 1] as const).filter(
      (who) => !activeCharacters[who].variables.alive,
    );
    for (const who of defeatedPlayers) {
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
    }
    const choices = await this.imOps.chooseActive(...defeatedPlayers);
    const currentTurn = this.state.currentTurn;
    for (const who of [currentTurn, flip(currentTurn)]) {
      const to = choices[defeatedPlayers.indexOf(who)];
      if (!to) {
        continue;
      }
      using l = this.mutator.subLog(
        DetailLogType.Primitive,
        `Player ${who} switch active from ${stringifyState(activeCharacters[who])} to ${stringifyState(to)}`,
      );
      await this.imOps.switchActive(who, to);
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

  findReplacementSkill(eventArg: PlayerEventArg): SkillInfo | null {
    const skills = allSkills(this.state, "replaceAction");
    for (const { caller, skill } of skills) {
      const skillInfo: SkillInfo = {
        caller,
        definition: skill,
        requestBy: null,
      };
      if (
        skill.filter(
          this.mutator.createQueryOperations(this.mode),
          skillInfo,
          eventArg,
        )
      ) {
        return skillInfo;
      }
    }
    return null;
  }

  private collectTriggeredSkills(event: QueuedEvent) {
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

  private openEventNotification(name: string) {
    this.mutator.notify({
      exposedMutations: [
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
          exposedMutations: [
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
  async resolveEvents(...events: readonly EventOrRequest[]) {
    for (const event of events) {
      if (this.gameEnded()) {
        return;
      }
      const [name, arg] = event;
      using guard = this.openEventNotification(name);
      if (name === "requestReroll") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `request player ${arg.who} to reroll`,
        );
        await this.imOps.reroll(arg.who, arg.times);
      } else if (name === "requestSwitchHands") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `request player ${arg.who} to switch hands`,
        );
        await this.imOps.switchHands(arg.who);
      } else if (name === "requestSelectOption") {
        const selectedIndex = await this.imOps.selectOption(
          arg.who,
          arg.prompt,
          arg.options,
        );
        await this.resolveEvents([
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
        await this.imOps.selectCard(arg.who, arg.via, arg.info);
        await this.resolveEvents([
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
        const skillInfo: InitiativeSkillInfo = {
          caller,
          definition: skill,
          requestBy: arg.via,
        };
        const callerArea = getEntityArea(this.state, caller.id);
        await this.resolveEvents([
          "onBeforeUseSkill",
          new UseSkillEventArg(this.state, callerArea, skillInfo),
        ]);
        await this.resolveSkill(skillInfo, { targets: [] });
        await this.resolveEvents([
          "onUseSkill",
          new UseSkillEventArg(this.state, callerArea, skillInfo),
        ]);
      } else if (name === "requestPlayCard") {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `request player ${arg.who} to play card ${stringifyState(arg.card)}`,
        );
        const area = getEntityArea(this.state, arg.card.id);
        if (area.type !== "hands" || area.who !== arg.who) {
          this.mutator.log(
            DetailLogType.Other,
            `Card ${stringifyState(arg.card)} is not in player ${arg.who}'s hands, skip playing`,
          );
          continue;
        }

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
        const skillInfo: PlayCardSkillInfo = {
          caller: arg.card,
          definition: skillDef,
          requestBy: arg.via,
        };
        const targets = this.resolvePlayCardTargets(
          arg.who,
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
          await this.resolveEvents([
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
          await this.resolveSkill(skillInfo, targets);
        }
        played = true;
        if (!arg.requestOption.viaSelect) {
          await this.resolveEvents([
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
          await this.resolveEvents([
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
          await this.imOps.selectCard(arg.who, arg.via, selectCardInfo);
          await this.resolveEvents([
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
          const skillInfo: SkillInfo = {
            caller: arg.requestedEntity,
            definition: skill,
            requestBy: arg.via,
          };
          const eventArg = new EventArg(this.state);
          if (
            !(0, skill.filter)(
              this.mutator.createQueryOperations(this.mode),
              skillInfo,
              eventArg,
            )
          ) {
            continue;
          }
          await this.resolveSkill(skillInfo, eventArg);
        }
      } else {
        using l = this.mutator.subLog(
          DetailLogType.Event,
          `Handling event ${name} (${arg.toString()}):`,
        );
        const callerAndSkills = this.collectTriggeredSkills(event);
        for (const { caller, skill } of callerAndSkills) {
          const skillInfo: SkillInfo = {
            caller,
            definition: skill,
            requestBy: null,
          };
          arg._currentSkillInfo = skillInfo;
          if (
            !(0, skill.filter)(
              this.mutator.createQueryOperations(this.mode),
              skillInfo,
              arg,
            )
          ) {
            continue;
          }
          await this.resolveSkill(skillInfo, arg);
        }
        if (
          name === "onUseSkill" &&
          this.state.players[arg.who].plungingStatus === PlungingStatus.Consumed
        ) {
          this.mutate({
            type: "setPlungingStatus",
            who: arg.who,
            value: PlungingStatus.None,
          });
        }
      }
    }
  }

  private gameEnded() {
    return this.state.phase === "gameEnd";
  }

  private resolvePlayCardTargets(
    who: 0 | 1,
    skillInfo: PlayCardSkillInfo,
    target: PlayCardTarget,
  ): InitiativeSkillEventArg | null {
    const skill = skillInfo.definition;
    const matchesFilter = (arg: InitiativeSkillEventArg) =>
      (0, skill.filter)(
        this.mutator.createQueryOperations(this.mode),
        skillInfo,
        arg,
      );
    if (Array.isArray(target)) {
      const arg = { targets: [...target] };
      return matchesFilter(arg) ? arg : null;
    }

    const candidates = getPlayCardTargetCandidates(
      this.mutator.createQueryOperations(this.mode),
      who,
      skillInfo,
    ).filter(matchesFilter);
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
}

function skillUsedMutation(
  { definition, caller }: SkillInfo,
  callerArea: EntityArea,
): ExposedMutation {
  let skillType: PbSkillType;
  switch (definition.skillType) {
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
      if (caller.definition.type === "character") {
        skillType = PbSkillType.CHARACTER_PASSIVE;
      } else if (caller.definition.type === "attachment") {
        skillType = PbSkillType.TRIGGERED_FROM_ITS_ATTACHMENT;
      } else {
        skillType = PbSkillType.TRIGGERED;
      }
    }
  }
  return {
    $case: "skillUsed",
    who: callerArea.who,
    // 若附属状态触发技能，则 callerId 应为其所属卡牌的 id
    callerId:
      caller.definition.type === "attachment" && "cardId" in callerArea
        ? callerArea.cardId
        : caller.id,
    callerDefinitionId: caller.definition.id,
    skillDefinitionId: Math.floor(definition.id),
    skillType,
    triggeredOn: definition.triggerOn,
  };
}
