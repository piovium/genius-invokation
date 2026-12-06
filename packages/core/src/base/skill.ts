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
  DamageType,
  DiceType,
  Reaction,
  PreviewData,
  type ReadonlyDiceRequirement,
  type DiceRequirement,
  type ExposedMutation,
  ActionValidity,
  Aura,
  type SelectOption,
  type LunarReaction,
} from "@gi-tcg/typings";
import {
  type AnyState,
  type CharacterState,
  type EntityState,
  type GameState,
  type AttachmentState,
  stringifyState,
  PlungingStatus,
} from "./state";
import type { Mutation } from "./mutation";
import {
  REACTION_RELATIVES,
  type SwirlableElement,
  getReaction,
  isReactionRelatedTo,
  getSwirledElement,
} from "../base/reaction";
import { GiTcgCoreInternalError, GiTcgDataError } from "../error";
import type {
  CardTag,
  EntityArea,
  EntityDefinition,
  EntityType,
  EquipmentTag,
  SupportTag,
  UsagePerRoundVariableNames,
} from "./entity";
import {
  appendCost,
  costSize,
  deductCost,
  diceCostSizeOfCard,
  diceCostSize,
  getEntityArea,
  getEntityById,
  isCharacterInitiativeSkill,
  mixins,
  normalizeCost,
  type Writable,
} from "../utils";
import type { IDetailLogger } from "../log";
import type {
  CustomEvent,
  InlineCustomEvent,
  StandaloneCustomEvent,
} from "./custom_event";
import { getRaw, NoReactiveSymbol } from "../runtime/reactive";
import type { PlainCharacterState } from "../runtime/reactive/utils";
import type { MoveEntityM, RemoveEntityM } from "./mutation";
import type { SkillContext } from "../runtime/skill_context";
import { freeze, immerable, type Immutable } from "immer";
import type { ISessionPrimitiveExecutor } from "../mutator";

export interface SkillDefinitionBase<Arg, Result = SkillDescriptionReturn> {
  readonly type: "skill";
  readonly ownerType: EntityType | "character" | "attachment" | "extension";
  readonly skillType: SkillType | null;
  readonly id: number;
  readonly action: SkillDescription<Arg, Result>;
  readonly filter: SkillActionFilter<Arg>;
  readonly usagePerRoundVariableName: UsagePerRoundVariableNames | null;
}

export type StateMutationAndExposedMutation = {
  exposedMutations: ExposedMutation[];
  stateMutations: Mutation[];
};

export interface CoreSkillResult {
  readonly emittedEvents: readonly EventAndRequest[];
  readonly causeDefeated: boolean;
}

export interface SkillResult extends CoreSkillResult {
  readonly mainDamage: DamageInfo | null;
  readonly error: unknown;
  readonly innerNotify: StateMutationAndExposedMutation;
}

export type SkillDescriptionReturn = readonly [GameState, SkillResult];

export type SkillDescription<Arg, Result = SkillDescriptionReturn> = (
  state: GameState,
  skillInfo: SkillCallInfo,
  arg: Arg,
) => Result;

export type CommonSkillType = "normal" | "elemental" | "burst" | "technique";
export type SkillType = CommonSkillType | "playCard";

export type InitiativeSkillFilter = (
  state: GameState,
  skillInfo: SkillCallInfo,
  arg: InitiativeSkillEventArg,
) => boolean;

export interface InitiativeSkillEventArg {
  targets: AnyState[];
}

export type InitiativeSkillTargetGetter = (
  state: GameState,
  skillInfo: SkillCallInfo,
) => InitiativeSkillEventArg[];

export interface InitiativeSkillConfig {
  readonly requiredCost: ReadonlyDiceRequirement;
  readonly computed$costSize: number;
  readonly computed$diceCostSize: number;
  readonly getTarget: InitiativeSkillTargetGetter;
  /** 使用后是否使 caller 获得充能 */
  readonly gainEnergy: boolean;
  /** 以 useSkill/playCard action 使用时，是否默认为快速行动 */
  readonly shouldFast: boolean;
  /** 总是视为重击 */
  readonly alwaysCharged: boolean;
  /** 总是视为下落攻击 */
  readonly alwaysPlunging: boolean;
  /** 隐藏：不可作为用户选择的 action 之一 */
  readonly hidden: boolean;
  /** 不触发使用技能前&后：通常只能通过准备使用 */
  readonly omitEvents: boolean;
}

export interface InitiativeSkillDefinition extends SkillDefinitionBase<InitiativeSkillEventArg> {
  readonly triggerOn: "initiative";
  readonly initiativeSkillConfig: InitiativeSkillConfig;
}

/**
 * 结算环境：可能为
 * - `normal`：常规结算
 * - `precalculate`：预计算（骰子消耗和快速行动与否）
 * - `preview`：渲染预览数据
 */
export type SkillEnvironment = "normal" | "precalculate" | "preview";

export interface SkillInfo {
  readonly caller: AnyState;
  readonly definition: SkillDefinition;
  /**
   * 若此技能通过 `requestSkill` 如准备技能或天赋牌触发，
   * 则此字段指定上述技能的 `SkillInfo`
   */
  readonly requestBy: SkillInfo | null;
}
export interface SkillExecutionConfig {
  readonly environment: SkillEnvironment;
  readonly logger?: IDetailLogger;
}

/** Execution-only fields are omitted from skill references stored in game state. */
export interface SkillCallInfo extends SkillInfo, Partial<SkillExecutionConfig> {
  readonly executor?: ISessionPrimitiveExecutor;
}

export interface InitiativeSkillInfo extends SkillInfo {
  readonly definition: InitiativeSkillDefinition;
}
export interface PlayCardSkillInfo extends InitiativeSkillInfo {
  readonly caller: EntityState;
}

export type LooseSkillOperation<Ret = void> = (c: SkillContext<any>) => Ret;

export class SkillContextOptions<Inline extends boolean = false> {
  [immerable] = true;
  #phantomData = 0;

  constructor(readonly inline?: Inline) {}

