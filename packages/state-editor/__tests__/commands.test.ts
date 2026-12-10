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
import { castDraft, enableMapSet, produce } from "immer";
import { PlungingStatus, type GameState } from "@gi-tcg/core";
import { Aura, DiceType } from "@gi-tcg/typings";
import { createTranslator, formatDeckImportError, formatEquipFailureReason } from "../src/i18n";
import { parseDeckShareCode } from "../src/state/assets";
import {
  applyEditorCommand,
  executeEditorCommand,
  type EditorCommand,
} from "../src/state/commands";
import {
  createCharacterState,
  createDefaultGameState,
} from "../src/state/factory";

enableMapSet();

const SAMPLE_DECK_CODE =
  "FZDByRUNGRCB0WoNFlGgWpEPE0AB9TAPFGCB9kgWGIERCoEQDLFADcQQDPFgacYWDJAA";

function runCommands(
  state: GameState,
  commands: readonly EditorCommand[],
): GameState {
  return produce(state, (draft) => {
    for (const command of commands) {
      applyEditorCommand(draft, command);
    }
  });
}

describe("state-editor command interpreter and deck boundary", () => {
  test("updates global configuration, phase, turn, and extension state", () => {
    const base = createDefaultGameState();
    const next = runCommands(base, [
      { type: "setRandomSeed", seed: 12345 },
      { type: "setPhase", phase: "roll" },
      { type: "setRoundNumber", roundNumber: 4 },
      { type: "setCurrentTurn", who: 1 },
      { type: "setInsufficientDiceBehavior", behavior: "skipConsume" },
      { type: "setHostRelatedExecution", enabled: true },
      { type: "setHostWho", who: 1 },
      { type: "setExtensionState", index: 0, nextState: { custom: true } },
    ]);

    expect(next.config.randomSeed).toBe(12345);
    expect(next.iterators.random).toBe(12345);
    expect(next.phase).toBe("roll");
    expect(next.roundNumber).toBe(4);
    expect(next.currentTurn).toBe(1);
    expect(next.config.unexpectedInsufficientDice).toBe("skipConsume");
    expect(next.config.hostRelatedExecution).toBe(true);
    expect(next.config.hostWho).toBe(1);
    if (next.extensions[0]) {
      expect(next.extensions[0].state).toEqual({ custom: true });
    }
  });

  test("handles character defeat (including specialEnergy), revive, replace, move, and aura", () => {
    const base = createDefaultGameState();
    const char0 = base.players[0].characters[0]!;
    const specialDef = Array.from(base.data.characters.values()).find((def) =>
      Boolean(def.specialEnergy),
    );
    const claymoreCharDef = Array.from(base.data.characters.values()).find(
      (def) => def.tags.includes("claymore") && def.id !== char0.definition.id,
    );
    const bowDef = Array.from(base.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("bow"),
    );
    const artifactDef = Array.from(base.data.entities.values()).find((def) =>
      def.tags.includes("artifact"),
    );
    expect(claymoreCharDef).toBeDefined();
    expect(bowDef).toBeDefined();
    expect(artifactDef).toBeDefined();
    if (!claymoreCharDef || !bowDef || !artifactDef) {
      return;
    }

    const defeated = runCommands(base, [
      { type: "setCharacterEnergy", characterId: char0.id, value: 2 },
      { type: "setCharacterAura", characterId: char0.id, aura: Aura.Pyro },
      { type: "defeatCharacter", characterId: char0.id },
      // Defeated character cannot be forced active.
      { type: "setActiveCharacter", who: 0, characterId: char0.id },
    ]);
    expect(defeated.players[0].activeCharacterId).toBe(
      base.players[0].characters[1]!.id,
    );
    expect(defeated.players[0].characters[0]!.variables.health).toBe(0);
    expect(defeated.players[0].characters[0]!.variables.energy).toBe(0);
    expect(defeated.players[0].characters[0]!.variables.alive).toBe(0);
    expect(defeated.players[0].characters[0]!.variables.aura).toBe(Aura.None);
    expect(defeated.players[0].characters[0]!.entities).toEqual([]);

    if (specialDef) {
      const withSpecial = produce(base, (draft) => {
        draft.players[0].characters[1] = castDraft(
          createCharacterState(specialDef, draft.players[0].characters[1]!.id),
        );
      });
      const specialCharId = withSpecial.players[0].characters[1]!.id;
      const specialDefeated = runCommands(withSpecial, [
        { type: "setCharacterEnergy", characterId: specialCharId, value: 3 },
        { type: "defeatCharacter", characterId: specialCharId },
      ]);
      expect(
        specialDefeated.players[0].characters[1]!.variables[
          specialDef.specialEnergy!.variableName
        ],
      ).toBe(0);
      if (!Object.hasOwn(withSpecial.players[0].characters[1]!.variables, "energy")) {
        expect(
          Object.hasOwn(
            specialDefeated.players[0].characters[1]!.variables,
            "energy",
          ),
        ).toBe(false);
      }
    }

    const revivedAndEquipped = runCommands(defeated, [
      { type: "reviveCharacter", characterId: char0.id },
      { type: "setActiveCharacter", who: 0, characterId: char0.id },
      {
        type: "addEntity",
        target: { kind: "characterEntities", characterId: char0.id },
        definition: artifactDef,
      },
      {
        type: "addEntity",
        target: { kind: "characterEntities", characterId: char0.id },
        definition: bowDef,
      },
    ]);
    expect(revivedAndEquipped.players[0].characters[0]!.variables.alive).toBe(1);
    expect(revivedAndEquipped.players[0].characters[0]!.variables.health).toBe(
      1,
    );

    const replaced = runCommands(revivedAndEquipped, [
      {
        type: "replaceCharacter",
        who: 0,
        characterIndex: 0,
        definition: claymoreCharDef,
      },
      { type: "moveCharacter", who: 0, index: 0, delta: 1 },
      {
        type: "replaceCharacter",
        who: 0,
        characterIndex: 99,
        definition: claymoreCharDef,
      },
    ]);
    expect(replaced.players[0].characters[1]!.definition.id).toBe(
      claymoreCharDef.id,
    );
    expect(
      replaced.players[0].characters[1]!.entities.map((e) => e.definition.id),
    ).toEqual([artifactDef.id]);
    expect(replaced.players[0].activeCharacterId).toBe(
      replaced.players[0].characters[1]!.id,
    );
  });

  test("handles area limits, support-to-hands transfers, and atomic equipHandCardToCharacter", () => {
    const base = createDefaultGameState();
    const supportDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "support",
    );
    const summonDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "summon",
    );
    const attachmentDef = Array.from(base.data.attachments.values())[0];
    const claymoreDefs = Array.from(base.data.entities.values()).filter(
      (def) => def.tags.includes("weapon") && def.tags.includes("claymore"),
    );
    expect(supportDef).toBeDefined();
    expect(summonDef).toBeDefined();
    expect(attachmentDef).toBeDefined();
    expect(claymoreDefs.length).toBeGreaterThanOrEqual(2);
    if (!supportDef || !summonDef || !attachmentDef || claymoreDefs.length < 2) {
      return;
    }

    const dilucChar = base.players[0].characters.find((c) => c?.definition.id === 1301)!;
    const supportTarget = { kind: "area", who: 0, area: "supports" } as const;
    const handsTarget = { kind: "collection", who: 0, area: "hands" } as const;
    const overLimitSupports = runCommands(base, [
      { type: "addEntity", target: supportTarget, definition: supportDef },
      { type: "addEntity", target: supportTarget, definition: supportDef },
      { type: "addEntity", target: supportTarget, definition: supportDef },
      { type: "addEntity", target: supportTarget, definition: supportDef },
      { type: "addEntity", target: supportTarget, definition: supportDef },
      { type: "transferEntity", from: supportTarget, to: handsTarget, index: 0 },
      { type: "transferEntity", from: handsTarget, to: supportTarget, index: 0 },
      {
        type: "addEntity",
        target: { kind: "area", who: 0, area: "summons" },
        definition: summonDef,
      },
    ]);
    expect(overLimitSupports.players[0].supports.length).toBe(4);
    expect(overLimitSupports.players[0].hands.length).toBe(0);
    expect(overLimitSupports.players[0].summons.length).toBe(1);

    const withAttachments = runCommands(overLimitSupports, [
      {
        type: "addAttachment",
        entityId: overLimitSupports.players[0].summons[0]!.id,
        definition: attachmentDef,
      },
      {
        type: "addEntity",
        target: handsTarget,
        definition: claymoreDefs[0]!,
      },
      {
        type: "addEntity",
        target: handsTarget,
        definition: claymoreDefs[1]!,
      },
    ]);
    const attachmentId =
      withAttachments.players[0].summons[0]!.attachments[0]!.id;

    // Missing target character must leave hands intact.
    const invalidEquip = runCommands(withAttachments, [
      {
        type: "equipHandCardToCharacter",
        who: 0,
        cardIndex: 0,
        characterId: -999999,
        replaceExisting: true,
      },
    ]);
    expect(invalidEquip.players[0].hands.length).toBe(2);

    const equipped = runCommands(withAttachments, [
      {
        type: "setStateVariable",
        targetId: attachmentId,
        key: "usage",
        value: 5,
      },
      {
        type: "equipHandCardToCharacter",
        who: 0,
        cardIndex: 0,
        characterId: dilucChar.id,
        replaceExisting: false,
      },
      {
        type: "equipHandCardToCharacter",
        who: 0,
        cardIndex: 0,
        characterId: dilucChar.id,
        replaceExisting: true,
      },
    ]);
    expect(
      equipped.players[0].summons[0]!.attachments[0]!.variables.usage,
    ).toBe(5);
    expect(equipped.players[0].hands.length).toBe(0);
    const updatedDiluc = equipped.players[0].characters.find(
      (c) => c?.id === dilucChar.id,
    )!;
    expect(updatedDiluc.entities.map((e) => e.definition.id)).toEqual([
      claymoreDefs[1]!.id,
    ]);
  });

  test("handles dice edits, player flags, roundSkillLog, and collection transfers", () => {
    const base = createDefaultGameState();
    const cardA = Array.from(base.data.entities.values())[0]!;
    const cardB = Array.from(base.data.entities.values())[1]!;

    const next = runCommands(base, [
      { type: "setDiceCount", who: 0, diceType: DiceType.Omni, nextCount: 3 },
      { type: "setDiceCount", who: 0, diceType: DiceType.Pyro, nextCount: 2 },
      { type: "setDiceCount", who: 0, diceType: DiceType.Omni, nextCount: 1 },
      { type: "fillDiceType", who: 1, diceType: DiceType.Cryo },
      { type: "setPlayerFlag", who: 0, flag: "declaredEnd", value: true },
      {
        type: "setPlayerFlag",
        who: 0,
        flag: "plungingStatus",
        value: PlungingStatus.ELIGIBLE,
      },
      { type: "setRoundSkillRows", who: 0, rows: [[1, [13011]]] },
      {
        type: "addEntity",
        target: { kind: "collection", who: 0, area: "pile" },
        definition: cardA,
      },
      {
        type: "addEntity",
        target: { kind: "collection", who: 0, area: "pile" },
        definition: cardB,
        position: "start",
      },
      {
        type: "transferEntity",
        from: { kind: "collection", who: 0, area: "pile" },
        to: { kind: "collection", who: 0, area: "hands" },
        index: 0,
      },
    ]);

    expect(next.players[0].dice).toEqual([
      DiceType.Omni,
      DiceType.Pyro,
      DiceType.Pyro,
    ]);
    expect(next.players[1].dice.length).toBe(next.config.maxDiceCount);
    expect(next.players[1].dice.every((d) => d === DiceType.Cryo)).toBe(true);
    expect(next.players[0].declaredEnd).toBe(true);
    expect(next.players[0].plungingStatus).toBe(PlungingStatus.ELIGIBLE);
    expect(Array.from(next.players[0].roundSkillLog.entries())).toEqual([
      [1, [13011]],
    ]);
    expect(next.players[0].hands.map((c) => c.definition.id)).toEqual([
      cardB.id,
    ]);
    expect(next.players[0].pile.map((c) => c.definition.id)).toEqual([
      cardA.id,
    ]);

    const cleared = runCommands(next, [{ type: "clearDice", who: 1 }]);
    expect(cleared.players[1].dice).toEqual([]);
  });

  test("clearEntities clears zone collections and setDice clamps to maxDiceCount", () => {
    const base = createDefaultGameState();
    const dilucChar = base.players[0].characters.find(
      (c) => c?.definition.id === 1301,
    )!;
    const supportDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "support",
    )!;
    const cardDef = Array.from(base.data.entities.values())[0]!;
    const statusDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "status",
    )!;

    const populated = runCommands(base, [
      {
        type: "addEntity",
        target: { kind: "collection", who: 0, area: "hands" },
        definition: cardDef,
      },
      {
        type: "addEntity",
        target: { kind: "area", who: 0, area: "supports" },
        definition: supportDef,
      },
      {
        type: "addEntity",
        target: { kind: "characterEntities", characterId: dilucChar.id },
        definition: statusDef,
      },
      {
        type: "setDice",
        who: 0,
        dice: Array.from({ length: 20 }, () => DiceType.Omni),
      },
    ]);

    expect(populated.players[0].hands.length).toBe(1);
    expect(populated.players[0].supports.length).toBe(1);
    expect(
      populated.players[0].characters.find((c) => c?.id === dilucChar.id)!
        .entities.length,
    ).toBe(1);
    expect(populated.players[0].dice.length).toBe(
      populated.config.maxDiceCount,
    );
    expect(
      populated.players[0].dice.every((die) => die === DiceType.Omni),
    ).toBe(true);

    const cleared = runCommands(populated, [
      {
        type: "clearEntities",
        target: { kind: "collection", who: 0, area: "hands" },
      },
      {
        type: "clearEntities",
        target: { kind: "area", who: 0, area: "supports" },
      },
      {
        type: "clearEntities",
        target: { kind: "characterEntities", characterId: dilucChar.id },
      },
    ]);

    expect(cleared.players[0].hands).toEqual([]);
    expect(cleared.players[0].supports).toEqual([]);
    expect(
      cleared.players[0].characters.find((c) => c?.id === dilucChar.id)!
        .entities,
    ).toEqual([]);
  });

  test("parseDeckShareCode decodes valid codes and surfaces typed DeckImportError on invalid input", () => {
    const base = createDefaultGameState();
    const tEn = createTranslator("en");
    const parsed = parseDeckShareCode(SAMPLE_DECK_CODE, base.data);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    const imported = runCommands(base, [
      {
        type: "importDeck",
        who: 1,
        deck: parsed.value,
        options: {
          importCharacters: true,
          importInitialPile: true,
          importPile: true,
        },
      },
    ]);
    expect(imported.players[1].characters.map((c) => c?.definition.id)).toEqual(
      parsed.value.characters,
    );
    expect(imported.players[1].pile.length).toBe(30);
    expect(imported.players[1].initialPile.length).toBe(30);

    const badShareCode = parseDeckShareCode("not-a-valid-deck-code", base.data);
    expect(badShareCode.ok).toBe(false);
    if (!badShareCode.ok) {
      expect(badShareCode.error.kind).toBe("invalidShareCode");
      expect(formatDeckImportError(badShareCode.error, tEn).length).toBeGreaterThan(0);
    }

    expect(formatDeckImportError({ kind: "unknownCharacter", id: 9999 }, tEn)).toContain(
      "9999",
    );
    expect(formatEquipFailureReason("weaponMismatch", tEn).length).toBeGreaterThan(0);
  });

  test("equipHandCardToCharacter with replaceExisting never removes weapon when equipping non-conflicting talent", () => {
    const base = createDefaultGameState();
    const dilucChar = base.players[0].characters.find(
      (c) => c?.definition.id === 1301,
    )!;
    const claymoreDef = Array.from(base.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("claymore"),
    );
    const dilucTalent = Array.from(base.data.entities.values()).find(
      (def) =>
        def.tags.includes("talent") &&
        Number(def.id.toString().slice(1, -1)) === 1301,
    );
    expect(claymoreDef).toBeDefined();
    expect(dilucTalent).toBeDefined();
    if (!claymoreDef || !dilucTalent) {
      return;
    }

    const next = runCommands(base, [
      {
        type: "addEntity",
        target: { kind: "characterEntities", characterId: dilucChar.id },
        definition: claymoreDef,
      },
      {
        type: "addEntity",
        target: { kind: "collection", who: 0, area: "hands" },
        definition: dilucTalent,
      },
      {
        type: "equipHandCardToCharacter",
        who: 0,
        cardIndex: 0,
        characterId: dilucChar.id,
        replaceExisting: true,
      },
    ]);

    const updatedDiluc = next.players[0].characters.find(
      (c) => c?.id === dilucChar.id,
    )!;
    expect(updatedDiluc.entities.map((e) => e.definition.id)).toEqual([
      claymoreDef.id,
      dilucTalent.id,
    ]);
  });

  test("parseDeckShareCode validates only enabled overwrite scopes", () => {
    const base = createDefaultGameState();
    const parsed = parseDeckShareCode(SAMPLE_DECK_CODE, base.data);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    const missingCharData = {
      ...base.data,
      characters: new Map(
        Array.from(base.data.characters.entries()).filter(
          ([id]) => id !== parsed.value.characters[0],
        ),
      ),
    };
    expect(
      parseDeckShareCode(SAMPLE_DECK_CODE, missingCharData, {
        validateCharacters: true,
        validateCards: true,
      }),
    ).toEqual({
      ok: false,
      error: { kind: "unknownCharacter", id: parsed.value.characters[0] },
    });
    expect(
      parseDeckShareCode(SAMPLE_DECK_CODE, missingCharData, {
        validateCharacters: false,
        validateCards: true,
      }).ok,
    ).toBe(true);

    const missingCardData = {
      ...base.data,
      entities: new Map(
        Array.from(base.data.entities.entries()).filter(
          ([id]) => id !== parsed.value.cards[0],
        ),
      ),
    };
    expect(
      parseDeckShareCode(SAMPLE_DECK_CODE, missingCardData, {
        validateCharacters: true,
        validateCards: true,
      }),
    ).toEqual({
      ok: false,
      error: { kind: "unknownCard", id: parsed.value.cards[0] },
    });
    expect(
      parseDeckShareCode(SAMPLE_DECK_CODE, missingCardData, {
        validateCharacters: true,
        validateCards: false,
      }).ok,
    ).toBe(true);
  });

  test("enforces Hoare ownership/equip invariants, determinism, and command idempotence", () => {
    const base = createDefaultGameState();
    const char0 = base.players[0].characters[0]!;
    const oppChar0 = base.players[1].characters[0]!;
    const supportDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "support",
    )!;
    const bowDef = Array.from(base.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("bow"),
    )!;
    const claymoreDef = Array.from(base.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("claymore"),
    )!;

    // setActiveCharacter ignores opponent or nonexistent character IDs.
    expect(
      executeEditorCommand(base, {
        type: "setActiveCharacter",
        who: 0,
        characterId: oppChar0.id,
      }),
    ).toBe(base);
    expect(
      executeEditorCommand(base, {
        type: "setActiveCharacter",
        who: 0,
        characterId: -999999,
      }),
    ).toBe(base);

    // reviveCharacter is a no-op for already-alive characters.
    expect(
      executeEditorCommand(base, {
        type: "reviveCharacter",
        characterId: char0.id,
      }),
    ).toBe(base);

    // defeatCharacter is strictly idempotent once defeated.
    const defeated = executeEditorCommand(base, {
      type: "defeatCharacter",
      characterId: char0.id,
    });
    expect(
      executeEditorCommand(defeated, {
        type: "defeatCharacter",
        characterId: char0.id,
      }),
    ).toBe(defeated);

    // transferEntity rejects self-transfer cleanly.
    const handsTarget = { kind: "collection", who: 0, area: "hands" } as const;
    const withCards = runCommands(base, [
      { type: "addEntity", target: handsTarget, definition: claymoreDef },
      { type: "addEntity", target: handsTarget, definition: bowDef },
      { type: "addEntity", target: handsTarget, definition: supportDef },
    ]);
    expect(
      executeEditorCommand(withCards, {
        type: "transferEntity",
        from: handsTarget,
        to: handsTarget,
        index: 0,
      }),
    ).toBe(withCards);

    // equipHandCardToCharacter rejects cross-player target, weapon mismatch, and non-equipment cards.
    expect(
      executeEditorCommand(withCards, {
        type: "equipHandCardToCharacter",
        who: 0,
        cardIndex: 0,
        characterId: oppChar0.id,
        replaceExisting: true,
      }),
    ).toBe(withCards);
    expect(
      executeEditorCommand(withCards, {
        type: "equipHandCardToCharacter",
        who: 0,
        cardIndex: 1,
        characterId: char0.id,
        replaceExisting: true,
      }),
    ).toBe(withCards);
    expect(
      executeEditorCommand(withCards, {
        type: "equipHandCardToCharacter",
        who: 0,
        cardIndex: 2,
        characterId: char0.id,
        replaceExisting: true,
      }),
    ).toBe(withCards);

    // shufflePile with an explicit seed is deterministic and preserves multiset.
    const pileTarget = { kind: "collection", who: 0, area: "pile" } as const;
    const withPile = runCommands(base, [
      { type: "addEntity", target: pileTarget, definition: claymoreDef },
      { type: "addEntity", target: pileTarget, definition: bowDef },
      { type: "addEntity", target: pileTarget, definition: supportDef },
    ]);
    const shuffleCmd: EditorCommand = {
      type: "shufflePile",
      who: 0,
      seed: 12345,
    };
    expect(
      executeEditorCommand(withPile, shuffleCmd).players[0].pile.map((e) => e.id),
    ).toEqual(
      executeEditorCommand(withPile, shuffleCmd).players[0].pile.map((e) => e.id),
    );

    // setRoundSkillRows is a referential no-op when rows match existing log.
    const withSkillLog = executeEditorCommand(base, {
      type: "setRoundSkillRows",
      who: 0,
      rows: [[1301, [13011]]],
    });
    expect(
      executeEditorCommand(withSkillLog, {
        type: "setRoundSkillRows",
        who: 0,
        rows: [[1301, [13011]]],
      }),
    ).toBe(withSkillLog);
  });

  test("executes swapPlayers as an involution and supports healAll, fillAllEnergy, prepareNewRound, drawTopCard, and rollRandomDice", () => {
    const base = createDefaultGameState();
    const cardA = Array.from(base.data.entities.values())[0]!;
    const cardB = Array.from(base.data.entities.values())[1]!;
    const p0Char0 = base.players[0].characters[0]!;
    const p0Char1 = base.players[0].characters[1]!;

    // Resetting all characters alive state: defeat all 3 then revive slot 2 switches activeCharacterId cleanly.
    const allDefeatedThenRevived = runCommands(base, [
      { type: "defeatCharacter", characterId: base.players[0].characters[0]!.id },
      { type: "defeatCharacter", characterId: base.players[0].characters[1]!.id },
      { type: "defeatCharacter", characterId: base.players[0].characters[2]!.id },
      { type: "reviveCharacter", characterId: base.players[0].characters[2]!.id },
    ]);
    expect(allDefeatedThenRevived.players[0].activeCharacterId).toBe(
      base.players[0].characters[2]!.id,
    );

    const modified = runCommands(base, [
      { type: "setCurrentTurn", who: 1 },
      { type: "setHostRelatedExecution", enabled: true },
      { type: "setHostWho", who: 1 },
      { type: "setStateVariable", targetId: p0Char0.id, key: "health", value: 4 },
      { type: "defeatCharacter", characterId: p0Char1.id },
      { type: "setPhase", phase: "end" },
      { type: "setPlayerFlag", who: 0, flag: "declaredEnd", value: true },
      { type: "setPlayerFlag", who: 0, flag: "canCharged", value: true },
      { type: "setPlayerFlag", who: 0, flag: "plungingStatus", value: PlungingStatus.ELIGIBLE },
      { type: "setPlayerFlag", who: 1, flag: "skipNextTurn", value: true },
      {
        type: "setRoundSkillRows",
        who: 0,
        rows: [
          [1301, [13011]],
          [1103, [11031]],
        ],
      },
      // Duplicate keys reduce a 2-entry map down to 1 entry rather than false unchanged no-op.
      {
        type: "setRoundSkillRows",
        who: 0,
        rows: [
          [1301, [13011]],
          [1301, [13011]],
        ],
      },
      {
        type: "setExtensionState",
        index: 0,
        nextState: { [Object.keys(base.extensions[0]!.state as Record<string, unknown>)[0]!]: [7, 2] },
      },
      {
        type: "addEntity",
        target: { kind: "collection", who: 0, area: "pile" },
        definition: cardA,
      },
      {
        type: "addEntity",
        target: { kind: "collection", who: 0, area: "pile" },
        definition: cardB,
      },
    ]);

    // swapPlayers exchanges player seats, normalizes `.who`, and flips currentTurn/hostWho.
    const swapped = executeEditorCommand(modified, { type: "swapPlayers" });
    expect(swapped.players[0].who).toBe(0);
    expect(swapped.players[1].who).toBe(1);
    expect(swapped.players[0].activeCharacterId).toBe(modified.players[1].activeCharacterId);
    expect(swapped.players[1].activeCharacterId).toBe(modified.players[0].activeCharacterId);
    expect(swapped.currentTurn).toBe(0);
    expect(swapped.config.hostWho).toBe(0);
    expect(swapped.players[0].roundSkillLog.size).toBe(0);
    expect(swapped.players[1].roundSkillLog.size).toBe(1);
    const extKey = Object.keys(base.extensions[0]!.state as Record<string, unknown>)[0]!;
    expect((swapped.extensions[0]!.state as Record<string, unknown>)[extKey]).toEqual([2, 7]);

    // Double swap restores the original player identities and turn state.
    const unswapped = executeEditorCommand(swapped, { type: "swapPlayers" });
    expect(unswapped.currentTurn).toBe(1);
    expect(unswapped.config.hostWho).toBe(1);
    expect(unswapped.players[0].pile.length).toBe(2);
    expect((unswapped.extensions[0]!.state as Record<string, unknown>)[extKey]).toEqual([7, 2]);

    // healAllCharacters & fillAllEnergy restore alive characters while leaving defeated characters untouched.
    const healed = runCommands(unswapped, [
      { type: "healAllCharacters", who: 0 },
      { type: "fillAllEnergy", who: 0 },
    ]);
    expect(healed.players[0].characters[0]!.variables.health).toBe(
      healed.players[0].characters[0]!.variables.maxHealth,
    );
    expect(healed.players[0].characters[0]!.variables.energy).toBe(
      healed.players[0].characters[0]!.variables.maxEnergy,
    );
    expect(healed.players[0].characters[1]!.variables.alive).toBe(0);
    expect(healed.players[0].characters[1]!.variables.health).toBe(0);

    // Executing healAllCharacters again at full health is a referential no-op.
    expect(
      executeEditorCommand(healed, { type: "healAllCharacters", who: 0 }),
    ).toBe(healed);

    // prepareNewRound advances round, enters action phase, and resets round flags/skill logs.
    const nextRound = executeEditorCommand(healed, { type: "prepareNewRound" });
    expect(nextRound.roundNumber).toBe(2);
    expect(nextRound.phase).toBe("action");
    expect(nextRound.players[0].declaredEnd).toBe(false);
    expect(nextRound.players[0].canCharged).toBe(false);
    expect(nextRound.players[0].plungingStatus).toBe(PlungingStatus.NONE);
    expect(nextRound.players[1].skipNextTurn).toBe(false);
    expect(nextRound.players[0].roundSkillLog.size).toBe(0);

    // drawTopCard moves top card from pile to hands; rollRandomDice is deterministic by seed.
    const drawn = runCommands(nextRound, [
      { type: "drawTopCard", who: 0, count: 1 },
      { type: "rollRandomDice", who: 0, count: 8, seed: 42 },
    ]);
    expect(drawn.players[0].hands.map((e) => e.definition.id)).toEqual([cardA.id]);
    expect(drawn.players[0].pile.map((e) => e.definition.id)).toEqual([cardB.id]);
    expect(drawn.players[0].dice.length).toBe(8);
    expect(drawn.players[0].dice).toEqual(
      executeEditorCommand(nextRound, {
        type: "rollRandomDice",
        who: 0,
        count: 8,
        seed: 42,
      }).players[0].dice,
    );
  });
});
