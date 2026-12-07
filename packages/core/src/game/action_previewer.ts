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
  getActiveCharacterIndex,
  getEntityArea,
  type Writable,
} from "../utils";
import { GiTcgIoNotProvideError, GiTcgPreviewAbortedError } from "../error";
import {
  ActionValidity,
  DiceType,
  type ExposedMutation,
  type FlattenOneof,
  type PreviewData,
  unFlattenOneof,
} from "@gi-tcg/typings";
import { exposeMutation } from "../io";
import { DetailLogger } from "../log";
import { getAsyncContextValue } from "../async_context";
import {
  createImmediateOperations,
  type ImmediateOperations,
} from "../engine/primitive_operations";
import { StateMutator } from "../engine/state_mutator";

export type PreparedAction = ActionInfo & {
  /** Replayed when the player chooses this action. */
  eventArg: InstanceType<typeof GenericModifyActionEventArg>;
};

class PreviewSimulation implements Disposable {
  private readonly logger = new DetailLogger();
  private readonly previousPreviewLogger: DetailLogger | undefined;

  private readonly stateMutator: StateMutator;
  readonly immediateOperations: ImmediateOperations;
  private readonly stateMutations: Mutation[] = [];
  private readonly exposedMutations: ExposedMutation[] = [];
  private previewAborted = false;
  constructor(
    initialState: GameState,
    private readonly skipError: boolean,
  ) {
    this.stateMutator = new StateMutator(initialState, {
      onNotify: ({ stateMutations, exposedMutations }) => {
        this.stateMutations.push(...stateMutations);
        this.exposedMutations.push(...exposedMutations);
      },
      onPause: async () => {},
      logger: this.logger,
    });
    this.immediateOperations = createImmediateOperations(
      this.stateMutator,
      async (events) => {
        for (const event of events) {
          await this.previewEvent(...event);
        }
      },
      "preview",
    );
    const asyncContext = getAsyncContextValue();
    if (asyncContext) {
      this.previousPreviewLogger = asyncContext.previewLogger;
      asyncContext.previewLogger = this.logger;
    }
  }

  [Symbol.dispose]() {
    const asyncContext = getAsyncContextValue();
    if (asyncContext && asyncContext.previewLogger === this.logger) {
      asyncContext.previewLogger = this.previousPreviewLogger;
    }
  }

  get state() {
    return this.stateMutator.state;
  }

  mutate(mutation: Mutation) {
    this.stateMutator.mutate(mutation);
  }

