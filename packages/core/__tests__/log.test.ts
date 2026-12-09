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
import { EntryStatus, StateSymbol } from "../src/base/state";
import { deserializeGameStateLog, DetailLogType, DetailLogger } from "../src/log";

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

test("restore entry statuses from legacy state logs", () => {
  const card = { id: -1, variables: {}, attachments: [] };
  const player = {
    characters: [],
    combatStatuses: [],
    supports: [],
    summons: [],
    hands: [],
    pile: [],
    removedEntities: [],
  };
  const [before, after] = deserializeGameStateLog(
    {
      characters: new Map(),
      entities: new Map(),
      attachments: new Map(),
      extensions: new Map(),
    },
    {
      v: "0.21.0",
      store: [card],
      log: [
        {
          s: {
            players: [{ ...player, pile: [{ $: 0 }] }, player],
            extensions: [],
          },
          e: [],
          r: true,
        },
        {
          s: {
            players: [
              {
                ...player,
                hands: [
                  { $: 0 },
                  { ...card, id: -2, entered: false, handEntryReason: "steal" },
                ],
                removedEntities: [
                  { ...card, id: -3, entered: false, handEntryReason: "draw" },
                ],
              },
              player,
            ],
            extensions: [],
          },
          e: [],
          r: false,
        },
      ],
    },
  );
  expect(before.state.players[0].pile[0].entryStatus).toBe(EntryStatus.PENDING);
  expect(after.state.players[0].hands.map((card) => card.entryStatus)).toEqual([
    EntryStatus.SETTLED,
    EntryStatus.PENDING,
  ]);
  expect(after.state.players[0].removedEntities).toEqual([
    {
      ...card,
      [StateSymbol]: "entity",
      id: -3,
      entryStatus: EntryStatus.PENDING_FROM_RESERVE,
    },
  ]);
});
