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
import { enableMapSet, produce, type Draft } from "immer";
import {
  mergeGameConfigWithDefault,
  type GameState,
} from "@gi-tcg/core";
import { Aura, DiceType } from "@gi-tcg/typings";
import { createTranslator } from "../src/i18n";
import enDict from "../src/i18n/locales/en";
import zhCnDict from "../src/i18n/locales/zh-CN";
import { decodeDeckShareCode, getSafeName } from "../src/state/assets";
import { buildEditorCatalog } from "../src/state/catalog";
import {
  allocateId,
  cloneGameState,
  createCharacterState,
  createDefaultGameState,
  createEntityState,
} from "../src/state/factory";
import {
  findEntityById,
  getAttachment,
  getCharacter,
  getCharacterEnergy,
  getEntity,
} from "../src/state/lookup";
import {
  addAreaEntity,
  addAttachment,
  addCardToCollection,
  clearDice,
  defeatCharacter,
  equipHandCardToCharacter,
  fillDiceType,
  importDeckToPlayer,
  moveAttachment,
  moveCharacter,
  removeAttachment,
  replaceAttachment,
  replaceCharacter,
  returnSupportToHands,
  reviveCharacter,
  setAttachmentVariable,
  setDiceCount,
  setRoundSkillRows,
  transferCard,
} from "../src/state/mutations";
import {
  canEquipToCharacter,
  findExistingCategoryConflict,
  getEquipmentInvalidity,
  moveInArray,
  sortDiceList,
  sortImportedCards,
} from "../src/state/rules";
import { validateGameState } from "../src/state/validator";

enableMapSet();

function mutate(
  state: GameState,
  fn: (draft: Draft<GameState>) => void,
): GameState {
  return produce(state, fn);
}

describe("state-editor factory and lookup", () => {
  test("creates valid default game state aligned with core config", () => {
    const state = createDefaultGameState();
    const catalog = buildEditorCatalog(state, "zh-CN");

    expect(state.config).toEqual(mergeGameConfigWithDefault({ randomSeed: 0 }));
    expect(validateGameState(state, catalog, "zh-CN")).toEqual([]);
    expect(validateGameState(state, catalog, "en")).toEqual([]);
  });

  test("allocateId decrements monotonically without collision", () => {
    const state = createDefaultGameState();
    const allocated: number[] = [];
    const next = mutate(state, (draft) => {
      allocated.push(allocateId(draft), allocateId(draft), allocateId(draft));
    });
    expect(new Set(allocated).size).toBe(3);
    expect(allocated[1]).toBe(allocated[0] - 1);
    expect(next.iterators.id).toBe(state.iterators.id - 3);
  });

  test("findEntityById and typed getters return null when missing", () => {
    const state = createDefaultGameState();
    const ch = state.players[0].characters[0];

    expect(findEntityById(state, ch.id)).toBe(ch);
    expect(getCharacter(state, ch.id)).toBe(ch);
    expect(getEntity(state, ch.id)).toBeNull();
    expect(getAttachment(state, ch.id)).toBeNull();
    expect(findEntityById(state, 99999999)).toBeNull();
  });

  test("getCharacterEnergy handles standard and specialEnergy characters", () => {
    const state = createDefaultGameState();
    const standard = state.players[0].characters[0];
    const standardEnergy = getCharacterEnergy(standard, "zh-CN");
    expect(standardEnergy.isSpecial).toBe(false);
    expect(standardEnergy.current).toBe(standard.variables.energy);
    expect(standardEnergy.max).toBe(standard.variables.maxEnergy);

    const specialDef = Array.from(state.data.characters.values()).find(
      (def) => def.specialEnergy !== null,
    );
    expect(specialDef).toBeDefined();
    if (specialDef && specialDef.specialEnergy) {
      const specialChar = createCharacterState(specialDef, -9999);
      const infoEn = getCharacterEnergy(specialChar, "en");
      expect(infoEn.isSpecial).toBe(true);
      expect(infoEn.variableName).toBe(specialDef.specialEnergy.variableName);
      expect(infoEn.max).toBe(specialDef.specialEnergy.slotSize);
    }
  });

  test("cloneGameState creates an independent snapshot across players and extensions", () => {
    const state = createDefaultGameState();
    const seeded = mutate(state, (draft) => {
      const char = draft.players[0].characters[0];
      char.variables.health = 7;
      draft.players[0].dice.push(DiceType.Pyro);
      draft.players[0].roundSkillLog.set(char.definition.id, [13011]);
      const cardDef = Array.from(draft.data.entities.values())[0];
      draft.players[0].hands.push(
        createEntityState(cardDef, allocateId(draft)),
      );
    });
    const cloned = cloneGameState(seeded);

    const mutatedAgain = mutate(seeded, (draft) => {
      draft.roundNumber = 5;
      draft.players[0].characters[0].variables.health = 2;
      draft.players[0].dice.push(DiceType.Omni);
      draft.players[0].roundSkillLog.get(
        draft.players[0].characters[0].definition.id,
      )?.push(13012);
      draft.players[0].hands[0].variables.usages = 99;
      draft.extensions[0].state = { mutated: true };
    });

    expect(mutatedAgain.roundNumber).toBe(5);
    expect(cloned.roundNumber).toBe(1);
    expect(cloned.players[0].characters[0].variables.health).toBe(7);
    expect(cloned.players[0].dice).toEqual([DiceType.Pyro]);
    expect(
      cloned.players[0].roundSkillLog.get(
        cloned.players[0].characters[0].definition.id,
      ),
    ).toEqual([13011]);
    expect(cloned.players[0].hands[0].variables.usages).not.toBe(99);
    expect(cloned.extensions[0].state).toEqual(seeded.extensions[0].state);
    expect(cloned.data).toBe(seeded.data);
  });
});

