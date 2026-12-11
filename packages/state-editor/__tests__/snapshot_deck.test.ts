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
import {
  CURRENT_VERSION,
  StateSymbol,
  serializeGameStateLog,
  type GameState,
} from "@gi-tcg/core";
import { DiceType } from "@gi-tcg/typings";
import {
  encodePlayerDeckShareCode,
  parseDeckShareCode,
} from "../src/state/catalog";
import { buildTeamPresetDice, getPlayerTeamDiceTypes } from "../src/state/constants";
import {
  cloneGameState,
  createCharacterState,
  createDefaultGameState,
  createEntityState,
} from "../src/state/factory";
import { addAttachment, addEntity, importDeck, removeCharacter } from "../src/state/ops";
import {
  parseStateSnapshot,
  serializeStateSnapshot,
} from "../src/state/serialization";
import type { MutableDraft } from "../src/state/types";

const SAMPLE_DECK_CODE =
  "FZDByRUNGRCB0WoNFlGgWpEPE0AB9TAPFGCB9kgWGIERCoEQDLFADcQQDPFgacYWDJAA";

function mutate(
  state: GameState,
  fn: (draft: MutableDraft<GameState>) => void,
): GameState {
  const next = cloneGameState(state) as MutableDraft<GameState>;
  fn(next);
  return next;
}

describe("snapshot JSON and bidirectional deck share code tools", () => {
  test("serializes and parses a resumable GameState snapshot round-trip with gv version", () => {
    const base = createDefaultGameState();
    const modified: GameState = { ...base, roundNumber: 4 };

    const json = serializeStateSnapshot(modified);
    const parsedRaw = JSON.parse(json) as { gv?: string };
    expect(parsedRaw.gv).toBe(CURRENT_VERSION);

    const parsed = parseStateSnapshot(json, base.data);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.roundNumber).toBe(4);
      expect(parsed.version).toBe(CURRENT_VERSION);
      expect(parsed.versionWarning).toBeUndefined();
      expect(parsed.value.players.length).toBe(2);
      expect(parsed.value.players[0].characters.length).toBe(3);
    }

    const badJson = parseStateSnapshot("{invalid", base.data);
    expect(badJson.ok).toBe(false);

    const emptyLog = parseStateSnapshot(
      JSON.stringify({ v: "1", store: [], log: [] }),
      base.data,
    );
    expect(emptyLog.ok).toBe(false);

    // Unsupported gv falls back to fallbackData with versionWarning.
    const unsupportedVersionSnap = JSON.stringify({
      ...JSON.parse(json),
      gv: "v99.9.9",
    });
    const fallbackParsed = parseStateSnapshot(unsupportedVersionSnap, base.data);
    expect(fallbackParsed.ok).toBe(true);
    if (fallbackParsed.ok) {
      expect(fallbackParsed.version).toBe("v99.9.9");
      expect(fallbackParsed.versionWarning).toBe("v99.9.9");
    }

    // Core deserializeGameStateLog restores StateSymbol across nested nodes and null character slots.
    const equipDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "equipment" && def.tags.includes("artifact"),
    )!;
    const attachmentDef = Array.from(base.data.attachments.values())[0]!;
    const withNested = mutate(base, (draft) => {
      const entity = addEntity(
        draft,
        { kind: "collection", who: 0, area: "hands" },
        equipDef,
      )!;
      addAttachment(draft, entity.id, attachmentDef);
      removeCharacter(draft, 0, 2);
    });
    const nestedParsed = parseStateSnapshot(
      serializeStateSnapshot(withNested),
      base.data,
    );
    expect(nestedParsed.ok).toBe(true);
    if (nestedParsed.ok) {
      expect(nestedParsed.value[StateSymbol]).toBe("game");
      expect(nestedParsed.value.players[0].hands[0].attachments[0][StateSymbol]).toBe(
        "attachment",
      );
      expect(nestedParsed.value.players[0].characters[2]).toBeNull();
    }

    // Strips "official/" gv prefix and selects findLast entry with a valid state.
    const olderVersionSnap = JSON.stringify({
      gv: "official/v5.4.0",
      ...serializeGameStateLog([
        { state: { ...base, roundNumber: 2 }, canResume: false },
        { state: { ...base, roundNumber: 7 }, canResume: true },
      ]),
    });
    const multiParsed = parseStateSnapshot(olderVersionSnap, base.data);
    expect(multiParsed.ok).toBe(true);
    if (multiParsed.ok) {
      expect(multiParsed.version).toBe("v5.4.0");
      expect(multiParsed.versionWarning).toBeUndefined();
      expect(multiParsed.value.roundNumber).toBe(7);
    }

    // Preserves StateSymbol on character entity attachments and removedEntities.
    const removedCharDef = Array.from(base.data.characters.values())[4]!;
    const withRemoved = mutate(base, (draft) => {
      const charEntity = addEntity(
        draft,
        {
          kind: "characterEntities",
          characterId: draft.players[0].characters[0].id,
        },
        equipDef,
      )!;
      addAttachment(draft, charEntity.id, attachmentDef);
      draft.players[0].removedEntities = [
        ...draft.players[0].removedEntities,
        createCharacterState(removedCharDef, -5001) as MutableDraft<
          ReturnType<typeof createCharacterState>
        >,
        createEntityState(equipDef, -5002) as MutableDraft<
          ReturnType<typeof createEntityState>
        >,
      ];
    });
    const removedParsed = parseStateSnapshot(
      serializeStateSnapshot(withRemoved),
      base.data,
    );
    expect(removedParsed.ok).toBe(true);
    if (removedParsed.ok) {
      expect(
        removedParsed.value.players[0].characters[0].entities[0].attachments[0][
          StateSymbol
        ],
      ).toBe("attachment");
      expect(removedParsed.value.players[0].removedEntities[0][StateSymbol]).toBe(
        "character",
      );
      expect(removedParsed.value.players[0].removedEntities[1][StateSymbol]).toBe(
        "entity",
      );
    }

    // Corrupted partial states fail cleanly.
    const badPartial = parseStateSnapshot(
      JSON.stringify({
        v: "1",
        store: [{ roundNumber: 2, players: [{}, {}] }],
        log: [{ s: { $: 0 }, e: [], r: true }],
      }),
      base.data,
    );
    expect(badPartial.ok).toBe(false);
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

    const imported = mutate(base, (draft) => {
      importDeck(draft, 0, parsed.value, {
        importCharacters: true,
        importInitialPile: true,
        importPile: true,
      });
    });

    (["initialPile", "currentCards"] as const).forEach((source) => {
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
    });
  });

  test("derives team element dice and builds balanced team presets", () => {
    const base = createDefaultGameState();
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
    const teamSet = new Set(teamElements);
    expect(preset.every((dice) => teamSet.has(dice))).toBe(true);
  });
});