  /**
   * 当访问 setExtensionState 时操作的扩展点 id。
   * 在传入 SkillContext 时，由 GTS 运行时指定好。
   */
  associatedExtensionId: number | null = null;
  /**
   * 当访问 callSnippet 时查找的 snippet 表。
   *
   */
  readonly gtsSnippets = new Map<string, LooseSkillOperation>();

  static readonly plain: Immutable<SkillContextOptions> = freeze(
    new SkillContextOptions(),
  );

  static fromExtId(extId: number | null) {
    const options = new SkillContextOptions();
    options.associatedExtensionId = extId;
    return freeze(options);
  }

  static readonly inline = {
    plain: freeze(new SkillContextOptions(true)),
    from(
      options: Immutable<SkillContextOptions>,
    ): Immutable<SkillContextOptions<true>> {
      // Sibling skills share snippets and can bind their extension later in the definition.
      return Object.freeze({
        ...options,
        inline: true as const,
        get associatedExtensionId() {
          return options.associatedExtensionId;
        },
      });
    },
    fromExtId(extId: number | null) {
      return this.from(SkillContextOptions.fromExtId(extId));
    },
  };
}

export interface DamageInfo {
  readonly type: Exclude<DamageType, typeof DamageType.Heal>;
  readonly value: number;
  readonly source: AnyState;
  readonly via: SkillInfo;
  readonly target: CharacterState;
  readonly targetAura: Aura;
  readonly fromReaction: Reaction | null;
  readonly enabledLunarReactions: readonly LunarReaction[];
}

export interface BakedDamageInfo extends DamageInfo {
  readonly reaction: Reaction | null;
  readonly newHealth: number;
  readonly newAura: Aura;
  readonly isSkillMainDamage: boolean;
  readonly log: string;
}

export interface DamagedRecord {
  readonly damages: readonly BakedDamageInfo[];
  readonly totalValue: number;
  readonly causeDefeated: boolean;
}
export interface DamagedRecordDraft extends Writable<DamagedRecord> {
  readonly damages: BakedDamageInfo[];
}

export type HealKind =
  | "common" // 常规治疗
  | "immuneDefeated" // 免于被击倒
  | "revive" // 复苏
  | "distribution" // 平衡生命值（水与正义）
  | "increaseMaxHealth"; // 增加最大生命值（吞星之鲸）

export interface HealInfo {
  readonly id: number;
  readonly type: typeof DamageType.Heal;
  readonly cancelled: boolean;
  readonly expectedValue: number;
  readonly value: number;
  readonly healKind: HealKind;
  readonly source: AnyState;
  readonly via: SkillInfo;
  readonly target: CharacterState;
  readonly log?: string;
}

export interface ReactionInfo {
  readonly type: Reaction;
  readonly via: SkillInfo;
  readonly target: CharacterState;
  readonly fromDamage: DamageInfo | null;
}

export interface UseSkillInfo {
  readonly type: "useSkill";
  readonly who: 0 | 1;
  readonly skill: InitiativeSkillInfo;
  readonly targets: AnyState[];
  readonly mainDamageTargetId?: number;
}

export interface PlayCardInfo {
  readonly type: "playCard";
  readonly who: 0 | 1;
  readonly skill: PlayCardSkillInfo;
  readonly targets: AnyState[];
  readonly willBeEffectless: boolean;
}

export interface SwitchActiveInfo {
  readonly type: "switchActive";
  readonly who: 0 | 1;
  readonly from: CharacterState | null;
  readonly via?: SkillInfo;
  readonly to: CharacterState;
  readonly fromReaction: boolean;
  readonly fast: boolean | null;
}

export interface ElementalTuningInfo {
  readonly type: "elementalTuning";
  readonly who: 0 | 1;
  readonly card: EntityState;
  readonly result: DiceType;
  readonly allowTuningAnyDice: boolean;
}

export interface DeclareEndInfo {
  readonly type: "declareEnd";
  readonly who: 0 | 1;
}

export type ActionInfoBase =
  | UseSkillInfo
  | PlayCardInfo
  | SwitchActiveInfo
  | ElementalTuningInfo
  | DeclareEndInfo;

export type WithActionDetail<T extends ActionInfoBase> = T & {
  readonly originalCost: ReadonlyDiceRequirement;
  readonly cost: ReadonlyDiceRequirement;
  readonly originalFast: boolean;
  readonly fast: boolean;
  readonly validity: ActionValidity;
  readonly autoSelectedDice: DiceType[];
  readonly log?: string;
  readonly preview?: PreviewData[];
};
export type ActionInfo = WithActionDetail<ActionInfoBase>;

export interface EnterEventInfo {
  readonly newState: AnyState;
  readonly overridden: EntityState | AttachmentState | null;
}

export class EventArg {
  _currentSkillInfo: SkillInfo | null = null;
  public readonly onTimeState: GameState & { [NoReactiveSymbol]: true };
  constructor(state: GameState) {
    this.onTimeState = { ...getRaw(state), [NoReactiveSymbol]: true };
  }

  protected get caller(): AnyState {
    if (this._currentSkillInfo === null) {
      throw new GiTcgCoreInternalError("EventArg caller not set");
    }
    return this._currentSkillInfo.caller;
  }

  toString() {
    return "";
  }
}

export class PlayerEventArg extends EventArg {
  constructor(
    state: GameState,
    public readonly who: 0 | 1,
  ) {
    super(state);
  }
  toString() {
    return `player ${this.who}`;
  }
}

export class ModifyRollEventArg extends PlayerEventArg {
  _fixedDice: DiceType[] = [];
  _extraRerollCount = 0;
  _log = "";
  fixDice(type: DiceType, count: number): void {
    count = Math.min(
      count,
      Math.max(
        0,
        this.onTimeState.config.initialDiceCount - this._fixedDice.length,
      ),
    );
    this._log += `${stringifyState(
      this.caller,
    )} fix ${count} [dice:${type}].\n`;
    this._fixedDice.push(...Array(count).fill(type));
  }

  addRerollCount(count: number): void {
    this._log += `${stringifyState(this.caller)} add reroll count ${count}.\n`;
    this._extraRerollCount += count;
  }
}

export class ActionEventArg<
  InfoT extends ActionInfoBase,
