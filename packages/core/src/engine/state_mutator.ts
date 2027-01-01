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

import {
  DiceType,
  type ExposedMutation,
  type SelectOption,
} from "@gi-tcg/typings";
import type { EntityArea } from "../base/entity";
import {
  applyMutation,
  type Mutation,
  type StepIdM,
  type StepRandomM,
  stringifyMutation,
} from "../base/mutation";
import type { AnyState, GameState } from "../base/state";
import { GiTcgDataError } from "../error";
import { DetailLogType, type IDetailLogger } from "../log";
import { getEntityArea } from "../utils";
import type { EventOrRequest, ResolutionMode } from "../base/skill";
import {
  PrimitiveOperations,
  type ImmediateOperations,
} from "./primitive_operations";

interface NotifyOptions {
  /** 即便没有积攒的 mutations，也执行 `onNotify`。适用于首次通知。 */
  readonly force?: boolean;
  readonly canResume?: boolean;
  readonly exposedMutations?: readonly ExposedMutation[];
}

export interface StateUpdate {
  readonly state: GameState;
  readonly canResume: boolean;
  /** 自上次通知后，对局状态发生的所有变化 */
  readonly stateMutations: readonly Mutation[];
}
export interface StateNotification extends StateUpdate {
  /** 上层传入的其他变化（可直接输出前端） */
  readonly exposedMutations: readonly ExposedMutation[];
}

export interface StateMutatorConfig {
  /**
   * 详细日志输出器。
   */
  readonly logger?: IDetailLogger;

  /**
   * `notify` 时调用的接口。
   */
  readonly onNotify: (notification: StateNotification) => void;

  /**
   * `pause` 时调用的接口。
   */
  readonly onPause: (update: StateUpdate) => Promise<void>;

  readonly howToSwitchHands?: (who: 0 | 1) => Promise<number[]>;
  readonly howToReroll?: (who: 0 | 1) => Promise<number[]>;
  readonly howToSelectCard?: (who: 0 | 1, cards: number[]) => Promise<number>;
  readonly howToSelectOption?: (
    who: 0 | 1,
    prompt: string,
    options: readonly Readonly<SelectOption>[],
  ) => Promise<number>;
  readonly howToChooseActive?: (
    who: 0 | 1,
    candidates: number[],
  ) => Promise<number>;
}

type MaybeConsole = {
  log?: (...data: unknown[]) => void;
  warn?: (...data: unknown[]) => void;
  error?: (...data: unknown[]) => void;
  trace?: () => void;
};

declare global {
  var console: MaybeConsole | undefined;
}

/**
 * 管理一个状态和状态的修改；同时也进行日志管理。
 *
 * - 当状态发生修改时，向日志输出；
 * - `notify` 方法会附加所有的修改信息。
 */
export class StateMutator {
  private _state: GameState;
  private readonly areaCache = new Map<number, EntityArea>();
  private pendingNotificationMutations: Mutation[] = [];
  private pendingPauseMutations: Mutation[] = [];

  constructor(
    initialState: GameState,
    public readonly config: StateMutatorConfig,
  ) {
    this._state = initialState;
  }

  get state() {
    return this._state;
  }
  get logger() {
    return this.config.logger;
  }

  log(type: DetailLogType, value: string): void {
    return this.config.logger?.log(type, value);
  }
  subLog(type: DetailLogType, value: string) {
    return this.config.logger?.subLog(type, value);
  }

  public getEntityArea(id: number): EntityArea {
    let area = this.areaCache.get(id);
    if (!area) {
      area = getEntityArea(this.state, id);
      this.areaCache.set(id, area);
    }
    return area;
  }

  private invalidateAreaCache(state: AnyState) {
    this.areaCache.delete(state.id);
    for (const entity of "entities" in state ? state.entities : []) {
      this.invalidateAreaCache(entity);
    }
    for (const attachment of "attachments" in state ? state.attachments : []) {
      this.invalidateAreaCache(attachment);
    }
  }

  mutate(mutation: Mutation) {
    this._state = applyMutation(this.state, mutation);
    const str = stringifyMutation(mutation);
    if (str) {
      this.log(DetailLogType.Mutation, str);
    }
    this.pendingNotificationMutations.push(mutation);
    this.pendingPauseMutations.push(mutation);
    if (mutation.type === "moveEntity") {
      this.invalidateAreaCache(mutation.value);
    } else if (mutation.type === "removeEntity") {
      this.invalidateAreaCache(mutation.oldState);
    }
  }

  private takeNotification(options: NotifyOptions): StateNotification {
    const result = {
      state: this.state,
      canResume: options.canResume ?? false,
      stateMutations: this.pendingNotificationMutations,
      exposedMutations: options.exposedMutations ?? [],
    };
    this.pendingNotificationMutations = [];
    return result;
  }
  private takePauseUpdate(options: NotifyOptions): StateUpdate {
    const result = {
      state: this.state,
      canResume: options.canResume ?? false,
      stateMutations: this.pendingPauseMutations,
      exposedMutations: options.exposedMutations ?? [],
    };
    this.pendingPauseMutations = [];
    return result;
  }

