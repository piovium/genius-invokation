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
import { CURRENT_VERSION, StateSymbol, type GameState } from "@gi-tcg/core";
import getData from "@gi-tcg/data";
import { Aura, DiceType } from "@gi-tcg/typings";
import { buildEditorCatalog } from "../src/state/catalog";
import {
  executeEditorCommand,
  executeEditorCommands,
  getCommandCoalesceKey,
  type EditorCommand,
} from "../src/state/commands";
import { createDefaultGameState } from "../src/state/factory";
import {
  commitHistory,
  createEditorHistory,
  redoHistory,
  undoHistory,
} from "../src/state/history";
import { findEntityById, walkGameStates } from "../src/state/lookup";
import {
  canEquipToCharacter,
  moveInArray,
  shuffleList,
} from "../src/state/rules";
import {
  createSchemaDefault,
  parseEditableSchema,
  validateEditableSchemaValue,
} from "../src/state/schema";
import { validateState } from "../src/state/validator";
import type { ValidationIssue } from "../src/state/types";

/** Deterministic Mulberry32 PRNG for reproducible property-based tests. */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(rng: () => number, min: number, maxInclusive: number): number {
  return Math.floor(rng() * (maxInclusive - min + 1)) + min;
}

function pickRandom<T>(rng: () => number, items: readonly T[]): T {
  return items[randomInt(rng, 0, items.length - 1)]!;
}

const VALID_DICE = [
  DiceType.Omni,
  DiceType.Cryo,
  DiceType.Hydro,
  DiceType.Pyro,
  DiceType.Electro,
  DiceType.Geo,
  DiceType.Dendro,
  DiceType.Anemo,
] as const;

const VALID_AURAS = [
  Aura.None,
  Aura.Cryo,
  Aura.Hydro,
  Aura.Pyro,
  Aura.Electro,
  Aura.Dendro,
  Aura.CryoDendro,
] as const;