> extends PlayerEventArg {
  constructor(
    state: GameState,
    private readonly _action: WithActionDetail<InfoT>,
  ) {
    super(state, _action.who);
  }

  get action() {
    return this._action;
  }
  toString() {
    let text: string;
    switch (this.action.type) {
      case "useSkill":
        text = `use skill [skill:${this.action.skill.definition.id}]`;
        break;
      case "playCard":
        text = `play card ${stringifyState(this.action.skill.caller)}`;
        break;
      case "switchActive":
        text = `switch active character to ${stringifyState(this.action.to)}`;
        break;
      case "elementalTuning":
        text = `elemental tuning [dice:${this.action.result}]`;
        break;
      case "declareEnd":
        text = "declare end";
        break;
      default:
        text = "unknown action";
    }
    return `${this.action.who} ${text}, cost: ${JSON.stringify(
      this.action.cost,
    )}, fast: ${this.action.fast}`;
  }
  /** *当前* 元素骰费用（不含已经处理的打出时费用增减，含附属状态增减费）。 */
  currentDiceCostSize(): number {
    if (
      this.isUseSkill() &&
      this.action.skill.definition.initiativeSkillConfig
    ) {
      return this.action.skill.definition.initiativeSkillConfig
        .computed$diceCostSize;
    } else if (this.isPlayCard()) {
      return diceCostSizeOfCard(this.onTimeState, this.action.skill.caller);
    } else {
      return 0;
    }
  }

  isSwitchActive(): this is ActionEventArg<SwitchActiveInfo> {
    return this.action.type === "switchActive";
  }
  isPlayCard(): this is ActionEventArg<PlayCardInfo> {
    return this.action.type === "playCard";
  }
  /** 是 `useSkill` 类型的行动，即使用主动技能或特技 */
  isUseSkill(): this is ActionEventArg<UseSkillInfo> {
    return this.action.type === "useSkill";
  }
  isDeclareEnd(): this is ActionEventArg<DeclareEndInfo> {
    return this.action.type === "declareEnd";
  }
  /** 是角色主动技能（而非特技） */
  isUseCharacterSkill(): this is ActionEventArg<UseSkillInfo> {
    return this.isUseSkill() && isCharacterInitiativeSkill(this.action.skill);
  }
  isUseTechnique(): this is ActionEventArg<UseSkillInfo> {
    return this.isSkillType("technique");
  }
  isSkillOrTalentOf(
    character: PlainCharacterState,
    skillType?: CommonSkillType,
  ): boolean {
    if (this.isUseCharacterSkill()) {
      const skillDef = this.action.skill.definition;
      return (
        character.definition.skills.some((sk) => sk.id === skillDef.id) &&
        (!skillType || skillDef.skillType === skillType)
      );
    } else if (this.isPlayCard()) {
      return !!(
        this.action.skill.caller.definition.tags.includes("talent") &&
        this.action.targets.find((target) => target.id === character.id)
      );
    } else {
      return false;
    }
  }

  isSkillType(skillType: CommonSkillType): boolean {
    if (this.isUseSkill()) {
      return this.action.skill.definition.skillType === skillType;
    } else {
      return false;
    }
  }
  hasCardTag(tag: EquipmentTag | SupportTag | CardTag) {
    if (this.action.type === "playCard") {
      return this.action.skill.caller.definition.tags.includes(tag);
    } else {
      return false;
    }
  }
  hasOneOfCardTag(...tags: (EquipmentTag | SupportTag | CardTag)[]) {
    if (this.action.type === "playCard") {
      const action: PlayCardInfo = this.action;
      return tags.some((tag) =>
        action.skill.caller.definition.tags.includes(tag),
      );
    } else {
      return false;
    }
  }
}

export class ModifyActionEventArgBase<
  InfoT extends ActionInfoBase,
> extends ActionEventArg<InfoT> {
  protected _cost: DiceRequirement;
  protected _fast: boolean;
  protected _log = "";

  constructor(state: GameState, action: WithActionDetail<InfoT>) {
    super(state, action);
    this._cost = new Map(action.cost);
    this._fast = action.fast;
  }

  override get action(): WithActionDetail<InfoT> {
    return {
      ...super.action,
      cost: this.cost,
      fast: this.isFast(),
      log: this._log,
    };
  }

  get cost() {
    return normalizeCost(this._cost);
  }
  costSize() {
    return costSize(this.cost);
  }
  diceCostSize() {
    return diceCostSize(this.cost);
  }

  protected doDeductCost(availableType: DiceType[], count: number) {
    deductCost(this._cost, availableType, count);
  }

  isFast() {
    return this._fast;
  }
  canDeductVoidCost() {
    return this.cost.has(DiceType.Void);
  }
  canDeductCostOfType(
    type: Exclude<DiceType, typeof DiceType.Omni | typeof DiceType.Void>,
  ) {
    return this.cost.has(type) || this.cost.has(DiceType.Void);
  }
  canDeductCost() {
    return diceCostSize(this.cost) > 0;
  }
}

export class ModifyAction0EventArg<
  InfoT extends ActionInfoBase,
> extends ModifyActionEventArgBase<InfoT> {
  deductVoidCost(count: number) {
    this._log += `${stringifyState(
      this.caller,
    )} deduct ${count} [dice:0] from cost.\n`;
    this.doDeductCost([DiceType.Void], count);
  }

  addCost(type: DiceType, count: number) {
    this._log += `${stringifyState(
      this.caller,
    )} add ${count} [dice:${type}] to cost.\n`;
    if (type === DiceType.Omni) {
      // 找到第一种可用颜色，将 count 添加至其中
      appendCost(
        this._cost,
        [
          DiceType.Aligned,
          DiceType.Cryo,
          DiceType.Hydro,
          DiceType.Pyro,
          DiceType.Electro,
          DiceType.Anemo,
          DiceType.Geo,
          DiceType.Dendro,
          DiceType.Void,
        ],
        count,
      );
    } else {
      const currentCount = this._cost.get(type) ?? 0;
      this._cost.set(type, currentCount + count);
    }
  }
}

export class ModifyAction1EventArg<
  InfoT extends ActionInfoBase,
