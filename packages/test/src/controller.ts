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
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import {
  Action,
  ActionValidity,
  createRpcResponse,
  RpcRequest,
  RpcResponse,
} from "@gi-tcg/typings";
import { $, AnyState, Game, GameState, IQuery, QueryFn } from "@gi-tcg/core";
import { CardHandle, CharacterHandle, SkillHandle } from "@gi-tcg/core/data";
import { Ref } from "./setup";
import { StatesMatcher } from "./matcher";

class IoResultPromise extends Promise<TestController> {
  // #controller!: TestController;
  // #ioHandler!: (controller: TestController) => void;

  #manual = false;

  #resolve: (controller: TestController) => void;
  #reject: (reason: any) => void;

  // The below magic #1 and #2 is required for extending Promise.
  // That is, the subclass of Promise must have an executor function in its constructor, and use it in the `super`'s executor.
  private constructor(
    executor = void 0, // magic #1
  ) {
    let resolve, reject;
    super(
      executor ?? // magic #2
        ((res, rej) => {
          resolve = res;
          reject = rej;
        }),
    );
    this.#resolve = resolve!;
    this.#reject = reject!;
  }

  static create(
    controller: TestController,
    ioHandler: (controller: TestController) => void,
  ) {
    const result = new IoResultPromise();
    // result.#controller = controller;
    // result.#ioHandler = ioHandler;
    controller
      .stepToNextAction()
      .then(ioHandler)
      .then(() => {
        if (result.#manual) {
          return controller;
        } else {
          return controller.stepToNextAction();
        }
      })
      .then(result.#resolve)
      .catch(result.#reject);
    return result;
  }

  /** Do not automatically step to next action on this await */
  manual() {
    this.#manual = true;
    return this;
  }
}

type PlayerRequest = NonNullable<RpcRequest["request"]>;

class IoController {
  private rpcReady = Promise.withResolvers<void>();
  private awaitingRpc: {
    request: PlayerRequest;
    resolve: (response: RpcResponse) => void;
  } | null = null;

  constructor(
    private controller: TestController,
    private who: 0 | 1,
  ) {
    const player = controller.game.players[who];
    player.config = { allowTuningAnyDice: true, alwaysOmni: true };
    player.io.rpc = async (rpc) => {
      const request = rpc.request!;
      if (request.$case === "rerollDice") {
        return createRpcResponse("rerollDice", { diceToReroll: [] });
      }
      if (this.awaitingRpc) {
        throw new Error(
          `Player ${who} is still awaiting ${this.awaitingRpc.request.$case}, cannot request ${request.$case}`,
        );
      }
      const { promise, resolve } = Promise.withResolvers<RpcResponse>();
      this.awaitingRpc = { request, resolve };
      this.rpcReady.resolve();
      return promise;
    };
  }

  /** @internal */
  get nextRpc() {
    return this.rpcReady.promise;
  }

  private respond(handler: (request: PlayerRequest) => RpcResponse) {
    return IoResultPromise.create(this.controller, () => {
      const rpc = this.awaitingRpc;
      if (!rpc) {
        throw new Error("Not your turn");
      }
      const response = handler(rpc.request);
      this.awaitingRpc = null;
      this.rpcReady = Promise.withResolvers();
      rpc.resolve(response);
    });
  }

  listAvailableActions(): Action[] {
    const request = this.awaitingRpc?.request;
    if (request?.$case !== "action") {
      throw new Error("Not awaiting action");
    }
    return request.value.action;
  }

  private action(choose: (actions: Action[]) => number) {
    return this.respond(() => {
      const actions = this.listAvailableActions();
      const chosenActionIndex = choose(actions);
      return createRpcResponse("action", {
        chosenActionIndex,
        usedDice: actions[chosenActionIndex].autoSelectedDice,
      });
    });
  }

  skill(id: SkillHandle, ...targets: Ref[]): IoResultPromise {
    return this.action((actions) => {
      const chosenActionIndex = actions.findIndex(({ action, validity }) => {
        if (validity !== ActionValidity.VALID) return false;
        if (action?.$case !== "useSkill") return false;
        if (action.value.skillDefinitionId !== id) return false;
        if (action.value.targetIds.length !== targets.length) return false;
        return action.value.targetIds.every((t, i) => t === targets[i].id);
      });
      if (chosenActionIndex === -1) {
        throw new Error(`You cannot use skill ${id} (with given targets)`);
      }
      return chosenActionIndex;
    });
  }

  card(targetOrId: CardHandle | Ref, ...targets: Ref[]): IoResultPromise {
    return this.action((actions) => {
      let cardId: number;
      if (targetOrId instanceof Ref) {
        cardId = targetOrId.id;
      } else {
        const card = this.findHand(targetOrId);
        if (!card) {
          throw new Error(`Cannot find card ${targetOrId} in your hands`);
        }
        cardId = card.id;
      }
      const chosenActionIndex = actions.findIndex(({ action, validity }) => {
        if (validity !== ActionValidity.VALID) return false;
        if (action?.$case !== "playCard") return false;
        if (action.value.cardId !== cardId) return false;
        if (action.value.targetIds.length !== targets.length) return false;
        return action.value.targetIds.every((t, i) => t === targets[i].id);
      });
      if (chosenActionIndex === -1) {
        throw new Error(`You cannot play card ${cardId} (with given targets)`);
      }
      return chosenActionIndex;
    });
  }

  tune(targetOrId: CardHandle | Ref): IoResultPromise {
    return this.action((actions) => {
      let cardId: number;
      if (targetOrId instanceof Ref) {
        cardId = targetOrId.id;
      } else {
        const card = this.findHand(targetOrId);
        if (!card) {
          throw new Error(`Cannot find card ${targetOrId} in your hands`);
        }
        cardId = card.id;
      }
      const chosenActionIndex = actions.findIndex(({ action, validity }) => {
        if (validity !== ActionValidity.VALID) return false;
        if (action?.$case !== "elementalTuning") return false;
        return action.value.removedCardId === cardId;
      });
      if (chosenActionIndex === -1) {
        throw new Error(`You cannot tune card ${cardId}`);
      }
      return chosenActionIndex;
    });
  }

  switch(targetOrId: CharacterHandle | Ref): IoResultPromise {
    return this.action((actions) => {
      let characterId: number;
      if (targetOrId instanceof Ref) {
        characterId = targetOrId.id;
      } else {
        const character = this.findCharacter(targetOrId);
        if (!character) {
          throw new Error(`Cannot find character ${targetOrId}`);
        }
        characterId = character.id;
      }
      const chosenActionIndex = actions.findIndex(({ action, validity }) => {
        if (validity !== ActionValidity.VALID) return false;
        if (action?.$case !== "switchActive") return false;
        return action.value.characterId === characterId;
      });
      if (chosenActionIndex === -1) {
        throw new Error(`You cannot switch to character ${characterId}`);
      }
      return chosenActionIndex;
    });
  }

  end(): IoResultPromise {
    return this.action((actions) => {
      const chosenActionIndex = actions.findIndex(
        ({ action }) => action?.$case === "declareEnd",
      );
      if (chosenActionIndex === -1) {
        throw new Error("You cannot declare end (wtf?)");
      }
      return chosenActionIndex;
    });
  }

  findCharacter(definitionId: number) {
    const player = this.controller.state.players[this.who];
    return player.characters.find((c) => c.definition.id === definitionId);
  }
  findHand(definitionId: number) {
    const player = this.controller.state.players[this.who];
    return player.hands.find((c) => c.definition.id === definitionId);
  }

  selectOption(selectedIndex: number): IoResultPromise {
    return this.respond((request) => {
      if (request.$case !== "selectOption") {
        throw new Error("Not awaiting selectOption");
      }
      if (
        !Number.isInteger(selectedIndex) ||
        selectedIndex < 0 ||
        selectedIndex >= request.value.options.length
      ) {
        throw new Error(`Cannot select option ${selectedIndex}`);
      }
      return createRpcResponse("selectOption", { selectedIndex });
    });
  }

  selectCard(id: number): IoResultPromise {
    return this.respond((request) => {
      if (request.$case !== "selectCard") {
        throw new Error("Not awaiting selectCard");
      }
      const candidates = request.value.candidateDefinitionIds;
      if (!candidates.includes(id)) {
        throw new Error(`Cannot select card ${id}`);
      }
      return createRpcResponse("selectCard", { selectedDefinitionId: id });
    });
  }

  chooseActive(targetOrId: CharacterHandle | Ref): IoResultPromise {
    return this.respond((request) => {
      if (request.$case !== "chooseActive") {
        throw new Error("Not awaiting chooseActive");
      }
      let activeCharacterId: number;
      if (targetOrId instanceof Ref) {
        activeCharacterId = targetOrId.id;
      } else {
        const character = this.findCharacter(targetOrId);
        if (!character) {
          throw new Error(`Cannot find character ${targetOrId}`);
        }
        activeCharacterId = character.id;
      }
      const candidates = request.value.candidateIds;
      if (!candidates.includes(activeCharacterId)) {
        throw new Error(`Cannot choose character ${activeCharacterId}`);
      }
      return createRpcResponse("chooseActive", { activeCharacterId });
    });
  }

  switchHands(removed: (CardHandle | Ref)[]): IoResultPromise {
    return this.respond((request) => {
      if (request.$case !== "switchHands") {
        throw new Error("Not awaiting switchHands");
      }
      const removedHandIds: number[] = [];
      // 先移除指定 id 的（Ref），再移除通过定义指定的
      for (const card of removed) {
        if (card instanceof Ref) {
          removedHandIds.push(card.id);
        }
      }
      for (const card of removed) {
        if (!(card instanceof Ref)) {
          const found = this.findHand(card);
          if (!found) {
            throw new Error(`Cannot find card ${card} in your hands`);
          }
          removedHandIds.push(found.id);
        }
      }
      return createRpcResponse("switchHands", { removedHandIds });
    });
  }
  // async reroll() {}
}

export class TestController {
  public readonly me: IoController;
  public readonly opp: IoController;
  public readonly game: Game;
  private readonly gameEnd;

  constructor(initState: GameState) {
    this.game = new Game(initState);
    this.me = new IoController(this, 0);
    this.opp = new IoController(this, 1);
    this.game.onIoError = console?.error!;
    this.gameEnd = this.game.start();
  }

  get state() {
    return this.game.state;
  }

  query(query: IQuery | QueryFn): AnyState[] {
    return this.game.query(0, query);
  }

  expect(what: IQuery | QueryFn | Ref): StatesMatcher {
    if (what instanceof Ref) {
      const id = what.id;
      what = $.includesDefeated.id(id);
    }
    return new StatesMatcher(this.query(what));
  }

  /** 等到任一玩家有待响应的请求，或对局结束。 */
  async stepToNextAction() {
    await Promise.race([this.me.nextRpc, this.opp.nextRpc, this.gameEnd]);
    return this;
  }
}
