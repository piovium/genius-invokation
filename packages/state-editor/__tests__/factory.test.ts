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
import type { MutableDraft } from "../src/state";
import {
  CURRENT_VERSION,
  Game,
  StateSymbol,
  mergeGameConfigWithDefault,
  type GameState,
} from "@gi-tcg/core";
import getData from "@gi-tcg/data";
import { createTranslator } from "../src/i18n";
import { buildEditorCatalog } from "../src/state/catalog";
import {
  cloneEntityState,
  cloneGameState,
  createCharacterState,
  createDefaultGameState,
  createEntityState,
  normalizeEditableInitialState,
} from "../src/state/factory";
import {
  findEntityById,
  getAttachment,
  getCharacter,
  getCharacterEnergy,
  getEntity,
  getExtraCharacterVariables,
  walkEntityTree,
  walkGameStates,
} from "../src/state/lookup";
import {
  addAttachment,
  addEntity,
  allocateNextId,
  clearBattlefield,
  cloneEntity,
  moveEntity,
  prepareNewRound,
  replaceCharacter,
  syncPileFromInitialPile,
  transformCharacterDefinition,
} from "../src/state/mutations";
import {
  createSchemaDefault,
  parseEditableSchema,
  type EditableSchema,
} from "../src/state/schema";
import { validateGameState } from "../src/state/validator";

function mutate(
  state: GameState,
  fn: (draft: MutableDraft<GameState>) => void,
): GameState {
  const next = cloneGameState(state) as MutableDraft<GameState>;
  fn(next);
  return next;
}