> extends ModifyActionEventArgBase<InfoT> {
  deductCost(type: Exclude<DiceType, typeof DiceType.Omni>, count: number) {
    this._log += `${stringifyState(
      this.caller,
    )} deduct ${count} [dice:${type}] from cost.\n`;
    // 减有色骰子时：先检查此颜色，再检查无色
    this.doDeductCost([type, DiceType.Void], count);
  }
}

export class ModifyAction2EventArg<
  InfoT extends ActionInfoBase,
> extends ModifyActionEventArgBase<InfoT> {
  deductOmniCost(count: number) {
    this._log += `${stringifyState(
      this.caller,
    )} deduct ${count} [dice:8] from cost.\n`;
    this.doDeductCost(
      [
        DiceType.Aligned,
        DiceType.Cryo,
        DiceType.Hydro,
        DiceType.Pyro,
        DiceType.Electro,
        DiceType.Anemo,
        DiceType.Geo,
        DiceType.Dendro,
        DiceType.Void,
      ],
      count,
    );
  }
}

export class ModifyAction3EventArg<
  InfoT extends ActionInfoBase,
> extends ModifyActionEventArgBase<InfoT> {
  deductAllCost() {
    this._log += `${stringifyState(this.caller)} deduct all cost.\n`;
    this._cost = new Map();
  }
}

export class ModifyAction4EventArg<
  InfoT extends ActionInfoBase,
> extends ModifyActionEventArgBase<InfoT> {
  setFastAction(): void {
    if (this._fast) {
      console?.warn?.("Potential error: fast action already set");
      console?.trace?.();
    }
    this._log += `${stringifyState(this.caller)} set fast action.\n`;
    this._fast = true;
  }
}

export const GenericModifyActionEventArg = mixins(ModifyActionEventArgBase, [
  ModifyAction0EventArg,
  ModifyAction1EventArg,
  ModifyAction2EventArg,
  ModifyAction3EventArg,
  ModifyAction4EventArg,
]);

export class SwitchActiveEventArg extends EventArg {
  constructor(
    state: GameState,
    public readonly switchInfo: SwitchActiveInfo,
  ) {
    super(state);
  }
  override toString() {
    let result = `player ${this.switchInfo.who}, switch from ${
      this.switchInfo.from ? stringifyState(this.switchInfo.from) : "(null)"
    } to ${stringifyState(this.switchInfo.to)}`;
    if (this.switchInfo.via) {
      result += `, via skill [skill:${this.switchInfo.via.definition.id}]`;
    }
    return result;
  }
}

export class UseSkillEventArg extends PlayerEventArg {
  constructor(
    state: GameState,
    public readonly callerArea: EntityArea,
    protected readonly _skillInfo: InitiativeSkillInfo,
  ) {
    super(state, callerArea.who);
  }
  get skill() {
    return this._skillInfo;
  }
  get skillCaller() {
    return this._skillInfo.caller as CharacterState | EntityState;
  }
  get techniqueCaller() {
    if (this._skillInfo.definition.skillType !== "technique") {
      throw new GiTcgDataError(`techniqueCaller only available on technique`);
    }
    if (this.callerArea.type !== "characters") {
      throw new GiTcgCoreInternalError(
        `Technique callerArea not in character zone`,
      );
    }
    return getEntityById(
      this.onTimeState,
      this.callerArea.characterId,
    ) as CharacterState;
  }
  override toString(): string {
    return `use skill [skill:${this.skill.definition.id}]`;
  }
  isSkillType(skillType: CommonSkillType): boolean {
    return this.skill.definition.skillType === skillType;
  }
}

export class PlayCardEventArg extends PlayerEventArg {
  constructor(
    state: GameState,
    public readonly playCardInfo: Extract<ActionInfo, PlayCardInfo>,
  ) {
    super(state, playCardInfo.who);
  }
  playCost() {
    return diceCostSize(this.playCardInfo.cost);
  }
  originalPlayCost() {
    return diceCostSize(this.playCardInfo.originalCost);
  }
  get card() {
    return this.playCardInfo.skill.caller;
  }
  override toString() {
    return `play card ${stringifyState(this.card)}`;
  }
  hasCardTag(tag: EquipmentTag | SupportTag | CardTag) {
    return this.card.definition.tags.includes(tag);
  }
  hasOneOfCardTag(...tags: (EquipmentTag | SupportTag | CardTag)[]) {
    return tags.some((tag) => this.card.definition.tags.includes(tag));
  }
}

export class CharacterEventArg extends EventArg {
  public readonly who: 0 | 1;
  constructor(
    state: GameState,
    public readonly character: CharacterState,
  ) {
    super(state);
    this.who = getEntityArea(state, character.id).who;
  }
  toString() {
    return stringifyState(this.character);
  }
}

export class DamageOrHealEventArg extends CharacterEventArg {
  constructor(
    state: GameState,
    ...[info, payload]: [CharacterState, DamagedRecord] | [HealInfo, "HEAL"]
  ) {
    // The event map constructs the base directly. Subclasses only initialize the target.
    if (new.target === DamageOrHealEventArg) {
      return payload === "HEAL"
        ? new HealEventArg(state, info)
        : new DamageEventArg(state, info, payload);
    }
    super(state, payload === "HEAL" ? info.target : info);
  }
  isDamage(): this is DamageEventArg {
    return this instanceof DamageEventArg;
  }
  isHeal(): this is HealEventArg {
    return this instanceof HealEventArg;
  }
}