function buildRandomValidCommand(
  state: GameState,
  rng: () => number,
): EditorCommand {
  const who = randomInt(rng, 0, 1) as 0 | 1;
  const player = state.players[who];
  const characters = player.characters.filter((c) => Boolean(c));
  const char = pickRandom(rng, characters);
  const entities = state.data.entities.values().take(12).toArray();
  const sampleDef = pickRandom(rng, entities);
  const supportDef =
    state.data.entities.values().find((d) => d.type === "support") ?? sampleDef;
  const summonDef =
    state.data.entities.values().find((d) => d.type === "summon") ?? sampleDef;
  const statusDef =
    state.data.entities.values().find((d) => d.type === "status") ?? sampleDef;
  const equipDef = state.data.entities
    .values()
    .find((d) => d.type === "equipment" && d.tags.includes("artifact"));
  const attachmentDef = state.data.attachments.values().next().value;

  const choice = randomInt(rng, 0, 21);
  switch (choice) {
    case 0:
      return { type: "setPhase", phase: pickRandom(rng, ["roll", "action", "end"]) };
    case 1:
      return {
        type: "setRoundNumber",
        roundNumber: randomInt(rng, 1, state.config.maxRoundsCount - 1),
      };
    case 2:
      return { type: "setCurrentTurn", who };
    case 3:
      return { type: "setRandomSeed", seed: randomInt(rng, 0, 10000) };
    case 4:
      return { type: "setActiveCharacter", who, characterId: char.id };
    case 5:
      return {
        type: "moveCharacter",
        who,
        index: randomInt(rng, 0, characters.length - 1),
        delta: pickRandom(rng, [-1, 1]),
      };
    case 6:
      return {
        type: "setStateVariable",
        targetId: char.id,
        key: "health",
        value: randomInt(rng, 1, 10),
      };
    case 7:
      return {
        type: "setCharacterEnergy",
        characterId: char.id,
        value: randomInt(rng, 0, 3),
      };
    case 8:
      return {
        type: "setCharacterAura",
        characterId: char.id,
        aura: pickRandom(rng, VALID_AURAS),
      };
    case 9:
      return {
        type: "addEntity",
        target: { kind: "characterEntities", characterId: char.id },
        definition: statusDef,
      };
    case 10:
      return {
        type: "addEntity",
        target: { kind: "area", who, area: "supports" },
        definition: supportDef,
      };
    case 11:
      return {
        type: "addEntity",
        target: { kind: "area", who, area: "summons" },
        definition: summonDef,
      };
    case 12:
      return {
        type: "addEntity",
        target: {
          kind: "collection",
          who,
          area: pickRandom(rng, ["hands", "pile"]),
        },
        definition: sampleDef,
      };
    case 13:
      return {
        type: "setDiceCount",
        who,
        diceType: pickRandom(rng, VALID_DICE),
        nextCount: randomInt(rng, 0, 6),
      };
    case 14:
      return {
        type: "setDice",
        who,
        dice: Array.from({ length: randomInt(rng, 0, 20) }, () =>
          pickRandom(rng, VALID_DICE),
        ),
      };
    case 15:
      return {
        type: "clearEntities",
        target: {
          kind: "collection",
          who,
          area: pickRandom(rng, ["hands", "pile"]),
        },
      };
    case 16:
      return { type: "defeatCharacter", characterId: char.id };
    case 17:
      return { type: "reviveCharacter", characterId: char.id };
    case 18: {
      if (player.hands.length > 0) {
        return {
          type: "removeEntity",
          target: { kind: "collection", who, area: "hands" },
          index: randomInt(rng, 0, player.hands.length - 1),
        };
      }
      return {
        type: "addEntity",
        target: { kind: "collection", who, area: "hands" },
        definition: equipDef ?? sampleDef,
      };
    }
    case 19: {
      if (attachmentDef && player.hands.length > 0) {
        return {
          type: "addAttachment",
          entityId: pickRandom(rng, player.hands).id,
          definition: attachmentDef,
        };
      }
      return { type: "clearDice", who };
    }
    case 20: {
      const equipIdx = player.hands.findIndex(
        (card) => canEquipToCharacter(card, char).ok,
      );
      if (equipIdx !== -1) {
        return {
          type: "equipHandCardToCharacter",
          who,
          cardIndex: equipIdx,
          characterId: char.id,
          replaceExisting: rng() < 0.5,
        };
      }
      return { type: "clearDice", who };
    }
    default:
      return { type: "clearDice", who };
  }
}