  async previewSkill(
    skillInfo: InitiativeSkillInfo,
    arg: InitiativeSkillEventArg,
  ) {
    if (this.previewAborted) {
      return;
    }
    const mode = "preview";
    this.logger.environment = mode;
    const skillResolver = new SkillResolver(this.stateMutator, mode);
    try {
      await skillResolver.resolveSkill(skillInfo, arg);
    } catch (e) {
      if (e instanceof GiTcgPreviewAbortedError) {
        this.previewAborted = true;
      } else if (this.skipError) {
        // skip.
      } else {
        throw e;
      }
    }
  }
  async previewEvent(...event: EventOrRequest) {
    if (this.previewAborted) {
      return;
    }
    const mode = "preview";
    this.logger.environment = mode;
    const skillResolver = new SkillResolver(this.stateMutator, mode);
    try {
      await skillResolver.resolveEvents(event);
    } catch (e) {
      if (e instanceof GiTcgPreviewAbortedError) {
        this.previewAborted = true;
      } else if (this.skipError) {
        // skip.
      } else {
        throw e;
      }
    }
  }
  async precalculateEvent(...event: EventOrRequest) {
    const mode = "precalculate";
    this.logger.environment = mode;
    const skillResolver = new SkillResolver(this.stateMutator, mode);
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

  getMainDamageTargetId(): number | undefined {
    for (const em of this.exposedMutations) {
      if (em.$case === "damage" && em.isSkillMainDamage) {
        return em.targetId;
      }
    }
  }

  getPreviewData(): PreviewData[] {
    const result: ExposedMutation[] = [];
    const newActives = new Map<0 | 1, ExposedMutation>();
    for (const em of this.exposedMutations) {
      if (em.$case === "damage" || em.$case === "applyAura") {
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
          const em = exposeMutation(0, m);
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
        .map((m) => exposeMutation(0, m))
        .filter((em) => em !== null),
    );
    return result.map((r) => ({
      mutation: unFlattenOneof(r as FlattenOneof<PreviewData["mutation"]>),
    }));
  }
}

/**
 * - 对 actionInfo 应用 modifyAction
 * - 判断角色技能的主要伤害目标
 * - 判断使用手牌是否会被无效化
 * - 附属预览结果
 */
export class ActionPreviewer {
  constructor(
    private readonly originalState: GameState,
    private readonly who: 0 | 1,
    private readonly skipError: boolean,
  ) {}

  async modifyAndPreview(actionInfo: ActionInfo): Promise<PreparedAction> {
    // 预计算修改行动信息，对局实际执行时会重新结算这些修改事件。
    const precalculationArg = new GenericModifyActionEventArg(
      this.originalState,
      actionInfo,
    );
    const liveModificationArg = new GenericModifyActionEventArg(
      this.originalState,
      actionInfo,
    );
    if (actionInfo.validity !== ActionValidity.VALID) {
      return {
        ...actionInfo,
        eventArg: liveModificationArg,
      };
    }
    using simulation = new PreviewSimulation(
      this.originalState,
      this.skipError,
    );
    await simulation.precalculateEvent("modifyAction0", precalculationArg);
    await simulation.precalculateEvent("modifyAction1", precalculationArg);
    await simulation.precalculateEvent("modifyAction2", precalculationArg);
    await simulation.precalculateEvent("modifyAction3", precalculationArg);
    await simulation.precalculateEvent("modifyAction4", precalculationArg);
    const modifiedAction: Writable<WithActionDetail<ActionInfoBase>> =
      precalculationArg.action;

    const player = () => simulation.state.players[this.who];
    const activeCh = () =>
      player().characters[getActiveCharacterIndex(player())];
    switch (modifiedAction.type) {
      case "useSkill": {
        const skillInfo = modifiedAction.skill;
        const callerArea = getEntityArea(simulation.state, activeCh().id);
        await simulation.previewEvent(
          "onBeforeUseSkill",
          new UseSkillEventArg(
            simulation.state,
            callerArea,
            modifiedAction.skill,
          ),
        );
        const skillArg: InitiativeSkillEventArg = {
          targets: modifiedAction.targets,
        };
        await simulation.previewSkill(skillInfo, skillArg);
        await simulation.previewEvent(
          "onUseSkill",
          new UseSkillEventArg(
            simulation.state,
            callerArea,
            modifiedAction.skill,
          ),
        );
        modifiedAction.mainDamageTargetId = simulation.getMainDamageTargetId();
        break;
      }
      case "playCard": {
        const card = modifiedAction.skill.caller;
        if ((modifiedAction.cost.get(DiceType.Legend) ?? 0) > 0) {
          simulation.mutate({
            type: "setPlayerFlag",
            who: this.who,
            flagName: "legendUsed",
            value: true,
          });
        }
        await simulation.previewEvent(
          "onBeforePlayCard",
          new PlayCardEventArg(simulation.state, modifiedAction),
        );
        if (modifiedAction.willBeEffectless) {
          simulation.mutate({
            type: "removeEntity",
            from: { who: this.who, type: "hands", cardId: card.id },
            oldState: card,
            reason: "eventCardPlayNoEffect",
          });
        } else {
          const arg = { targets: modifiedAction.targets };
          await simulation.previewSkill(modifiedAction.skill, arg);
        }
        await simulation.previewEvent(
          "onPlayCard",
          new PlayCardEventArg(simulation.state, modifiedAction),
        );
        break;
      }
      case "switchActive": {
        await simulation.immediateOperations.switchActive(
          this.who,
          modifiedAction.to,
        );
        break;
      }
      case "elementalTuning": {
        const card = modifiedAction.card;
        const tuneCardEventArg = new DisposeEventArg(
          simulation.state,
          card,
          "elementalTuning",
          { who: this.who, type: "hands", cardId: card.id },
          null,
        );
        simulation.mutate({
          type: "removeEntity",
          from: { who: this.who, type: "hands", cardId: card.id },
          oldState: card,
          reason: "elementalTuning",
        });
        await simulation.previewEvent("onDispose", tuneCardEventArg);
        break;
      }
      case "declareEnd": {
        simulation.mutate({
          type: "setPlayerFlag",
          who: this.who,
          flagName: "declaredEnd",
          value: true,
        });
        await simulation.previewEvent(
          "onDeclareEnd",
          new PlayerEventArg(simulation.state, this.who),
        );
        break;
      }
    }
    await simulation.previewEvent(
      "onAction",
      new ActionEventArg(simulation.state, modifiedAction),
    );
    return {
      ...modifiedAction,
      eventArg: liveModificationArg,
      preview: simulation.getPreviewData(),
    };
  }
}