export class DamageEventArg extends DamageOrHealEventArg {
  constructor(
    state: GameState,
    target: CharacterState,
    public readonly damagedRecord: DamagedRecord,
  ) {
    super(state, target, damagedRecord);
    this.sourceWho = getEntityArea(state, this.firstSource.id).who;
  }
  readonly sourceWho: 0 | 1;
  get targetWho() {
    return this.who;
  }
  get damages() {
    return this.damagedRecord.damages;
  }
  override toString() {
    return this.damages.map(stringifyDamageInfo).join(", ");
  }
  get firstSource(): AnyState {
    return this.damages[0].source;
  }
  get target() {
    return this.character;
  }
  get types() {
    return this.damages.map((dmg) => dmg.type);
  }
  hasElementalType() {
    return this.types.some(
      (type) => type !== DamageType.Physical && type !== DamageType.Piercing,
    );
  }
  firstSwirlableType() {
    return this.types.find(
      (type) =>
        type === DamageType.Cryo ||
        type === DamageType.Hydro ||
        type === DamageType.Pyro ||
        type === DamageType.Electro,
    );
  }
  isSwirl() {
    return (
      this.reactions.map(getSwirledElement).find((type) => type !== null) ??
      null
    );
  }
  get totalValue() {
    return this.damagedRecord.totalValue;
  }
  get causeDefeated() {
    return this.damagedRecord.causeDefeated;
  }
  get reactions(): Reaction[] {
    return this.damages.map((dmg) => dmg.reaction).filter((r) => r !== null);
  }
  hasReaction(reaction: Reaction) {
    return this.reactions.includes(reaction);
  }
  hasReactionRelatedTo(type: DamageType) {
    return this.reactions.some((reaction) =>
      REACTION_RELATIVES[reaction].includes(type),
    );
  }
  get log() {
    return this.damagedRecord.damages
      .map((damage) => damage.log ?? "")
      .join("");
  }
}

export class HealEventArg extends DamageOrHealEventArg {
  public readonly sourceWho: 0 | 1;
  constructor(
    state: GameState,
    private readonly _healInfo: HealInfo,
  ) {
    super(state, _healInfo, "HEAL");
    this.sourceWho = getEntityArea(state, _healInfo.source.id).who;
  }
  get healInfo() {
    return this._healInfo;
  }
  get expectedValue() {
    return this.healInfo.expectedValue;
  }
  get targetWho() {
    return this.who;
  }
  override toString() {
    return stringifyDamageInfo(this.healInfo).split("\n")[0];
  }
  get source() {
    return this.healInfo.source;
  }
  get target() {
    return this.healInfo.target;
  }
  get type() {
    return this.healInfo.type;
  }
  get value() {
    return this.healInfo.value;
  }
  get via() {
    return this.healInfo.via;
  }
  viaSkillType(skillType: CommonSkillType): boolean {
    return this.via.definition.skillType === skillType;
  }
  get log() {
    return this.healInfo.log ?? "";
  }
}

class ModifyHealEventArgBase extends HealEventArg {
  protected _increased = 0;
  protected _decreased = 0;
  protected _cancelled = false;
  protected _log = super.healInfo.log ?? "";

  get cancelled() {
    return this._cancelled;
  }

  /** immuneDefeated & revive cannot be modified nor cancelled */
  modifiable() {
    return !(["immuneDefeated", "revive"] as HealKind[]).includes(
      this.healInfo.healKind,
    );
  }

  override get healInfo(): HealInfo {
    const healInfo = super.healInfo;
    const expectedValue = Math.max(
      0,
      Math.ceil(healInfo.expectedValue + this._increased - this._decreased),
    );
    const targetLoss =
      healInfo.target.variables.maxHealth - healInfo.target.variables.health;
    const value = Math.min(expectedValue, targetLoss);
    return {
      ...healInfo,
      expectedValue,
      value,
      cancelled: this._cancelled,
      log: this._log,
    };
  }
}

export class ModifyHeal1EventArg extends ModifyHealEventArgBase {
  // increaseHeal(value: number) {
  //   this._log += `${stringifyState(this.caller)} increase heal by ${value}.\n`;
  //   this._increased += value;
  // }
  decreaseHeal(value: number) {
    if (this._cancelled) {
      return;
    }
    this._log += `${stringifyState(this.caller)} decrease heal by ${value}.\n`;
    this._decreased += value;
  }
}

export class ModifyHeal0EventArg extends ModifyHealEventArgBase {
  cancel() {
    this._log += `${stringifyState(this.caller)} cancel the heal.\n`;
    this._cancelled = true;
  }
}

export const GenericModifyHealEventArg = mixins(ModifyHealEventArgBase, [
  ModifyHeal0EventArg,
  ModifyHeal1EventArg,
]);

export class ModifyDamageEventArgBase extends CharacterEventArg {
  public readonly sourceWho: 0 | 1;
  protected _newDamageType: Exclude<DamageType, typeof DamageType.Heal> | null =
    null;
  protected _increased = 0;
  protected _multiplied: number | null = null;
  protected _divider = 1;
  protected _decreased = 0;
  protected _log = "";

  constructor(
    state: GameState,
    private readonly _damageInfo: DamageInfo,
  ) {
    super(state, _damageInfo.target);
    this.sourceWho = getEntityArea(state, _damageInfo.source.id).who;
  }
  get targetWho() {
    return this.who;
  }
  get enabledLunarReactions() {
    return this.damageInfo.enabledLunarReactions;
  }
  override toString() {
    return stringifyDamageInfo(this.damageInfo).split("\n")[0];
  }
  get source() {
    return this.damageInfo.source;
  }
  get target() {
    return this.damageInfo.target;
  }
  get type() {
    return this.damageInfo.type;
  }
  get value() {
    return this.damageInfo.value;
  }
  get via() {
    return this.damageInfo.via;
  }
  getReaction(): Reaction | null {
    const { targetAura, type } = this.damageInfo;
    return getReaction({
      type,
      targetAura,
      enabledLunarReactions: this.enabledLunarReactions,
    }).reaction;
  }
  isReactionRelatedTo(target: DamageType): boolean {
    return isReactionRelatedTo(this.damageInfo, target);
  }
  isSwirl(): SwirlableElement | null {
    return getSwirledElement(this.getReaction());
  }
  viaSkillType(skillType: CommonSkillType): boolean {
    return this.via.definition.skillType === skillType;
  }
  get log() {
    return this._log;
  }

  get damageInfo(): DamageInfo {
    const type = this._newDamageType ?? this._damageInfo.type;
    let value = this._damageInfo.value;
    value = value + this._increased; // 加
    const multiplier = (this._multiplied ?? 1) / this._divider;
    value = Math.ceil(value * multiplier); // 乘除
    value = Math.max(0, value - this._decreased); // 减
    return {
      ...this._damageInfo,
      type,
      value,
    };
  }
}

