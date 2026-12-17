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

import type { ModifyEntityVarM, Mutation } from "../base/mutation";
import {
  ActionEventArg,
  DisposeEventArg,
  GenericModifyActionEventArg,
  PlayCardEventArg,
  PlayerEventArg,
  UseSkillEventArg,
  type ActionInfo,
  type ActionInfoBase,
  type EventOrRequest,
  type InitiativeSkillEventArg,
  type InitiativeSkillInfo,
  type WithActionDetail,
} from "../base/skill";
import type { GameState } from "../base/state";
import { SkillResolver } from "../engine/skill_resolver";
import {
  applyAutoSelectedDiceToAction,
  getActiveCharacterIndex,
  getEntityArea,
  type Writable,
} from "../utils";
import { GiTcgIoNotProvideError, GiTcgPreviewAbortedError } from "../error";
import {
  ActionValidity,
  DiceType,
  PbPreviewHintType,
  type ExposedMutation,
  type FlattenOneof,
  type PreviewData,
  unFlattenOneof,
} from "@gi-tcg/typings";
import { exposeMutation } from "../io";
import { DetailLogger } from "../log";
import { getAsyncContextValue, runWithAsyncContext } from "../async_context";
import { type ImmediateOperations } from "../engine/primitive_operations";
import { StateMutator } from "../engine/state_mutator";
import type { PlayerConfig } from "./player";

export type ModifiedActionInfo = ActionInfo & {
  /** Replayed when the player chooses this action. */
  eventArg: InstanceType<typeof GenericModifyActionEventArg>;
};

class PreviewSimulation {
  readonly logger = new DetailLogger();
  private readonly mutator: StateMutator;
  private readonly imOps: ImmediateOperations;
  private readonly stateMutations: Mutation[] = [];
  private readonly exposedMutations: ExposedMutation[] = [];
  private aborted = false;
  constructor(
    initialState: GameState,
    private readonly skipError: boolean,
  ) {
    this.mutator = new StateMutator(initialState, {
      onNotify: ({ stateMutations, exposedMutations }) => {
        this.stateMutations.push(...stateMutations);
        this.exposedMutations.push(...exposedMutations);
      },
      onPause: async () => {},
      logger: this.logger,
    });
    this.imOps = this.mutator.createImmediateOperations(async (events) => {
      for (const event of events) {
        await this.previewEvent(...event);
      }
    }, "preview");
  }