  notify(options: NotifyOptions = {}) {
    const notification = this.takeNotification(options);
    if (
      options.force ||
      notification.stateMutations.length > 0 ||
      notification.exposedMutations.length > 0
    ) {
      this.config.onNotify(notification);
    }
  }

  get hasPendingMutations() {
    return this.pendingNotificationMutations.length > 0 || this.pendingPauseMutations.length > 0;
  }

  async notifyAndPause(options: NotifyOptions = {}) {
    this.notify(options);
    await this.config.onPause(this.takePauseUpdate(options));
  }

  stepRandom(): number {
    const mut: StepRandomM = {
      type: "stepRandom",
      value: 0,
    };
    this.mutate(mut);
    return mut.value;
  }
  stepId(): number {
    const mut: StepIdM = {
      type: "stepId",
      value: 0,
    };
    this.mutate(mut);
    return mut.value;
  }

  random<T>(items: readonly T[]): T {
    return items[this.stepRandom() % items.length];
  }
  private shuffleTail<T>(items: readonly T[], count: number): T[] {
    const itemsCopy = [...items];
    const stopIndex = Math.max(0, itemsCopy.length - count);
    for (let i = itemsCopy.length - 1; i >= stopIndex; i--) {
      const j = this.stepRandom() % (i + 1);
      [itemsCopy[i], itemsCopy[j]] = [itemsCopy[j], itemsCopy[i]];
    }
    return itemsCopy;
  }
  shuffle<T>(items: readonly T[]): T[] {
    return this.shuffleTail(items, items.length);
  }
  randomSubset<T>(items: readonly T[], count: number): T[] {
    if (count <= 0) return [];
    const partiallyShuffled = this.shuffleTail(
      items,
      Math.min(count, items.length),
    );
    return partiallyShuffled.slice(-count);
  }

  randomDice(count: number, alwaysOmni?: boolean): readonly DiceType[] {
    if (alwaysOmni) {
      return new Array<DiceType>(count).fill(DiceType.Omni);
    }
    const result: DiceType[] = [];
    for (let i = 0; i < count; i++) {
      result.push((this.stepRandom() % 8) + 1);
    }
    return result;
  }

  /** Fork the state for synchronous skill callbacks. */
  forkForSkill(onNotify: StateMutatorConfig["onNotify"] = () => {}) {
    return new StateMutator(this.state, {
      logger: this.logger,
      onNotify,
      onPause: async () => {
        throw new GiTcgDataError("Async operation is not permitted in skill");
      },
    });
  }

  private resetState(newState: GameState, mutations: Mutation[]) {
    if (this.state !== newState) {
      this._state = newState;
      this.areaCache.clear();
    }
    this.pendingNotificationMutations.push(...mutations);
    this.pendingPauseMutations.push(...mutations);
  }

  /** Fork the mutator, and batch inner mutations with a post-commit callback. */
  createBatchOperation(mode: ResolutionMode) {
    this.notify();
    const stateMutations: Mutation[] = [];
    const exposedMutations: ExposedMutation[] = [];
    const draftMutator = this.forkForSkill((notification) => {
      stateMutations.push(...notification.stateMutations);
      exposedMutations.push(...notification.exposedMutations);
    });
    const ops = new PrimitiveOperations(draftMutator, mode);
    return {
      ops,
      commit: (leadingMutations: ExposedMutation[] = []) => {
        draftMutator.notify();
        this.resetState(draftMutator.state, stateMutations);
        exposedMutations.unshift(...leadingMutations);
        this.notify({ exposedMutations });
      },
    };
  }

  /** Run filters and target queries on their own state fork. */
  createQueryOperations(mode: ResolutionMode = "normal") {
    return new PrimitiveOperations(this.forkForSkill(), mode);
  }

  /** Resolve each operation's event batch before returning. */
  createImmediateOperations(
    resolveEvents: (events: readonly EventOrRequest[]) => void | Promise<void>,
    mode: ResolutionMode = "normal",
  ): ImmediateOperations {
    const immediateOperations: Record<string, unknown> = Object.create(null);
    for (const [name, { value: operation }] of Object.entries(
      Object.getOwnPropertyDescriptors(PrimitiveOperations.prototype),
    )) {
      if (name !== "constructor" && typeof operation === "function") {
        immediateOperations[name] = async (...args: unknown[]) => {
          const ops = new PrimitiveOperations(this, mode);
          const result = await Reflect.apply(operation, ops, args);
          const { eventsToResolve } = ops.finishEvents();
          await resolveEvents(eventsToResolve);
          return result;
        };
      }
    }
    return immediateOperations as ImmediateOperations;
  }
}