describe("state-editor property-based algebraic laws", () => {
  test("Zipper & coalescing history satisfy inverse, branch pruning, and capacity laws across 200 seeded operations", () => {
    const rng = createSeededRng(20261208);
    let history = createEditorHistory(0, 15);
    let clock = 1000;

    for (let step = 1; step <= 200; step += 1) {
      const action = rng();
      if (action < 0.65) {
        clock += randomInt(rng, 50, 1200);
        const key = pickRandom(rng, [null, "global:roundNumber", "dice:0:1"]);
        const before = history;
        const committed = commitHistory(before, step, {
          coalesceKey: key,
          now: clock,
        });

        expect(committed.present).toBe(step);
        expect(committed.future).toEqual([]);
        expect(committed.past.length).toBeLessThanOrEqual(committed.limit);

        // Undo right-inverse law when a new snapshot was pushed below limit.
        if (committed.past.length === before.past.length + 1) {
          const undone = undoHistory(committed)!;
          expect(undone.present).toBe(before.present);
          expect(undone.past).toEqual(before.past);
          const redone = redoHistory(undone)!;
          expect(redone.present).toBe(committed.present);
          expect(redone.past).toEqual(committed.past);
        }
        history = committed;
      } else if (action < 0.85) {
        const undone = undoHistory(history);
        if (undone) {
          const redone = redoHistory(undone)!;
          expect(redone.present).toBe(history.present);
          expect(redone.past).toEqual(history.past);
          history = undone;
        }
      } else {
        const redone = redoHistory(history);
        if (redone) {
          const undone = undoHistory(redone)!;
          expect(undone.present).toBe(history.present);
          expect(undone.future).toEqual(history.future);
          history = redone;
        }
      }
    }
  });

  test("model-based command execution preserves validateState, unique IDs, and zone limits across 20x40 traces", () => {
    const baseState = createDefaultGameState();
    const catalog = buildEditorCatalog(baseState, "en");

    for (let seed = 1; seed <= 20; seed += 1) {
      const rng = createSeededRng(seed * 97);
      let state = baseState;

      for (let step = 0; step < 40; step += 1) {
        const command = buildRandomValidCommand(state, rng);
        state = executeEditorCommand(state, command);

        const validation = validateState(state, catalog);
        expect(validation.ok).toBe(true);

        const ids = walkGameStates(state, { includeRemoved: true })
          .map((item) => item.id)
          .toArray();
        expect(new Set(ids).size).toBe(ids.length);

        for (const player of state.players) {
          expect(player.supports.length).toBeLessThanOrEqual(
            state.config.maxSupportsCount,
          );
          expect(player.summons.length).toBeLessThanOrEqual(
            state.config.maxSummonsCount,
          );
          expect(player.hands.length).toBeLessThanOrEqual(
            state.config.maxHandsCount,
          );
          expect(player.pile.length).toBeLessThanOrEqual(
            state.config.maxPileCount,
          );
          expect(player.dice.length).toBeLessThanOrEqual(
            state.config.maxDiceCount,
          );
        }
      }
    }
  });

  test("command monoid homomorphism satisfies identity, associativity, and exhaustive coalesceKey classification", () => {
    const baseState = createDefaultGameState();
    const rng = createSeededRng(777);

    // Identity: empty list produces structurally equal state.
    expect(executeEditorCommands(baseState, [])).toEqual(baseState);

    // Associativity: execute(s, a ++ b) == execute(execute(s, a), b)
    for (let trial = 0; trial < 10; trial += 1) {
      const a: EditorCommand[] = [];
      const b: EditorCommand[] = [];
      let cursor = baseState;
      for (let i = 0; i < 6; i += 1) {
        const cmd = buildRandomValidCommand(cursor, rng);
        expect(typeof getCommandCoalesceKey(cmd) === "string" || getCommandCoalesceKey(cmd) === null).toBe(true);
        if (i < 3) {
          a.push(cmd);
        } else {
          b.push(cmd);
        }
        cursor = executeEditorCommand(cursor, cmd);
      }

      const combined = executeEditorCommands(baseState, [...a, ...b]);
      const composed = executeEditorCommands(
        executeEditorCommands(baseState, a),
        b,
      );
      expect(combined).toEqual(composed);
    }
  });

  test("moveInArray inverse law and shuffleList permutation invariant hold across 100 random arrays", () => {
    const rng = createSeededRng(9991);
    for (let trial = 0; trial < 100; trial += 1) {
      const len = randomInt(rng, 2, 12);
      const arr = Array.from({ length: len }, (_, i) => i * 10 + randomInt(rng, 0, 9));
      const index = randomInt(rng, 0, len - 1);
      const nextIndex = randomInt(rng, 0, len - 1);
      const delta = nextIndex - index;

      const moved = moveInArray(arr, index, delta);
      const reverted = moveInArray(moved, nextIndex, -delta);
      expect(reverted).toEqual(arr);

      const snapshotBefore = [...arr];
      const shuffled = shuffleList(arr, rng);
      expect(arr).toEqual(snapshotBefore);
      expect(shuffled.toSorted((x, y) => x - y)).toEqual(
        arr.toSorted((x, y) => x - y),
      );
    }
  });

  test("walkGameStates completeness aligns with findEntityById and partitions by StateSymbol", () => {
    const rng = createSeededRng(4242);
    let state = createDefaultGameState();
    for (let step = 0; step < 30; step += 1) {
      state = executeEditorCommand(state, buildRandomValidCommand(state, rng));
    }

    for (const item of walkGameStates(state, { includeRemoved: true })) {
      const found = findEntityById(state, item.id);
      expect(found?.id).toBe(item.id);
      expect(["character", "entity", "attachment"]).toContain(
        item[StateSymbol],
      );
    }
  });

  test("transferEntity conservative morphism preserves entity count and runtime IDs across round-trips", () => {
    const base = createDefaultGameState();
    const supportDefs = base.data.entities
      .values()
      .filter((def) => def.type === "support")
      .take(4)
      .toArray();
    expect(supportDefs.length).toBeGreaterThanOrEqual(2);

    const pileTarget = { kind: "collection", who: 0, area: "pile" } as const;
    const handsTarget = { kind: "collection", who: 0, area: "hands" } as const;
    const supportTarget = { kind: "area", who: 0, area: "supports" } as const;

    const seeded = executeEditorCommands(
      base,
      supportDefs.map((definition) => ({
        type: "addEntity",
        target: pileTarget,
        definition,
      })),
    );
    const idBefore = seeded.iterators.id;
    const movedIds = seeded.players[0].pile.map((e) => e.id);

    const inHands = executeEditorCommand(seeded, {
      type: "transferEntity",
      from: pileTarget,
      to: handsTarget,
      index: 0,
    });
    expect(inHands.iterators.id).toBe(idBefore);
    expect(inHands.players[0].pile.length + inHands.players[0].hands.length).toBe(
      supportDefs.length,
    );

    const inSupports = executeEditorCommand(inHands, {
      type: "transferEntity",
      from: handsTarget,
      to: supportTarget,
      index: 0,
    });
    expect(inSupports.iterators.id).toBe(idBefore);
    expect(inSupports.players[0].supports[0]?.id).toBe(movedIds[0]);

    const returned = executeEditorCommands(inSupports, [
      {
        type: "transferEntity",
        from: supportTarget,
        to: handsTarget,
        index: 0,
      },
      {
        type: "transferEntity",
        from: handsTarget,
        to: pileTarget,
        index: 0,
      },
    ]);
    expect(returned.iterators.id).toBe(idBefore);
    expect(returned.players[0].pile.map((e) => e.id).toSorted()).toEqual(
      movedIds.toSorted(),
    );
    expect(returned.players[0].hands.length).toBe(0);
    expect(returned.players[0].supports.length).toBe(0);
  });

  test("validation quick-fix repairs resolve repairable issues cleanly", () => {
    const base = createDefaultGameState();
    const catalog = buildEditorCatalog(base, "en");

    let broken = executeEditorCommands(base, [
      { type: "setRoundNumber", roundNumber: 99 },
      { type: "setCurrentTurn", who: 1 },
      { type: "setCharacterAura", characterId: base.players[0].characters[0]!.id, aura: 999 as Aura },
    ]);

    const initialValidation = validateState(broken, catalog);
    expect(initialValidation.ok).toBe(false);
    if (initialValidation.ok) {
      return;
    }

    const repairs = initialValidation.errors
      .map((issue) => issue.repair)
      .filter((repair) => typeof repair !== "undefined");
    expect(repairs.length).toBeGreaterThanOrEqual(2);

    broken = executeEditorCommands(broken, repairs);
    const repairedValidation = validateState(broken, catalog);
    expect(repairedValidation.ok).toBe(true);
  });

  test("all official extension schemas parse cleanly and generate self-validating default states", () => {
    const data = getData(CURRENT_VERSION);
    for (const extension of data.extensions.values()) {
      const parsed = parseEditableSchema(extension.schema);
      const fallback = createSchemaDefault(parsed);
      const issues: ValidationIssue[] = [];
      validateEditableSchemaValue(parsed, fallback, extension.id, "", issues);
      expect(issues).toEqual([]);
    }
  });
});