  /**
   * - 对 actionInfo 应用 modifyAction
   * - 判断角色技能的主要伤害目标
   * - 判断使用手牌是否会被无效化
   * - 附属预览结果
   */
  async previewAction(actionInfo: ActionInfo) {
    // 预计算修改行动信息专用的 EventArg
    const precalcArg = new GenericModifyActionEventArg(this.state, actionInfo);
    const { who } = actionInfo;
    await this.precalculateEvent("modifyAction0", precalcArg);
    await this.precalculateEvent("modifyAction1", precalcArg);
    await this.precalculateEvent("modifyAction2", precalcArg);
    await this.precalculateEvent("modifyAction3", precalcArg);
    await this.precalculateEvent("modifyAction4", precalcArg);
    const modifiedAction: Writable<WithActionDetail<ActionInfoBase>> =
      precalcArg.action;

    const player = () => this.state.players[who];
    const activeCh = () =>
      player().characters[getActiveCharacterIndex(player())];
    switch (modifiedAction.type) {
      case "useSkill": {
        const skillInfo = modifiedAction.skill;
        const callerArea = getEntityArea(this.state, activeCh().id);
        await this.previewEvent(
          "onBeforeUseSkill",
          new UseSkillEventArg(this.state, callerArea, modifiedAction.skill),
        );
        const skillArg: InitiativeSkillEventArg = {
          targets: modifiedAction.targets,
        };
        await this.previewSkill(skillInfo, skillArg);
        await this.previewEvent(
          "onUseSkill",
          new UseSkillEventArg(this.state, callerArea, modifiedAction.skill),
        );
        modifiedAction.mainDamageTargetId = this.getMainDamageTargetId();
        break;
      }
      case "playCard": {
        const card = modifiedAction.skill.caller;
        if ((modifiedAction.cost.get(DiceType.Legend) ?? 0) > 0) {
          this.mutate({
            type: "setPlayerFlag",
            who,
            flagName: "legendUsed",
            value: true,
          });
        }
        await this.previewEvent(
          "onBeforePlayCard",
          new PlayCardEventArg(this.state, modifiedAction),
        );
        if (modifiedAction.willBeEffectless) {
          this.mutate({
            type: "removeEntity",
            from: { who, type: "hands", cardId: card.id },
            oldState: card,
            reason: "eventCardPlayNoEffect",
          });
        } else {
          const arg = { targets: modifiedAction.targets };
          await this.previewSkill(modifiedAction.skill, arg);
        }
        await this.previewEvent(
          "onPlayCard",
          new PlayCardEventArg(this.state, modifiedAction),
        );
        break;
      }
      case "switchActive": {
        await this.imOps.switchActive(who, modifiedAction.to);
        break;
      }
      case "elementalTuning": {
        const card = modifiedAction.card;
        const tuneCardEventArg = new DisposeEventArg(
          this.state,
          card,
          "elementalTuning",
          { who, type: "hands", cardId: card.id },
          null,
        );
        this.mutate({
          type: "removeEntity",
          from: { who, type: "hands", cardId: card.id },
          oldState: card,
          reason: "elementalTuning",
        });
        await this.previewEvent("onDispose", tuneCardEventArg);
        break;
      }
      case "declareEnd": {
        this.mutate({
          type: "setPlayerFlag",
          who,
          flagName: "declaredEnd",
          value: true,
        });
        await this.previewEvent(
          "onDeclareEnd",
          new PlayerEventArg(this.state, who),
        );
        break;
      }
    }
    await this.previewEvent(
      "onAction",
      new ActionEventArg(this.state, modifiedAction),
    );
    modifiedAction.preview = this.getPreviewData();
    return modifiedAction;
  }

  private get state() {
    return this.mutator.state;
  }

  private mutate(mutation: Mutation) {
    this.mutator.mutate(mutation);
  }

  private async previewSkill(
    skillInfo: InitiativeSkillInfo,
    arg: InitiativeSkillEventArg,
  ) {
    if (this.aborted) {
      return;
    }
    const mode = "preview";
    this.logger.environment = mode;
    const skillResolver = new SkillResolver(this.mutator, mode);
    try {
      await skillResolver.resolveSkill(skillInfo, arg);
    } catch (e) {
      if (e instanceof GiTcgPreviewAbortedError) {
        this.aborted = true;
      } else if (this.skipError) {
        // skip.
      } else {
        throw e;
      }
    }
  }
  private async previewEvent(...event: EventOrRequest) {
    if (this.aborted) {
      return;
    }
    const mode = "preview";
    this.logger.environment = mode;
    const skillResolver = new SkillResolver(this.mutator, mode);
    try {
      await skillResolver.resolveEvents(event);
    } catch (e) {
      if (e instanceof GiTcgPreviewAbortedError) {
        this.aborted = true;
      } else if (this.skipError) {
        // skip.
      } else {
        throw e;
      }
    }
  }
  private async precalculateEvent(...event: EventOrRequest) {
    const mode = "precalculate";
    this.logger.environment = mode;
    const skillResolver = new SkillResolver(this.mutator, mode);
    try {
      await skillResolver.resolveEvents(event);
    } catch (e) {
      if (this.skipError || e instanceof GiTcgIoNotProvideError) {
        // skip. Precalculation should not be aborted by absence of IO.
      } else {
        throw e;
      }
    }
  }

  private getMainDamageTargetId(): number | undefined {
    for (const em of this.exposedMutations) {
      if (em.$case === "damage" && em.isSkillMainDamage) {
        return em.targetId;
      }
    }
  }

