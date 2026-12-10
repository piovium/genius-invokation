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

import { test, expect } from "vitest";
import {
  DetailLogType,
  DetailLogger,
  deserializeGameStateLog,
  serializeGameStateLog,
} from "../src/log";
import {
  StateSymbol,
  type AttachmentDefinition,
  type CharacterDefinition,
  type EntityDefinition,
  type GameData,
  type GameState,
} from "../src/base/state";
import { Game } from "../src/game/game";

test("detail logger", () => {
  const logger = new DetailLogger();
  logger.log(DetailLogType.Other, "top level");
  {
    using _ = logger.subLog(DetailLogType.Skill, "skill");
    logger.log(DetailLogType.Other, "in skill");
  }
  logger.log(DetailLogType.Other, "top level again");

  const logs = logger.getLogs();
  expect(logs).toEqual([
    { type: DetailLogType.Other, env: "normal", value: "top level" },
    {
      type: DetailLogType.Skill,
      env: "normal",
      value: "skill",
      children: [
        {
          type: DetailLogType.Other,
          env: "normal",
          value: "in skill",
        },
      ],
    },
    { type: DetailLogType.Other, env: "normal", value: "top level again" },
  ]);
});

test("deserializeGameStateLog preserves StateSymbol on sparse characters, attachments, and removedEntities", () => {
  const charDef: CharacterDefinition = {
    type: "character",
    id: 1001,
    since: "v3.3.0",
    tags: [],
    skills: [],
    varConfigs: {
      health: { initialValue: 10, lowerBound: 0, upperBound: 99 },
      energy: { initialValue: 0, lowerBound: 0, upperBound: 99 },
      maxHealth: { initialValue: 10, lowerBound: 1, upperBound: 99 },
      maxEnergy: { initialValue: 2, lowerBound: 0, upperBound: 99 },
      aura: { initialValue: 0, lowerBound: 0, upperBound: 99 },
      alive: { initialValue: 1, lowerBound: 0, upperBound: 1 },
    },
    specialEnergy: null,
  };
  const entityDef: EntityDefinition = {
    type: "equipment",
    id: 2001,
    since: "v3.3.0",
    tags: [],
    skills: [],
    cost: [],
    conflictWith: null,
    visibleVarName: null,
    varConfigs: {},
    recreateBehavior: "takeMax",
  };
  const attachmentDef: AttachmentDefinition = {
    type: "attachment",
    id: 3001,
    since: "v3.3.0",
    tags: [],
    skills: [],
    modifications: [],
    visibleVarName: null,
    varConfigs: {},
    recreateBehavior: "takeMax",
  };
  const data: GameData = {
    characters: new Map([[charDef.id, charDef]]),
    entities: new Map([[entityDef.id, entityDef]]),
    attachments: new Map([[attachmentDef.id, attachmentDef]]),
    extensions: new Map(),
  };

  const base = Game.createInitialState({
    decks: [
      { characters: [1001], cards: [] },
      { characters: [1001], cards: [] },
    ],
    data,
    randomSeed: 0,
  });

  const makeAttachment = (id: number) => ({
    [StateSymbol]: "attachment" as const,
    id,
    definition: attachmentDef,
    variables: {},
  });
  const makeEntity = (id: number, attId: number) => ({
    [StateSymbol]: "entity" as const,
    id,
    definition: entityDef,
    variables: {},
    attachments: [makeAttachment(attId)],
  });
  const makeRemovedChar = (id: number, entId: number, attId: number) => ({
    [StateSymbol]: "character" as const,
    id,
    definition: charDef,
    entities: [makeEntity(entId, attId)],
    variables: {
      health: 0,
      energy: 0,
      maxHealth: 10,
      maxEnergy: 2,
      aura: 0,
      alive: 0,
    },
  });

  const stateWithNested: GameState = {
    ...base,
    players: [
      {
        ...base.players[0],
        characters: [
          {
            ...base.players[0].characters[0],
            entities: [makeEntity(-101, -102)],
          },
          null as never,
        ],
        removedEntities: [
          makeRemovedChar(-201, -202, -203),
          makeEntity(-204, -205),
          makeAttachment(-206),
        ],
      },
      base.players[1],
    ],
  };

  const serialized = serializeGameStateLog([
    { state: stateWithNested, canResume: true },
  ]);
  const [restored] = deserializeGameStateLog(data, serialized);
  const p0 = restored.state.players[0];

  expect(restored.state[StateSymbol]).toBe("game");
  expect(p0.characters[1]).toBeNull();
  expect(p0.characters[0].entities[0].attachments[0][StateSymbol]).toBe(
    "attachment",
  );
  expect(p0.removedEntities[0][StateSymbol]).toBe("character");
  if ("entities" in p0.removedEntities[0]) {
    expect(p0.removedEntities[0].entities[0][StateSymbol]).toBe("entity");
    expect(
      p0.removedEntities[0].entities[0].attachments[0][StateSymbol],
    ).toBe("attachment");
  }
  expect(p0.removedEntities[1][StateSymbol]).toBe("entity");
  if ("attachments" in p0.removedEntities[1]) {
    expect(p0.removedEntities[1].attachments[0][StateSymbol]).toBe(
      "attachment",
    );
  }
  expect(p0.removedEntities[2][StateSymbol]).toBe("attachment");
});
