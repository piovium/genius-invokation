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
import { castDraft, enableMapSet, produce, type Draft } from "immer";
import {
  StateSymbol,
  mergeGameConfigWithDefault,
  type AnyState,
  type GameState,
} from "@gi-tcg/core";
import {
  allocateId,
  createAttachmentState,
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
  getExtraCharacterVariables,
  walkEntityTree,
  walkGameStates,
} from "../src/state/lookup";
import { buildEditorCatalog } from "../src/state/catalog";
import {
  executeEditorCommand,
  executeEditorCommands,
} from "../src/state/commands";
import {
  createSchemaDefault,
  parseEditableSchema,
  type EditableSchema,
} from "../src/state/schema";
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
    expect(validateGameState(state, catalog)).toEqual([]);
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

  test("Immer command execution isolates mutations while structurally sharing untouched subtrees", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0];
    const attachmentDef = Array.from(base.data.attachments.values())[0];
    const characterDef = Array.from(base.data.characters.values())[0];
    expect(cardDef).toBeDefined();
    expect(attachmentDef).toBeDefined();
    expect(characterDef).toBeDefined();
    if (!cardDef || !attachmentDef || !characterDef) {
      return;
    }

    const withState = mutate(base, (draft) => {
      const charId = allocateId(draft);
      const removedCharacter = castDraft(
        createCharacterState(characterDef, charId),
      );
      const nestedEntity = castDraft(
        createEntityState(cardDef, allocateId(draft)),
      );
      nestedEntity.attachments.push(
        castDraft(createAttachmentState(attachmentDef, allocateId(draft))),
      );
      removedCharacter.entities.push(nestedEntity);

      draft.players[0].removedEntities.push(
        removedCharacter,
        castDraft(createEntityState(cardDef, allocateId(draft))),
        castDraft(createAttachmentState(attachmentDef, allocateId(draft))),
      );
      draft.players[0].roundSkillLog.set(1, [101, 102]);
      if (draft.extensions[0]) {
        draft.extensions[0].state = { nested: [1, 2] };
      }
    });

    const edited = executeEditorCommand(withState, {
      type: "setStateVariable",
      targetId: withState.players[0].characters[0]!.id,
      key: "health",
      value: 2,
    });
    expect(edited.data).toBe(withState.data);
    expect(edited.players[1]).toBe(withState.players[1]);
    expect(edited.players[0].characters[0]!.variables.health).toBe(2);
    expect(withState.players[0].characters[0]!.variables.health).not.toBe(2);

    const noop = executeEditorCommands(withState, []);
    expect(noop).toBe(withState);
  });

  test("findEntityById and StateSymbol narrowers resolve active, nested, zone, and removed states", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0];
    const attachmentDef = Array.from(base.data.attachments.values())[0];
    expect(cardDef).toBeDefined();
    expect(attachmentDef).toBeDefined();
    if (!cardDef || !attachmentDef) {
      return;
    }

    let charEntityId = 0;
    let charAttachmentId = 0;
    let summonId = 0;
    let summonAttachmentId = 0;
    let removedEntityId = 0;

    const state = mutate(base, (draft) => {
      charEntityId = allocateId(draft);
      charAttachmentId = allocateId(draft);
      summonId = allocateId(draft);
      summonAttachmentId = allocateId(draft);
      removedEntityId = allocateId(draft);

      const charEntity = castDraft(
        createEntityState(cardDef, charEntityId),
      );
      charEntity.attachments.push(
        castDraft(createAttachmentState(attachmentDef, charAttachmentId)),
      );
      draft.players[0].characters[0]!.entities.push(charEntity);

      const summon = castDraft(createEntityState(cardDef, summonId));
      summon.attachments.push(
        castDraft(createAttachmentState(attachmentDef, summonAttachmentId)),
      );
      draft.players[1].summons.push(summon);

      draft.players[0].removedEntities.push(
        castDraft(createEntityState(cardDef, removedEntityId)),
      );
    });

    const activeChar = state.players[0].characters[0]!;
    expect(findEntityById(state, activeChar.id)?.[StateSymbol]).toBe("character");
    expect(getCharacter(state, activeChar.id)?.id).toBe(activeChar.id);
    expect(getEntity(state, activeChar.id)).toBeNull();

    expect(findEntityById(state, charEntityId)?.[StateSymbol]).toBe("entity");
    expect(getEntity(state, charEntityId)?.id).toBe(charEntityId);
    expect(getAttachment(state, charEntityId)).toBeNull();

    expect(findEntityById(state, charAttachmentId)?.[StateSymbol]).toBe(
      "attachment",
    );
    expect(getAttachment(state, charAttachmentId)?.id).toBe(charAttachmentId);
    expect(getEntity(state, charAttachmentId)).toBeNull();

    expect(getEntity(state, summonId)?.id).toBe(summonId);
    expect(getAttachment(state, summonAttachmentId)?.id).toBe(
      summonAttachmentId,
    );
    expect(getEntity(state, removedEntityId)).toBeNull();
    expect(
      getEntity(state, removedEntityId, { includeRemoved: true })?.id,
    ).toBe(removedEntityId);
    expect(findEntityById(state, -999999)).toBeNull();

    // Symbol-stripped (JSON-deserialized) objects still resolve via structural guards.
    const stripSymbol = <T extends object>(item: T): T =>
      Object.fromEntries(Object.entries(item)) as T;
    const strippedState = mutate(state, (draft) => {
      draft.players[0].characters[0] = castDraft(
        stripSymbol(state.players[0].characters[0]!),
      );
      draft.players[0].characters[0]!.entities = [
        castDraft(stripSymbol(state.players[0].characters[0]!.entities[0]!)),
      ];
      draft.players[0].characters[0]!.entities[0]!.attachments = [
        castDraft(
          stripSymbol(
            state.players[0].characters[0]!.entities[0]!.attachments[0]!,
          ),
        ),
      ];
    });
    expect(getCharacter(strippedState, activeChar.id)?.id).toBe(activeChar.id);
    expect(getEntity(strippedState, charEntityId)?.id).toBe(charEntityId);
    expect(getAttachment(strippedState, charAttachmentId)?.id).toBe(
      charAttachmentId,
    );

    const activeIds = new Set(walkGameStates(state).map((item) => item.id));
    expect(activeIds.has(charEntityId)).toBe(true);
    expect(activeIds.has(charAttachmentId)).toBe(true);
    expect(activeIds.has(removedEntityId)).toBe(false);

    const allIds = new Set(
      walkGameStates(state, { includeRemoved: true }).map((item) => item.id),
    );
    expect(allIds.has(removedEntityId)).toBe(true);
    expect(
      walkEntityTree(state.players[1].summons[0]!)
        .map((item) => item.id)
        .toArray(),
    ).toEqual([summonId, summonAttachmentId]);
  });

  test("getCharacterEnergy supports standard energy and specialEnergy variables", () => {
    const base = createDefaultGameState();
    const standardChar = base.players[0].characters[0]!;
    expect(getCharacterEnergy(standardChar)).toEqual({
      variableName: "energy",
      current: standardChar.variables.energy ?? 0,
      max: standardChar.variables.maxEnergy ?? 0,
      isSpecial: false,
    });

    const specialDef = Array.from(base.data.characters.values()).find((def) =>
      Boolean(def.specialEnergy),
    );
    expect(specialDef?.specialEnergy).toBeDefined();
    if (!specialDef?.specialEnergy) {
      return;
    }

    const specialChar = createCharacterState(specialDef, -500);
    const info = getCharacterEnergy(specialChar);
    expect(info.isSpecial).toBe(true);
    expect(info.variableName).toBe(specialDef.specialEnergy.variableName);
    expect(info.max).toBe(specialDef.specialEnergy.slotSize);
  });

  test("getExtraCharacterVariables filters core keys and special energy variable", () => {
    const base = createDefaultGameState();
    const specialDef = Array.from(base.data.characters.values()).find((def) =>
      Boolean(def.specialEnergy),
    );
    const baseChar = specialDef
      ? createCharacterState(specialDef, -600)
      : createCharacterState(base.players[0].characters[0]!.definition, -600);
    const char = {
      ...baseChar,
      variables: {
        ...baseChar.variables,
        customCounter: 4,
      },
    };

    const extras = getExtraCharacterVariables(char);
    const keys = extras.map(([key]) => key);
    expect(keys).toContain("customCounter");
    expect(keys).not.toContain("health");
    expect(keys).not.toContain("energy");
    if (specialDef?.specialEnergy) {
      expect(keys).not.toContain(specialDef.specialEnergy.variableName);
    }
  });

  test("parseEditableSchema and createSchemaDefault generate defaults for primitive, tuple, list, and nested objects", () => {
    const schema = parseEditableSchema({
      type: "object",
      properties: {
        count: { type: "number", default: 3 },
        whole: { type: "integer" },
        flag: { type: "boolean", default: true },
        label: { type: "string" },
        pair: {
          type: "array",
          prefixItems: [{ type: "number", default: 1 }, { type: "boolean" }],
        },
        list: {
          type: "array",
          items: { type: "number" },
        },
      },
    });
    const value = createSchemaDefault(schema);

    expect(value).toEqual({
      count: 0,
      whole: 0,
      flag: false,
      label: null,
      pair: [0, false],
      list: [],
    });
  });

  test("walkGameStates handles deserialized removedEntities without StateSymbol and Immer preserves function-bearing phase logs", () => {
    class SamplePhaseEvent {
      readonly onTimeState = () => "callback";
    }
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0]!;
    const attachmentDef = Array.from(base.data.attachments.values())[0]!;
    const damageEvent = new SamplePhaseEvent();
    const reactionEvent = new SamplePhaseEvent();

    const state = mutate(base, (draft) => {
      const untaggedRemoved = {
        id: allocateId(draft),
        definition: cardDef,
        variables: { count: 2 },
        attachments: [
          {
            id: allocateId(draft),
            definition: attachmentDef,
            variables: { usage: 1 },
          },
        ],
      } as unknown as Draft<AnyState>;
      draft.players[0].removedEntities.push(untaggedRemoved);
      draft.players[0].phaseDamageLog.push(damageEvent);
      draft.players[1].phaseReactionLog.push(reactionEvent);
    });

    const next = executeEditorCommand(state, { type: "setRoundNumber", roundNumber: 2 });
    expect(
      walkGameStates(next, { includeRemoved: true })
        .map((item) => item.id)
        .toArray(),
    ).toContain(state.players[0].removedEntities[0]!.id);

    expect(next.players[0].phaseDamageLog[0]).toBe(damageEvent);
    expect(next.players[0].phaseDamageLog[0]).toBeInstanceOf(SamplePhaseEvent);
    expect(next.players[1].phaseReactionLog[0]).toBe(reactionEvent);
  });

  test("all bundled runtime extension definitions expose valid editable JSON Schemas", () => {
    const hasUnsupportedNode = (schema: EditableSchema): boolean => {
      switch (schema.kind) {
        case "unsupported":
          return true;
        case "object":
          return Array.from(schema.properties.values()).some(hasUnsupportedNode);
        case "tuple":
          return schema.items.some(hasUnsupportedNode);
        case "array":
          return hasUnsupportedNode(schema.item);
        case "number":
        case "boolean":
          return false;
      }
    };

    const state = createDefaultGameState();
    const catalog = buildEditorCatalog(state, "zh-CN");
    expect(state.extensions.length).toBeGreaterThan(0);

    for (const extension of state.extensions) {
      const parsed = parseEditableSchema(extension.definition.schema);
      expect(parsed.kind).toBe("object");
      if (parsed.kind === "object") {
        expect(parsed.properties.size).toBeGreaterThan(0);
      }
      expect(hasUnsupportedNode(parsed)).toBe(false);
    }

    expect(validateGameState(state, catalog)).toEqual([]);

    const broken = executeEditorCommand(state, {
      type: "setExtensionState",
      index: 0,
      nextState: "invalid",
    });
    expect(
      validateGameState(broken, catalog).some(
        (issue) =>
          issue.message.kind === "extensionType" &&
          issue.message.extensionId === state.extensions[0]!.definition.id,
      ),
    ).toBe(true);
  });
});