describe("state-editor factory, lookup, and mutations", () => {
  test("creates valid default game state via Game.createInitialState", () => {
    const state = createDefaultGameState();
    const catalog = buildEditorCatalog(state, "zh-CN");
    const t = createTranslator("zh-CN");

    expect(state.config).toEqual(mergeGameConfigWithDefault({ randomSeed: 0 }));
    expect(state.phase).toBe("action");
    expect(state.prevPhase).toBe("roll");
    expect(state.roundNumber).toBe(1);
    expect(validateGameState(state, catalog, t)).toEqual([]);
  });

  test("normalizeEditableInitialState converts raw initHands state cleanly without mutating input", () => {
    const rawInitial = Game.createInitialState({
      decks: [
        { characters: [1301, 1103, 1501], cards: [] },
        { characters: [1301, 1103, 1501], cards: [] },
      ],
      data: getData(CURRENT_VERSION),
    });
    expect(rawInitial.phase).toBe("initHands");
    expect(rawInitial.roundNumber).toBe(0);
    expect(rawInitial.players[0].activeCharacterId).toBe(0);

    const normalized = normalizeEditableInitialState(rawInitial);
    expect(normalized.phase).toBe("action");
    expect(normalized.prevPhase).toBe("roll");
    expect(normalized.roundNumber).toBe(1);
    expect(normalized.players[0].activeCharacterId).toBe(
      normalized.players[0].characters[0].id,
    );
    expect(normalized.players[1].activeCharacterId).toBe(
      normalized.players[1].characters[0].id,
    );
    expect(rawInitial.phase).toBe("initHands");
    expect(rawInitial.players[0].activeCharacterId).toBe(0);
  });

  test("allocateNextId keeps iterators.id strictly below min existing ID including removedEntities", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0];
    const seeded: GameState = {
      ...base,
      iterators: { ...base.iterators, id: -500000 },
      players: [
        {
          ...base.players[0],
          removedEntities: [createEntityState(cardDef, -999999)],
        },
        base.players[1],
      ],
    };

    const allocated: number[] = [];
    const next = mutate(seeded, (draft) => {
      allocated.push(allocateNextId(draft), allocateNextId(draft));
    });

    expect(allocated).toEqual([-1000000, -1000001]);
    expect(next.iterators.id).toBe(-1000002);
  });

  test("cloneGameState and cloneEntityState clone mutable containers while preserving symbols and definitions", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0];
    const attachmentDef = Array.from(base.data.attachments.values())[0];
    const withData = mutate(base, (draft) => {
      const entity = addEntity(
        draft,
        { kind: "collection", who: 0, area: "hands" },
        cardDef,
      );
      if (entity) {
        addAttachment(draft, entity.id, attachmentDef);
        (entity.variables as Record<string, number>).custom = 7;
      }
      draft.players[0].roundSkillLog.set(1301, [13011]);
    });

    const cloned = cloneGameState(withData);
    expect(cloned).not.toBe(withData);
    expect(cloned[StateSymbol]).toBe("game");
    expect(cloned.data).toBe(withData.data);
    expect(cloned.players[0].characters[0].definition).toBe(
      withData.players[0].characters[0].definition,
    );
    expect(cloned.players[0].roundSkillLog).not.toBe(
      withData.players[0].roundSkillLog,
    );
    expect(cloned.players[0].roundSkillLog.get(1301)).toEqual([13011]);

    const origEntity = withData.players[0].hands[0];
    const idCounter = { next: -700000 };
    const clonedEntity = cloneEntityState(origEntity, () => {
      idCounter.next -= 1;
      return idCounter.next;
    });
    expect(clonedEntity[StateSymbol]).toBe("entity");
    expect(clonedEntity.id).not.toBe(origEntity.id);
    expect(clonedEntity.variables.custom).toBe(7);
    expect(clonedEntity.attachments[0][StateSymbol]).toBe("attachment");
    expect(clonedEntity.attachments[0].id).not.toBe(origEntity.attachments[0].id);
  });

  test("lookup helpers resolve active, nested, zone, and removed states", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0];
    const attachmentDef = Array.from(base.data.attachments.values())[0];
    const removedEntityId = -999999;

    const seeded: GameState = {
      ...base,
      players: [
        {
          ...base.players[0],
          removedEntities: [createEntityState(cardDef, removedEntityId)],
        },
        base.players[1],
      ],
    };

    const state = mutate(seeded, (draft) => {
      const charEntity = addEntity(
        draft,
        {
          kind: "characterEntities",
          characterId: draft.players[0].characters[0].id,
        },
        cardDef,
      )!;
      addAttachment(draft, charEntity.id, attachmentDef);

      const summon = addEntity(
        draft,
        { kind: "area", who: 1, area: "summons" },
        cardDef,
      )!;
      addAttachment(draft, summon.id, attachmentDef);
    });

    const activeChar = state.players[0].characters[0];
    const charEntity = activeChar.entities[0];
    const charAttachment = charEntity.attachments[0];
    const summon = state.players[1].summons[0];
    const summonAttachment = summon.attachments[0];

    expect(findEntityById(state, activeChar.id)?.[StateSymbol]).toBe("character");
    expect(getCharacter(state, activeChar.id)?.id).toBe(activeChar.id);
    expect(getEntity(state, activeChar.id)).toBeNull();

    expect(findEntityById(state, charEntity.id)?.[StateSymbol]).toBe("entity");
    expect(getEntity(state, charEntity.id)?.id).toBe(charEntity.id);
    expect(getAttachment(state, charEntity.id)).toBeNull();

    expect(getAttachment(state, charAttachment.id)?.id).toBe(charAttachment.id);
    expect(getEntity(state, summon.id)?.id).toBe(summon.id);
    expect(getAttachment(state, summonAttachment.id)?.id).toBe(
      summonAttachment.id,
    );
    expect(getEntity(state, removedEntityId)).toBeNull();
    expect(
      getEntity(state, removedEntityId, { includeRemoved: true })?.id,
    ).toBe(removedEntityId);

    expect(walkEntityTree(summon).map((item) => item.id)).toEqual([
      summon.id,
      summonAttachment.id,
    ]);
    expect(
      walkGameStates(state, { includeRemoved: true }).map((item) => item.id),
    ).toContain(removedEntityId);
  });

  test("mutations handle transformCharacterDefinition, cloneEntity, moveEntity, prepareNewRound, syncPile, and clearBattlefield", () => {
    const base = createDefaultGameState();
    const furinaPneuma = base.data.characters.get(1211)!;
    const furinaOusia = base.data.characters.get(1212)!;
    const cardDef = Array.from(base.data.entities.values())[0];
    const attachmentDef = Array.from(base.data.attachments.values())[0];

    const transformed = mutate(base, (draft) => {
      replaceCharacter(draft, 0, 0, furinaPneuma);
      draft.players[0].characters[0].variables.health = 6;
      draft.players[0].characters[0].variables.energy = 1;
      draft.players[0].roundSkillLog.set(1211, [12111]);
      transformCharacterDefinition(draft, 0, 0, furinaOusia);
    });

    expect(transformed.players[0].characters[0].definition.id).toBe(1212);
    expect(transformed.players[0].characters[0].variables.health).toBe(6);
    expect(transformed.players[0].characters[0].variables.energy).toBe(1);
    expect(transformed.players[0].roundSkillLog.has(1211)).toBe(false);
    expect(transformed.players[0].roundSkillLog.get(1212)).toEqual([12111]);

    const withInitialPile: GameState = {
      ...transformed,
      players: [
        { ...transformed.players[0], initialPile: [cardDef, cardDef] },
        transformed.players[1],
      ],
    };

    const withCards = mutate(withInitialPile, (draft) => {
      const entity = addEntity(
        draft,
        { kind: "collection", who: 0, area: "hands" },
        cardDef,
      )!;
      addAttachment(draft, entity.id, attachmentDef);
      cloneEntity(draft, { kind: "collection", who: 0, area: "hands" }, 0);
      moveEntity(
        draft,
        { kind: "collection", who: 0, area: "hands" },
        1,
        { kind: "collection", who: 1, area: "hands" },
      );
      syncPileFromInitialPile(draft, 0);
      addEntity(draft, { kind: "area", who: 0, area: "supports" }, cardDef);
    });
    expect(withCards.players[0].hands.length).toBe(1);
    expect(withCards.players[1].hands.length).toBe(1);
    expect(withCards.players[1].hands[0].id).not.toBe(withCards.players[0].hands[0].id);
    expect(withCards.players[0].pile.length).toBe(2);

    const nextRound = mutate(withCards, (draft) => {
      prepareNewRound(draft);
      clearBattlefield(draft);
    });
    expect(nextRound.phase).toBe("roll");
    expect(nextRound.prevPhase).toBe("end");
    expect(nextRound.roundNumber).toBe(2);
    expect(nextRound.players[0].roundSkillLog.size).toBe(0);
    expect(nextRound.players[0].supports.length).toBe(0);
    expect(nextRound.players[0].pile.length).toBe(2);
  });

  test("getCharacterEnergy and getExtraCharacterVariables support standard and specialEnergy", () => {
    const base = createDefaultGameState();
    const specialDef = Array.from(base.data.characters.values()).find((def) =>
      Boolean(def.specialEnergy),
    )!;
    const specialChar = createCharacterState(specialDef, -500);
    const info = getCharacterEnergy(specialChar);
    expect(info.isSpecial).toBe(true);
    expect(info.variableName).toBe(specialDef.specialEnergy!.variableName);

    const withExtra = {
      ...specialChar,
      variables: { ...specialChar.variables, customCounter: 4 },
    };
    const keys = getExtraCharacterVariables(withExtra).map(([key]) => key);
    expect(keys).toContain("customCounter");
    expect(keys).not.toContain("health");
    expect(keys).not.toContain(specialDef.specialEnergy!.variableName);
  });

  test("parseEditableSchema and createSchemaDefault support string, enum, integer, number, tuple, array, and raw", () => {
    const schema = parseEditableSchema({
      type: "object",
      properties: {
        count: { type: "number", minimum: 2, maximum: 5 },
        whole: { type: "integer" },
        flag: { type: "boolean" },
        label: { type: "string" },
        mode: { type: "string", enum: ["fast", "slow"] },
        pair: {
          type: "array",
          prefixItems: [{ type: "number" }, { type: "boolean" }],
        },
        list: {
          type: "array",
          items: { type: "number" },
        },
        opaque: { oneOf: [{ type: "string" }, { type: "number" }] },
      },
    });
    expect(createSchemaDefault(schema)).toEqual({
      count: 2,
      whole: 0,
      flag: false,
      label: "",
      mode: "fast",
      pair: [0, false],
      list: [],
      opaque: null,
    });
  });

  test("all bundled runtime extension definitions expose valid editable JSON Schemas", () => {
    const hasRawNode = (schema: EditableSchema): boolean => {
      switch (schema.kind) {
        case "raw":
          return true;
        case "object":
          return Array.from(schema.properties.values()).some(hasRawNode);
        case "tuple":
          return schema.items.some(hasRawNode);
        case "array":
          return hasRawNode(schema.item);
        case "string":
        case "enum":
        case "integer":
        case "number":
        case "boolean":
          return false;
      }
    };

    const state = createDefaultGameState();
    const catalog = buildEditorCatalog(state, "zh-CN");
    const t = createTranslator("zh-CN");
    expect(state.extensions.length).toBeGreaterThan(0);

    state.extensions.forEach((extension) => {
      const parsed = parseEditableSchema(extension.definition.schema);
      expect(parsed.kind).toBe("object");
      expect(hasRawNode(parsed)).toBe(false);
    });

    expect(validateGameState(state, catalog, t)).toEqual([]);
  });
});