export class ModifyDamage0EventArg extends ModifyDamageEventArgBase {
  changeDamageType(type: Exclude<DamageType, typeof DamageType.Heal>) {
    this._log += `${stringifyState(
      this.caller,
    )} change damage type from [damage:${
      super.damageInfo.type
    }] to [damage:${type}].\n`;
    if (this._newDamageType !== null) {
      console?.warn?.("Potential error: damage type already changed");
      console?.trace?.();
    }
    this._newDamageType = type;
  }
}

export class ModifyDamageByReactionEventArg extends ModifyDamageEventArgBase {
  increaseDamageByReaction(): Reaction | null {
    const reaction = this.getReaction();
    switch (reaction) {
      case Reaction.Melt:
      case Reaction.Vaporize:
      case Reaction.Overloaded:
        this._increased += 2;
        this._log += `Reaction (${reaction}) increase damage by 2\n`;
        break;
      case Reaction.Superconduct:
      case Reaction.ElectroCharged:
      case Reaction.Frozen:
      case Reaction.CrystallizeCryo:
      case Reaction.CrystallizeHydro:
      case Reaction.CrystallizePyro:
      case Reaction.CrystallizeElectro:
      case Reaction.Burning:
      case Reaction.Bloom:
      case Reaction.Quicken:
      case Reaction.LunarBloom:
      case Reaction.LunarCrystallizeHydro:
        this._increased += 1;
        this._log += `Reaction (${reaction}) increase damage by 1`;
        break;
      default:
        // do nothing
        break;
    }
    return reaction;
  }
}

export class ModifyDamage1EventArg extends ModifyDamageEventArgBase {
  increaseDamage(value: number) {
    this._log += `${stringifyState(
      this.caller,
    )} increase damage by ${value}.\n`;
    this._increased += value;
  }
}

export class ModifyDamage2EventArg extends ModifyDamageEventArgBase {
  multiplyDamage(multiplier: number) {
    this._log += `${stringifyState(
      this.caller,
    )} multiply damage by ${multiplier}.\n`;
    // WTF are u kidding me, mhy?
    this._multiplied = (this._multiplied ?? 0) + multiplier;
  }
  divideDamage(divider: number) {
    this._log += `${stringifyState(
      this.caller,
    )} divide damage by ${divider}.\n`;
    this._divider *= divider;
  }
}

export class ModifyDamage3EventArg extends ModifyDamageEventArgBase {
  decreaseDamage(value: number) {
    this._log += `${stringifyState(
      this.caller,
    )} decrease damage by ${value}.\n`;
    this._decreased += value;
  }
}

export const GenericModifyDamageEventArg = mixins(ModifyDamageEventArgBase, [
  ModifyDamage0EventArg,
  ModifyDamageByReactionEventArg,
  ModifyDamage1EventArg,
  ModifyDamage2EventArg,
  ModifyDamage3EventArg,
]);

export class EntityEventArg<T extends AnyState = AnyState> extends EventArg {
  public readonly area: EntityArea;
  public readonly who: 0 | 1;
  constructor(
    state: GameState,
    public readonly entity: T,
  ) {
    super(state);
    this.area = getEntityArea(state, entity.id);
    this.who = this.area.who;
  }
  toString(): string {
    return stringifyState(this.entity);
  }
}

export class EnterEventArg extends EntityEventArg {
  constructor(
    state: GameState,
    private readonly enterInfo: EnterEventInfo,
  ) {
    super(state, enterInfo.newState);
  }

  get overridden():
    ((EntityState | AttachmentState) & { [NoReactiveSymbol]: true }) | null {
    const state = getRaw(this.enterInfo.overridden);
    if (state) {
      return { ...state, [NoReactiveSymbol]: true as const };
    }
    return null;
  }
  toString(): string {
    return `${super.toString()}, overridden: ${!!this.enterInfo.overridden}`;
  }
}

export class DisposeEventArg extends EntityEventArg<EntityState> {
  constructor(
    state: GameState,
    public readonly entity: EntityState,
    public readonly reason: RemoveEntityM["reason"],
    public readonly from: EntityArea,
    public readonly via: SkillInfo | null,
  ) {
    super(state, entity);
  }

  /** 是否是舍弃手牌 */
  isDiscard() {
    return this.reason === "discarded";
  }

  /** 是否是元素调和 */
  isTuning() {
    return this.reason === "elementalTuning";
  }

  isDiscardOrTuning() {
    return this.isDiscard() || this.isTuning();
  }

  diceCost() {
    return diceCostSizeOfCard(this.onTimeState, this.entity);
  }

  override toString(): string {
    return `player ${this.who} ${this.reason} card ${stringifyState(
      this.entity,
    )}`;
  }
}

export class ReactionEventArg extends CharacterEventArg {
  private readonly _callerArea: EntityArea;
  constructor(
    state: GameState,
    protected readonly _reactionInfo: ReactionInfo,
  ) {
    super(state, _reactionInfo.target);
    this._callerArea = getEntityArea(state, _reactionInfo.via.caller.id);
  }
  get fromDamage() {
    return this._reactionInfo.fromDamage;
  }

  get reactionInfo() {
    return this._reactionInfo;
  }

  get viaWho() {
    return this._callerArea.who;
  }

  get caller() {
    return this.reactionInfo.via.caller;
  }
  get target() {
    return this.reactionInfo.target;
  }
  get type() {
    return this.reactionInfo.type;
  }

  /** 是否为“角色引发的” */
  viaCharacterSkill() {
    return isCharacterInitiativeSkill(this.reactionInfo.via);
  }

  relatedTo(target: DamageType): boolean {
    return REACTION_RELATIVES[this.type].includes(target);
  }
  toString(): string {
    return `[reaction:${this.reactionInfo.type}] occurred on ${stringifyState(
      this.reactionInfo.target,
    )} via skill [skill:${this.reactionInfo.via.definition.id}]`;
  }
}

export class ModifyReactionEventArg extends ReactionEventArg {
  public readonly where: "my" | "opp";
  public readonly here: "my" | "opp";
  _cancelApplyAura = false;
  _cancelCoreEffects = false;
  constructor(
    state: GameState,
    protected readonly _reactionInfo: ReactionInfo,
  ) {
    super(state, _reactionInfo);
    [this.where, this.here] =
      this.viaWho === this.who ? ["my", "opp"] : ["opp", "my"];
  }
  cancelApplyAura() {
    this._cancelApplyAura = true;
  }
  cancelCoreEffects() {
    this._cancelCoreEffects = true;
  }
  get reactionInfo() {
    return this._reactionInfo;
  }
}