describe("state-editor rules", () => {
  test("sortDiceList places Anemo after Omni per official diceIndex", () => {
    const sorted = sortDiceList([
      DiceType.Anemo,
      DiceType.Omni,
      DiceType.Pyro,
      DiceType.Cryo,
    ]);
    expect(sorted).toEqual([
      DiceType.Cryo,
      DiceType.Pyro,
      DiceType.Omni,
      DiceType.Anemo,
    ]);
  });

  test("equipment invalidity checks weapon mismatch and talent character id", () => {
    const state = createDefaultGameState();
    const diluc = state.data.characters.get(1301)!; // claymore
    const bowWeapon = Array.from(state.data.entities.values()).find(
      (def) => def.type === "equipment" && def.tags.includes("bow"),
    )!;
    const claymoreWeapon = Array.from(state.data.entities.values()).find(
      (def) => def.type === "equipment" && def.tags.includes("claymore"),
    )!;
    const otherTalent = Array.from(state.data.entities.values()).find(
      (def) =>
        def.type === "equipment" &&
        def.tags.includes("talent") &&
        Number(def.id.toString().slice(1, -1)) !== diluc.id,
    )!;

    expect(getEquipmentInvalidity(bowWeapon, diluc)).toBe("weapon");
    expect(getEquipmentInvalidity(claymoreWeapon, diluc)).toBeNull();
    expect(getEquipmentInvalidity(otherTalent, diluc)).toBe("talent");

    const charState = createCharacterState(diluc, -10);
    const equipState = createEntityState(bowWeapon, -11);
    expect(canEquipToCharacter(equipState, charState, "en")).toEqual({
      canEquip: false,
      reason: "Weapon type does not match",
    });
  });

  test("findExistingCategoryConflict detects duplicate weapon/artifact/technique", () => {
    const state = createDefaultGameState();
    const weaponDef = Array.from(state.data.entities.values()).find(
      (def) => def.type === "equipment" && def.tags.includes("weapon"),
    )!;
    const existing = createEntityState(weaponDef, -20);

    expect(findExistingCategoryConflict([existing], weaponDef)).toEqual({
      index: 0,
      category: "weapon",
    });
  });

  test("sortImportedCards puts arcane legend cards before normal cards", () => {
    const state = createDefaultGameState();
    const legendCard = Array.from(state.data.entities.values()).find((def) =>
      def.tags.includes("legend"),
    )!;
    const normalCard = Array.from(state.data.entities.values()).find(
      (def) => def.type === "eventCard" && !def.tags.includes("legend"),
    )!;

    const sorted = sortImportedCards([normalCard, legendCard]);
    expect(sorted[0].id).toBe(legendCard.id);
    expect(sorted[1].id).toBe(normalCard.id);
  });

  test("moveInArray swaps safely within bounds", () => {
    expect(moveInArray([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveInArray([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  });
});

describe("state-editor mutations", () => {
  test("character defeat, revive, move, and replace preserve invariants", () => {
    let state = createDefaultGameState();
    const firstId = state.players[0].characters[0].id;
    const claymoreDef = Array.from(state.data.entities.values()).find(
      (def) => def.type === "equipment" && def.tags.includes("claymore"),
    )!;
    const bowDef = Array.from(state.data.entities.values()).find(
      (def) => def.type === "equipment" && def.tags.includes("bow"),
    )!;

    state = mutate(state, (draft) => {
      draft.players[0].characters[0].entities.push(
        createEntityState(claymoreDef, allocateId(draft)),
      );
      defeatCharacter(draft, firstId);
    });
    expect(state.players[0].characters[0].variables.alive).toBe(0);
    expect(state.players[0].characters[0].variables.health).toBe(0);
    expect(state.players[0].characters[0].variables.aura).toBe(Aura.None);
    expect(state.players[0].characters[0].entities).toHaveLength(0);

    state = mutate(state, (draft) => reviveCharacter(draft, firstId));
    expect(state.players[0].characters[0].variables.alive).toBe(1);
    expect(state.players[0].characters[0].variables.health).toBe(1);

    // Replace active character with bow user; incompatible claymore should be filtered
    const amberDef = state.data.characters.get(1304)!;
    state = mutate(state, (draft) => {
      draft.players[0].characters[0].entities.push(
        createEntityState(claymoreDef, allocateId(draft)),
        createEntityState(bowDef, allocateId(draft)),
      );
      replaceCharacter(draft, 0, 0, amberDef);
      moveCharacter(draft, 0, 0, 1);
    });
    expect(state.players[0].characters[1].definition.id).toBe(1304);
    expect(state.players[0].activeCharacterId).toBe(
      state.players[0].characters[1].id,
    );
    expect(
      state.players[0].characters[1].entities.map((e) => e.definition.id),
    ).toEqual([bowDef.id]);
  });

  test("card collections, supports, equip, attachments, dice, and deck import", () => {
    let state = createDefaultGameState();
    const supportDef = Array.from(state.data.entities.values()).find(
      (def) => def.type === "support",
    )!;
    const claymoreDef = Array.from(state.data.entities.values()).find(
      (def) => def.type === "equipment" && def.tags.includes("claymore"),
    )!;
    const attachmentDef = Array.from(state.data.attachments.values())[0];

    state = mutate(state, (draft) => {
      addCardToCollection(draft, 0, "pile", supportDef, "start");
      addCardToCollection(draft, 0, "pile", claymoreDef, "end");
      transferCard(draft, 0, "pile", "hands", 0);
      transferCard(draft, 0, "pile", "hands", 0);
    });
    expect(state.players[0].hands).toHaveLength(2);

    const cardId = state.players[0].hands[0].id;
    state = mutate(state, (draft) => {
      addAttachment(draft, cardId, attachmentDef);
      addAttachment(draft, cardId, attachmentDef);
      moveAttachment(draft, cardId, 0, 1);
      replaceAttachment(draft, cardId, 0, attachmentDef);
    });
    const attId = state.players[0].hands[0].attachments[0].id;
    state = mutate(state, (draft) => {
      setAttachmentVariable(draft, attId, "testVar", 3);
      removeAttachment(draft, cardId, 1);
    });
    expect(state.players[0].hands[0].attachments).toHaveLength(1);
    expect(state.players[0].hands[0].attachments[0].variables.testVar).toBe(3);

    // Equip claymore to Diluc (index 0) and replace once
    const dilucId = state.players[0].characters[0].id;
    state = mutate(state, (draft) => {
      equipHandCardToCharacter(draft, 0, 1, dilucId, true);
      addAreaEntity(draft, 0, "supports", supportDef);
      returnSupportToHands(draft, 0, 0);
    });
    expect(state.players[0].characters[0].entities).toHaveLength(1);
    expect(state.players[0].supports).toHaveLength(0);
    expect(state.players[0].hands).toHaveLength(2);

    // Dice bounds
    state = mutate(state, (draft) => {
      setDiceCount(draft, 0, DiceType.Pyro, 5);
      fillDiceType(draft, 0, DiceType.Omni);
    });
    expect(state.players[0].dice).toHaveLength(state.config.maxDiceCount);
    state = mutate(state, (draft) => clearDice(draft, 0));
    expect(state.players[0].dice).toHaveLength(0);

    // Round skill log & deck import
    const deck = decodeDeckShareCode(
      "FZDByRUNGRCB0WoNFlGgWpEPE0AB9TAPFGCB9kgWGIERCoEQDLFADcQQDPFgacYWDJAA",
    );
    state = mutate(state, (draft) => {
      setRoundSkillRows(draft, 0, [[1301, [13011]]]);
      importDeckToPlayer(draft, 1, deck, {
        importCharacters: true,
        importInitialPile: true,
        importPile: true,
      });
    });
    expect(state.players[0].roundSkillLog.get(1301)).toEqual([13011]);
    expect(state.players[1].characters).toHaveLength(3);
    expect(state.players[1].pile).toHaveLength(deck.cards.length);
  });
});

describe("state-editor validation and i18n", () => {
  test("validateGameState reports targeted sections and localized messages", () => {
    const base = createDefaultGameState();
    const invalid = mutate(base, (draft) => {
      draft.roundNumber = 99;
      draft.winner = 0;
      draft.players[0].dice = [999 as DiceType];
      draft.players[1].activeCharacterId = -999999;
    });

    const catalogZh = buildEditorCatalog(invalid, "zh-CN");
    const issuesZh = validateGameState(invalid, catalogZh, "zh-CN");
    expect(issuesZh.length).toBeGreaterThanOrEqual(4);
    expect(issuesZh.some((i) => i.section?.kind === "global")).toBe(true);
    expect(
      issuesZh.some((i) => i.section?.kind === "dice" && i.section.who === 0),
    ).toBe(true);
    expect(
      issuesZh.some(
        (i) => i.section?.kind === "character" && i.section.who === 1,
      ),
    ).toBe(true);

    const catalogEn = buildEditorCatalog(invalid, "en");
    const issuesEn = validateGameState(invalid, catalogEn, "en");
    expect(issuesEn.map((i) => i.message)).toContain(
      "Round number is out of range",
    );
    expect(issuesEn.map((i) => i.message)).toContain("Winner must be null");
  });

  test("zh-CN and en dictionaries share exact keys and resolve asset names", () => {
    expect(Object.keys(enDict).sort()).toEqual(Object.keys(zhCnDict).sort());

    const tEn = createTranslator("en");
    const tZh = createTranslator("zh-CN");
    expect(tEn("roundBadge", { round: 3 })).toBe("Round 3");
    expect(tZh("roundBadge", { round: 3 })).toBe("第 3 回合");

    expect(getSafeName(1301, "en")).toBe("Diluc");
    expect(getSafeName(1301, "zh-CN")).toBe("迪卢克");
  });
});
