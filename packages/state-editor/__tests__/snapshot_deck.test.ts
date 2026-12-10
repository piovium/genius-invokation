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
import { DiceType } from "@gi-tcg/typings";
import {
  buildTeamPresetDice,
  createDefaultGameState,
  executeEditorCommand,
  getPlayerTeamDiceTypes,
  parseStateSnapshot,
  serializeStateSnapshot,
} from "../src/state";
import {
  encodePlayerDeckShareCode,
  parseDeckShareCode,
} from "../src/state/assets";

const SAMPLE_DECK_CODE =
  "FZDByRUNGRCB0WoNFlGgWpEPE0AB9TAPFGCB9kgWGIERCoEQDLFADcQQDPFgacYWDJAA";

describe("snapshot JSON and bidirectional deck share code tools", () => {
  test("serializes and parses a resumable GameState snapshot round-trip", () => {
    const base = createDefaultGameState();
    const modified = executeEditorCommand(base, {
      type: "setRoundNumber",
      roundNumber: 4,
    });

    const json = serializeStateSnapshot(modified);
    const parsed = parseStateSnapshot(json, base.data);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.roundNumber).toBe(4);
      expect(parsed.value.players.length).toBe(2);
      expect(parsed.value.players[0].characters.length).toBe(3);
    }

    const badJson = parseStateSnapshot("{invalid", base.data);
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.error.kind).toBe("invalidJson");
    }

    const emptyLog = parseStateSnapshot(
      JSON.stringify({ v: "1", store: [], log: [] }),
      base.data,
    );
    expect(emptyLog).toEqual({ ok: false, error: { kind: "emptySnapshot" } });
  });

  test("validates 3+30 constraint and round-trips deck share codes across initialPile and currentCards", () => {
    const base = createDefaultGameState();
    expect(encodePlayerDeckShareCode(base.players[0], "currentCards")).toEqual({
      ok: false,
      reason: "invalidCardCount",
      count: 0,
    });

    const parsed = parseDeckShareCode(SAMPLE_DECK_CODE, base.data);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    const imported = executeEditorCommand(base, {
      type: "importDeck",
      who: 0,
      deck: parsed.value,
      options: {
        importCharacters: true,
        importInitialPile: true,
        importPile: true,
      },
    });

    for (const source of ["initialPile", "currentCards"] as const) {
      const encoded = encodePlayerDeckShareCode(imported.players[0], source);
      expect(encoded.ok).toBe(true);
      if (encoded.ok) {
        const redecoded = parseDeckShareCode(encoded.code, base.data);
        expect(redecoded.ok).toBe(true);
        if (redecoded.ok) {
          expect(redecoded.value.characters).toEqual(parsed.value.characters);
          expect(redecoded.value.cards.toSorted((a, b) => a - b)).toEqual(
            parsed.value.cards.toSorted((a, b) => a - b),
          );
        }
      }
    }
  });

  test("derives team element dice and builds balanced team presets", () => {
    const base = createDefaultGameState();
    // Default characters 1301 (Pyro), 1103 (Cryo), 1501 (Anemo).
    const teamElements = getPlayerTeamDiceTypes(base.players[0]);
    expect(teamElements).toEqual([
      DiceType.Cryo,
      DiceType.Pyro,
      DiceType.Anemo,
    ]);

    const preset = buildTeamPresetDice(
      base.players[0],
      base.config.maxDiceCount,
      8,
    );
    expect(preset.length).toBe(8);
    expect(new Set(preset).isSubsetOf(new Set(teamElements))).toBe(true);
  });
});