export interface ImmuneInfo {
  skill: SkillInfo;
}

export class ZeroHealthEventArg extends CharacterEventArg {
  _immuneInfo: null | ImmuneInfo = null;
  _log = "";

  // return 0 makes TS do not provide this as shortcut
  markImmune(): 0 {
    this._log += `${stringifyState(
      this.caller,
    )} makes the character immune to defeated.\n`;
    this._immuneInfo = {
      skill: this._currentSkillInfo!,
    };
    return 0;
  }
}

export class HandCardInsertedEventArg extends PlayerEventArg {
  constructor(
    state: GameState,
    who: 0 | 1,
    public readonly card: EntityState,
    public readonly reason: MoveEntityM["reason"] | "create",
    public readonly overflowed: boolean,
  ) {
    super(state, who);
  }

  override toString(): string {
    return `player ${this.who} draw card ${stringifyState(this.card)}`;
  }
}

export type DisposeOrTuneMethod =
  | "disposeFromHands"
  | "disposeFromPiles"
  | "elementalTuning"
  | "onDrawTriggered";

export class GenerateDiceEventArg extends PlayerEventArg {
  constructor(
    state: GameState,
    who: 0 | 1,
    public readonly via: SkillInfo,
    public readonly dice: DiceType,
  ) {
    super(state, who);
  }

  override toString(): string {
    return `player ${this.who} generate dice [dice:${this.dice}]`;
  }
}

export interface VariableValueChangeInfo {
  readonly varName: string;
  readonly oldValue: number;
  readonly diffValue: number;
  readonly newValue: number;
  readonly direction: "increase" | "decrease";
  readonly cancelled: boolean;
}

export class VariableEventArg extends EntityEventArg {
  constructor(
    state: GameState,
    readonly entity: AnyState,
    public readonly _info: VariableValueChangeInfo,
  ) {
    super(state, entity);
  }
  protected _cancelled = false;
  get info() {
    return this._info;
  }
}
export class BeforeVariableEventArg extends VariableEventArg {
  // TODO 似乎玛薇卡不会取消夜魂值消耗
  cancel() {
    this._cancelled = true;
  }
  override get info() {
    return {
      ...this._info,
      cancelled: this._cancelled,
    };
  }
}

export class SelectCardEventArg extends PlayerEventArg {
  constructor(
    state: GameState,
    who: 0 | 1,
    public readonly selectInfo: SelectCardInfo,
  ) {
    super(state, who);
  }
}

export class SelectOptionEventArg extends PlayerEventArg {
  constructor(
    state: GameState,
    who: 0 | 1,
    public readonly via: SkillInfo,
    public readonly prompt: string,
    public readonly options: readonly Readonly<SelectOption>[],
    public readonly selectedIndex: number,
  ) {
    super(state, who);
  }

  get selectedKey() {
    return this.options[this.selectedIndex].key;
  }

  get selectedOption() {
    return this.options[this.selectedIndex].text;
  }
}

export class CustomEventEventArg<
  T = unknown,
  E extends CustomEvent<T> = CustomEvent<T>,
> extends EntityEventArg {
  arg: T extends {} ? T & { [NoReactiveSymbol]: true } : T;
  constructor(
    state: GameState,
    entity: AnyState,
    public readonly customEvent: E,
    arg: T,
  ) {
    super(state, entity);
    this.arg = arg as any;
  }

  toString() {
    return `${this.customEvent.name}, ${this.arg}`;
  }
}

export const EVENT_MAP = {
  onBattleBegin: EventArg,
  onRoundBegin: EventArg,
  onRoundEnd: EventArg,

  modifyRoll: ModifyRollEventArg,
  onActionPhase: EventArg,
  onEndPhase: EventArg,

  replaceAction: PlayerEventArg,

  onBeforeAction: PlayerEventArg,
  modifyAction0: ModifyAction0EventArg, // 增骰、减无色
  modifyAction1: ModifyAction1EventArg, // 减有色
  modifyAction2: ModifyAction2EventArg, // 减任意
  modifyAction3: ModifyAction3EventArg, // 蒂玛乌斯 & 瓦格纳
  modifyAction4: ModifyAction4EventArg, // 快速行动
  onAction: ActionEventArg,

  onBeforeUseSkill: UseSkillEventArg,
  // modifyUseSkill: ModifyUseSkillEventArg,
  onUseSkill: UseSkillEventArg,
  onBeforePlayCard: PlayCardEventArg,
  onPlayCard: PlayCardEventArg,
  onDeclareEnd: PlayerEventArg,

  onSwitchActive: SwitchActiveEventArg,
  onHandCardInserted: HandCardInsertedEventArg,
  onReaction: ReactionEventArg,
  onGenerateDice: GenerateDiceEventArg,
  modifyChangeVariable: BeforeVariableEventArg,
  onChangeVariable: VariableEventArg,

  onSelectCard: SelectCardEventArg,
  onSelectOption: SelectOptionEventArg,
  onAdventure: EntityEventArg,

  modifyDamage0: ModifyDamage0EventArg, // 类型
  modifyDamage1: ModifyDamage1EventArg, // 加
  modifyDamage2: ModifyDamage2EventArg, // 乘除
  modifyDamage3: ModifyDamage3EventArg, // 减
  modifyHeal0: ModifyHeal0EventArg, // 取消（克洛琳德）
  modifyHeal1: ModifyHeal1EventArg, // 减（生命之契）
  modifyReaction: ModifyReactionEventArg,
  onDamageOrHeal: DamageOrHealEventArg,

  onEnter: EnterEventArg,
  onDispose: DisposeEventArg,

  modifyZeroHealth: ZeroHealthEventArg,
  onRevive: CharacterEventArg,

  onCustomEvent: CustomEventEventArg<unknown, StandaloneCustomEvent>,
  onCustomEventInline: CustomEventEventArg<unknown, InlineCustomEvent>,
} satisfies Record<string, new (...args: any[]) => EventArg>;

