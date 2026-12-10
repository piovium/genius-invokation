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

import { describe, expect, test } from "vitest";
import type { Draft } from "immer";
import { createStore, reconcile, snapshot } from "solid-js";
import { PlungingStatus, StateSymbol, type GameState } from "@gi-tcg/core";
import { Aura } from "@gi-tcg/typings";
import {
  addAttachment,
  addEntity,
  allocateNextId,
  cloneEntity,
  cloneGameState,
  createDefaultGameState,
  createEntityState,
  moveEntity,
  prepareNewRound,
  replaceCharacter,
  swapPlayers,
  transformCharacterDefinition,
} from "../src/state";

function mutate(state: GameState, fn: (draft: Draft<GameState>) => void): GameState {
  const next = cloneGameState(state) as Draft<GameState>;
  fn(next);
  return next;
}

describe("state-editor mutations and Solid 2.0 store round-trip", () => {
  test("cloneEntity deep-clones variables and attachments with distinct fresh IDs", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0]!;
    const attDef = Array.from(base.data.attachments.values())[0]!;
    const hands0 = { kind: "collection", who: 0, area: "hands" } as const;

    const next = mutate(base, (draft) => {
      const entity = addEntity(draft, hands0, cardDef);
      if (!entity) {
        return;
      }
      (entity.variables as Record<string, number>).custom = 3;
      const att = addAttachment(draft, entity.id, attDef);
      if (att) {
        (att.variables as Record<string, number>).charge = 2;
      }
      const cloned = cloneEntity(draft, hands0, 0);
      if (cloned) {
        (cloned.variables as Record<string, number>).custom = 9;
        (cloned.attachments[0].variables as Record<string, number>).charge = 5;
      }
    });

    const [orig, copy] = next.players[0].hands;
    expect(copy.id).not.toBe(orig.id);
    expect([orig.variables.custom, copy.variables.custom]).toEqual([3, 9]);
    expect(copy.attachments[0].id).not.toBe(orig.attachments[0].id);
    expect([orig.attachments[0].variables.charge, copy.attachments[0].variables.charge]).toEqual([2, 5]);
  });

  test("moveEntity transfers across players and unequips character equipment to hands", () => {
    const base = createDefaultGameState();
    const claymoreDef = Array.from(base.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("claymore"),
    )!;
    const summonDef = Array.from(base.data.entities.values()).find((def) => def.type === "summon")!;

    const next = mutate(base, (draft) => {
      const characterId = draft.players[0].characters[0].id;
      addEntity(draft, { kind: "characterEntities", characterId }, claymoreDef);
      addEntity(draft, { kind: "area", who: 0, area: "summons" }, summonDef);
      expect(moveEntity(draft, { kind: "characterEntities", characterId }, 0, { kind: "collection", who: 0, area: "hands" })).toBe(true);
      expect(moveEntity(draft, { kind: "area", who: 0, area: "summons" }, 0, { kind: "area", who: 1, area: "summons" })).toBe(true);
      expect(moveEntity(draft, { kind: "collection", who: 0, area: "hands" }, 0, { kind: "collection", who: 1, area: "hands" })).toBe(true);
    });

    expect(next.players[0].characters[0].entities).toHaveLength(0);
    expect(next.players[0].summons).toHaveLength(0);
    expect(next.players[1].summons[0].definition.id).toBe(summonDef.id);
    expect(next.players[0].hands).toHaveLength(0);
    expect(next.players[1].hands[0].definition.id).toBe(claymoreDef.id);
  });

  test("transformCharacterDefinition preserves runtime state and migrates roundSkillLog", () => {
    const base = createDefaultGameState();
    const furinaPneuma = base.data.characters.get(1211)!;
    const furinaOusia = base.data.characters.get(1212)!;
    const statusDef = Array.from(base.data.entities.values()).find((def) => def.type === "status")!;

    const next = mutate(base, (draft) => {
      replaceCharacter(draft, 0, 0, furinaPneuma);
      const char = draft.players[0].characters[0];
      char.variables.health = 7;
      char.variables.energy = 2;
      char.variables.aura = Aura.Hydro;
      addEntity(draft, { kind: "characterEntities", characterId: char.id }, statusDef);
      draft.players[0].roundSkillLog.set(1211, [12111]);
      transformCharacterDefinition(draft, 0, 0, furinaOusia);
    });

    const transformed = next.players[0].characters[0];
    expect(transformed.id).toBe(next.players[0].activeCharacterId);
    expect(transformed.definition.id).toBe(1212);
    expect([transformed.variables.health, transformed.variables.energy, transformed.variables.aura]).toEqual([7, 2, Aura.Hydro]);
    expect(transformed.entities).toHaveLength(1);
    expect(next.players[0].roundSkillLog.has(1211)).toBe(false);
    expect(next.players[0].roundSkillLog.get(1212)).toEqual([12111]);
  });

  test("prepareNewRound, swapPlayers, and allocateNextId handle round, player swap, and removedEntities IDs", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0]!;
    const p0Char0Id = base.players[0].characters[0].id;
    const p1Char0Id = base.players[1].characters[0].id;

    const roundAdvanced = mutate(base, (draft) => {
      draft.players[0].declaredEnd = true;
      draft.players[0].hasDefeated = true;
      draft.players[0].canCharged = true;
      draft.players[0].plungingStatus = PlungingStatus.ELIGIBLE;
      draft.players[0].skipNextTurn = true;
      draft.players[0].defeatedSwitching = true;
      draft.players[0].roundSkillLog.set(1301, [13011]);
      prepareNewRound(draft);
    });
    expect([roundAdvanced.prevPhase, roundAdvanced.phase, roundAdvanced.roundNumber]).toEqual(["end", "roll", 2]);
    expect(roundAdvanced.players[0].declaredEnd).toBe(false);
    expect(roundAdvanced.players[0].plungingStatus).toBe(PlungingStatus.NONE);
    expect(roundAdvanced.players[0].roundSkillLog.size).toBe(0);

    const swapped = mutate(base, (draft) => {
      addEntity(draft, { kind: "collection", who: 0, area: "hands" }, cardDef);
      swapPlayers(draft);
    });
    expect([swapped.players[0].who, swapped.players[1].who]).toEqual([0, 1]);
    expect([swapped.players[0].characters[0].id, swapped.players[1].characters[0].id]).toEqual([p1Char0Id, p0Char0Id]);
    expect(swapped.players[1].hands).toHaveLength(1);
    expect([swapped.currentTurn, swapped.config.hostWho, swapped.winner]).toEqual([1, 1, null]);

    const seeded: GameState = {
      ...base,
      players: [base.players[0], { ...base.players[1], removedEntities: [createEntityState(cardDef, -999999)] }],
    };
    const allocated = mutate(seeded, (draft) => {
      expect(allocateNextId(draft)).toBe(-1000000);
      expect(allocateNextId(draft)).toBe(-1000001);
    });
    expect(allocated.iterators.id).toBe(-1000002);
  });

  test("Solid 2.0 createStore + reconcile preserves roundSkillLog Map and StateSymbol", () => {
    const base = createDefaultGameState();
    const updated = mutate(base, (draft) => {
      draft.roundNumber = 3;
      draft.players[0].roundSkillLog.set(1301, [13011, 13012]);
      draft.players[1].roundSkillLog.set(1103, [11031]);
    });

    const [store, setStore] = createStore<GameState>(cloneGameState(base));
    setStore(reconcile(updated));
    expect([store[StateSymbol], store.roundNumber]).toEqual(["game", 3]);
    expect(store.players[0].roundSkillLog instanceof Map).toBe(true);
    expect(store.players[0].roundSkillLog.get(1301)).toEqual([13011, 13012]);
    expect(store.players[1].roundSkillLog instanceof Map).toBe(true);
    expect(store.players[1].roundSkillLog.get(1103)).toEqual([11031]);

    const snap = snapshot(store);
    expect(snap[StateSymbol]).toBe("game");
    expect(snap.players[0].roundSkillLog instanceof Map).toBe(true);
    expect(snap.players[0].roundSkillLog.get(1301)).toEqual([13011, 13012]);
  });
});