  private getPreviewData(): PreviewData[] {
    const result: ExposedMutation[] = [];
    const newActives = new Map<0 | 1, ExposedMutation>();
    for (const em of this.exposedMutations) {
      if (
        em.$case === "damage" ||
        em.$case === "applyAura" ||
        em.$case === "previewHint"
      ) {
        result.push(em);
      } else if (em.$case === "switchActive") {
        newActives.set(em.who as 0 | 1, em);
      }
    }
    const newHealths = new Map<number, ModifyEntityVarM>();
    const newEnergies = new Map<number, ModifyEntityVarM>();
    const newAura = new Map<number, ModifyEntityVarM>();
    const newAlive = new Map<number, ModifyEntityVarM>();
    const newVisibleVar = new Map<number, ModifyEntityVarM>();
    for (const m of this.stateMutations) {
      switch (m.type) {
        case "modifyEntityVar": {
          const type = m.state.definition.type;
          if (type === "character") {
            const maps = {
              health: newHealths,
              energy: newEnergies,
              aura: newAura,
              alive: newAlive,
            };
            if (m.varName in maps) {
              const map = maps[m.varName as keyof typeof maps];
              map.set(m.state.id, {
                ...m,
                // keep first direction
                direction: map.get(m.state.id)?.direction ?? m.direction,
              });
            } else if (
              m.varName === m.state.definition.specialEnergy?.variableName
            ) {
              newEnergies.set(m.state.id, {
                ...m,
                varName: "energy",
                direction:
                  newEnergies.get(m.state.id)?.direction ?? m.direction,
              });
            }
          } else if (m.varName === m.state.definition.visibleVarName) {
            newVisibleVar.set(m.state.id, {
              ...m,
              direction:
                newVisibleVar.get(m.state.id)?.direction ?? m.direction,
            });
          }
          break;
        }
        case "createEntity":
        case "moveEntity":
        case "removeEntity": {
          if (
            m.type === "removeEntity" &&
            (m.reason === "equipmentReplaced" || m.reason === "equipOverridden")
          ) {
            result.push({
              $case: "previewHint",
              who: m.from.who,
              entityDefinitionId: m.oldState.definition.id,
              type: PbPreviewHintType.REPLACE_EQUIPMENT,
            });
          }
          const em = exposeMutation(this.state.config, m);
          if (em) {
            result.push(em);
          }
          break;
        }
      }
    }
    result.push(
      ...newActives.values(),
      ...[
        ...newHealths.values(),
        ...newEnergies.values(),
        ...newAura.values(),
        ...newAlive.values(),
        ...newVisibleVar.values(),
      ]
        .map((m) => exposeMutation(this.state.config, m))
        .filter((em) => em !== null),
    );
    return result.map((r) => ({
      mutation: unFlattenOneof(r as FlattenOneof<PreviewData["mutation"]>),
    }));
  }
}

interface PreviewOptions {
  skipError: boolean;
  playerConfig: Readonly<PlayerConfig>;
}

export async function modifyAndPreview(
  state: GameState,
  actionInfo: ActionInfo,
  { skipError, playerConfig }: PreviewOptions,
): Promise<ModifiedActionInfo> {
  const { who } = actionInfo;
  const initialPlayerState = state.players[who];
  const eventArg = new GenericModifyActionEventArg(state, actionInfo);
  if (actionInfo.validity !== ActionValidity.VALID) {
    return { ...actionInfo, eventArg };
  }
  const sim = new PreviewSimulation(state, skipError);
  const context = getAsyncContextValue();
  // 我们在 Promise.all 里，所以要新建 context 避免 logger 串了
  const modifiedAction = await runWithAsyncContext(
    { ...context, previewLogger: sim.logger },
    () => sim.previewAction(actionInfo),
  );
  return applyAutoSelectedDiceToAction(
    { ...modifiedAction, eventArg },
    initialPlayerState,
    playerConfig,
  );
}