export type EventMap = typeof EVENT_MAP;
export type EventNames = keyof EventMap;

export const INLINE_EVENT_NAMES = [
  "onCustomEventInline",
  "modifyDamage0",
  "modifyDamage1",
  "modifyDamage2",
  "modifyDamage3",
  "modifyHeal0",
  "modifyHeal1",
  "modifyChangeVariable",
  "modifyReaction",
  "modifyZeroHealth",
] as const;

export type InlineEventNames = (typeof INLINE_EVENT_NAMES)[number];

export type EventArgOf<E extends EventNames> = InstanceType<EventMap[E]>;

export class RequestArg {
  constructor(public readonly via: SkillInfo) {}
}

class SwitchHandsRequestArg extends RequestArg {
  constructor(
    via: SkillInfo,
    public readonly who: 0 | 1,
  ) {
    super(via);
  }
}

export type SelectCardInfo =
  | {
      readonly type: "createHandCard";
      readonly cards: readonly EntityDefinition[];
    }
  | {
      readonly type: "createEntity";
      readonly cards: readonly EntityDefinition[];
    }
  | {
      readonly type: "requestPlayCard";
      readonly cards: readonly EntityDefinition[];
      /** 使用手牌的目标 */
      readonly target: PlayCardTarget;
    };

class SelectCardRequestArg extends RequestArg {
  constructor(
    via: SkillInfo,
    public readonly who: 0 | 1,
    public readonly info: SelectCardInfo,
  ) {
    super(via);
  }
}

class SelectOptionRequestArg extends RequestArg {
  constructor(
    via: SkillInfo,
    public readonly who: 0 | 1,
    public readonly prompt: string,
    public readonly options: readonly Readonly<SelectOption>[],
  ) {
    super(via);
  }
}

class AdventureRequestArg extends RequestArg {
  constructor(
    via: SkillInfo,
    public readonly who: 0 | 1,
  ) {
    super(via);
  }
}

class RerollRequestArg extends RequestArg {
  constructor(
    via: SkillInfo,
    public readonly who: 0 | 1,
    public readonly times: number,
  ) {
    super(via);
  }
}

class UseSkillRequestArg extends RequestArg {
  constructor(
    requestBy: SkillInfo,
    public readonly who: 0 | 1,
    public readonly requestingSkillId: number,
  ) {
    super(requestBy);
  }
}

export type PlayCardTarget<T = AnyState> =
  readonly T[] | "skipIfRequired" | "first" | "random";

export interface PlayCardRequestOption {
  readonly target: PlayCardTarget;
  readonly viaSelect: boolean;
}

export class PlayCardRequestArg extends RequestArg {
  constructor(
    requestBy: SkillInfo,
    public readonly who: 0 | 1,
    public readonly card: EntityState,
    public readonly requestOption: PlayCardRequestOption,
  ) {
    super(requestBy);
  }
}

class TriggerEndPhaseSkillRequestArg extends RequestArg {
  constructor(
    requestBy: SkillInfo,
    public readonly who: 0 | 1,
    public readonly requestedEntity: EntityState,
  ) {
    super(requestBy);
  }
}

const REQUEST_MAP = {
  requestSwitchHands: SwitchHandsRequestArg,
  requestSelectCard: SelectCardRequestArg,
  requestSelectOption: SelectOptionRequestArg,
  requestAdventure: AdventureRequestArg,
  requestReroll: RerollRequestArg,
  requestUseSkill: UseSkillRequestArg,
  requestPlayCard: PlayCardRequestArg,
  requestTriggerEndPhaseSkill: TriggerEndPhaseSkillRequestArg,
} satisfies Record<string, new (...args: any[]) => RequestArg>;
type RequestMap = typeof REQUEST_MAP;
type RequestNames = keyof RequestMap;

export type QueuedEventNames = Exclude<EventNames, InlineEventNames>;
export type EventAndRequestNames = QueuedEventNames | RequestNames;
type EventAndRequestMap = EventMap & RequestMap;

export type EventAndRequestConstructorArgs<E extends EventAndRequestNames> =
  ConstructorParameters<EventAndRequestMap[E]>;

export type EventAndRequestArgOf<E extends EventAndRequestNames> = InstanceType<
  EventAndRequestMap[E]
>;

const EVENT_AND_REQUEST_MAP = { ...EVENT_MAP, ...REQUEST_MAP };

export function constructEventAndRequestArg<E extends EventAndRequestNames>(
  event: E,
  ...args: EventAndRequestConstructorArgs<E>
): EventAndRequestArgOf<E> {
  const Ctor = EVENT_AND_REQUEST_MAP[event] as new (
    ...args: any[]
  ) => EventAndRequestArgOf<E>;
  return new Ctor(...args);
}

export type EventAndRequest = {
  [E in EventAndRequestNames]: [E, EventAndRequestArgOf<E>];
}[EventAndRequestNames];

export type Event = {
  [E in QueuedEventNames]: [E, EventArgOf<E>];
}[QueuedEventNames];

export type SkillActionFilter<Arg> = (
  state: GameState,
  skillInfo: SkillCallInfo,
  arg: Arg,
) => boolean;

export interface TriggeredSkillDefinition<
  E extends EventNames = EventNames,
> extends SkillDefinitionBase<
  EventArgOf<E>,
  E extends InlineEventNames ? void : SkillDescriptionReturn
> {
  readonly triggerOn: E;
  readonly initiativeSkillConfig: null;
}

export type SkillDefinition =
  InitiativeSkillDefinition | TriggeredSkillDefinition;

export function stringifyDamageInfo(damage: DamageInfo | HealInfo): string {
  if (damage.type === DamageType.Heal) {
    let result = `${stringifyState(damage.source)} heal ${
      damage.value
    } to ${stringifyState(damage.target)}, via skill [skill:${
      damage.via.definition.id
    }]`;
    result += ` (${damage.healKind})`;
    return result;
  } else {
    let result = `${stringifyState(damage.source)} deal ${
      damage.value
    } [damage:${damage.type}] to ${stringifyState(
      damage.target,
    )}, via skill [skill:${damage.via.definition.id}]`;
    return result;
  }
}
