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
  Game,
  PlungingStatus,
  StateSymbol,
  type GameState,
} from "@gi-tcg/core";
import { Aura, DiceType } from "@gi-tcg/typings";
import {
  addAttachment,
  addEntity,
  buildStateShareUrl,
  cloneGameState,
  createAttachmentState,
  createCharacterState,
  createDefaultGameState,
  createEntityState,
  decodeStateUrlToken,
  encodeStateUrlToken,
  encodeStateUrlWithMeta,
  extractStateTokenFromInput,
  readStateHashParam,
  removeCharacter,
  setDicePreset,
  type MutableDraft,
} from "../src/state";
import { parseDeckShareCode } from "../src/state/assets";

const SAMPLE_DECK_0 =
  "FZDByRUNGRCB0WoNFlGgWpEPE0AB9TAPFGCB9kgWGIERCoEQDLFADcQQDPFgacYWDJAA";
const SAMPLE_DECK_1 =
  "FdHxNj8TAWDQxFkMFkAhyWIYCYDA45wOCUDQ5J0PGEAh9IIPGWDh9p4YC6FgirYRCxAA";

function mutate(
  state: GameState,
  fn: (draft: MutableDraft<GameState>) => void,
): GameState {
  const next = cloneGameState(state) as MutableDraft<GameState>;
  fn(next);
  return next;
}

describe("compact shareable URL state encoding", () => {
  test("encodes a full 30-card dual-deck state under 1500 chars and round-trips complex edits losslessly", async () => {
    const base = createDefaultGameState();
    const deck0 = parseDeckShareCode(SAMPLE_DECK_0, base.data);
    const deck1 = parseDeckShareCode(SAMPLE_DECK_1, base.data);
    expect(deck0.ok && deck1.ok).toBe(true);
    if (!deck0.ok || !deck1.ok) {
      return;
    }

    const fullDeckState = Game.createInitialState({
      decks: [
        {
          characters: [...deck0.value.characters],
          cards: [...deck0.value.cards],
        },
        {
          characters: [...deck1.value.characters],
          cards: [...deck1.value.cards],
        },
      ],
      data: base.data,
      randomSeed: 424242,
    });

    const compactTokenOnly = await encodeStateUrlToken(fullDeckState);
    expect(compactTokenOnly.startsWith("v1.")).toBe(true);
    expect(compactTokenOnly.length).toBeLessThan(1500);

    const equipDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "equipment" && def.tags.includes("artifact"),
    )!;
    const supportDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "support",
    )!;
    const summonDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "summon",
    )!;
    const combatStatusDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "combatStatus",
    )!;
    const attachmentDef = Array.from(base.data.attachments.values())[0]!;
    const removedCharDef = Array.from(base.data.characters.values())[4]!;
    const firstExtDef = Array.from(base.data.extensions.values())[0];

    const rich = mutate(fullDeckState, (draft) => {
      draft.phase = "action";
      draft.prevPhase = "roll";
      draft.roundNumber = 4;
      draft.currentTurn = 1;
      draft.winner = 1;
      draft.config = {
        ...draft.config,
        maxDiceCount: 14,
        hostRelatedExecution: true,
        hostWho: 1,
        unexpectedInsufficientDice: "skipAction",
      };
      draft.versionBehavior = {
        ...draft.versionBehavior,
        foodOmitInjuredOnly: false,
      };

      const ch0 = draft.players[0].characters[0];
      ch0.variables.health = 3;
      ch0.variables.aura = Aura.CryoDendro;
      ch0.variables.customCounter = 5;
      delete (ch0.variables as Record<string, number | undefined>).energy;

      removeCharacter(draft, 0, 2);

      const handEntity = addEntity(
        draft,
        { kind: "collection", who: 0, area: "hands" },
        equipDef,
      )!;
      (handEntity.variables as Record<string, number | undefined>).customVar = 9;
      const att = addAttachment(draft, handEntity.id, attachmentDef)!;
      (att.variables as Record<string, number | undefined>).costModifier = -1;

      addEntity(draft, { kind: "area", who: 0, area: "supports" }, supportDef);
      addEntity(draft, { kind: "area", who: 0, area: "summons" }, summonDef);
      addEntity(
        draft,
        { kind: "area", who: 0, area: "combatStatuses" },
        combatStatusDef,
      );

      setDicePreset(draft, 0, [DiceType.Omni, DiceType.Pyro, DiceType.Cryo]);
      draft.players[0].declaredEnd = true;
      draft.players[0].hasDefeated = true;
      draft.players[0].canCharged = false;
      draft.players[0].legendUsed = true;
      draft.players[0].skipNextTurn = true;
      draft.players[0].defeatedSwitching = true;
      draft.players[0].plungingStatus = PlungingStatus.ELIGIBLE;
      draft.players[0].roundSkillLog = new Map([
        [ch0.definition.id, [ch0.definition.skills[0]?.id ?? 0]],
      ]);
      draft.players[0].removedEntities = [
        createCharacterState(removedCharDef, -8001) as MutableDraft<
          ReturnType<typeof createCharacterState>
        >,
        createEntityState(supportDef, -8002) as MutableDraft<
          ReturnType<typeof createEntityState>
        >,
        createAttachmentState(attachmentDef, -8003) as MutableDraft<
          ReturnType<typeof createAttachmentState>
        >,
      ];

      if (firstExtDef) {
        draft.extensions.push({
          [StateSymbol]: "extension",
          definition: firstExtDef,
          state: { flag: true, step: 2 },
        });
      }
      draft.iterators = { random: 77, id: -9123 };
    });

    const token = await encodeStateUrlToken(rich, CURRENT_VERSION);
    expect(token.startsWith("v1.")).toBe(true);

    const decoded = await decodeStateUrlToken(token, base.data);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) {
      return;
    }

    const out = decoded.value;
    expect(decoded.version).toBe(CURRENT_VERSION);
    expect(decoded.versionWarning).toBeUndefined();
    expect(out[StateSymbol]).toBe("game");
    expect(out.phase).toBe("action");
    expect(out.prevPhase).toBe("roll");
    expect(out.roundNumber).toBe(4);
    expect(out.currentTurn).toBe(1);
    expect(out.winner).toBe(1);
    expect(out.iterators).toEqual({ random: 77, id: -9123 });
    expect(out.config.randomSeed).toBe(424242);
    expect(out.config.maxDiceCount).toBe(14);
    expect(out.config.hostRelatedExecution).toBe(true);
    expect(out.config.hostWho).toBe(1);
    expect(out.config.unexpectedInsufficientDice).toBe("skipAction");
    expect(out.versionBehavior.foodOmitInjuredOnly).toBe(false);

    const outP0 = out.players[0];
    expect(outP0[StateSymbol]).toBe("player");
    expect(outP0.characters[0][StateSymbol]).toBe("character");
    expect(outP0.characters[0].variables.health).toBe(3);
    expect(outP0.characters[0].variables.aura).toBe(Aura.CryoDendro);
    expect(outP0.characters[0].variables.customCounter).toBe(5);
    expect(outP0.characters[0].variables.energy).toBeUndefined();
    expect(outP0.characters[2]).toBeNull();

    const lastHand = outP0.hands[outP0.hands.length - 1];
    expect(lastHand[StateSymbol]).toBe("entity");
    expect(lastHand.variables.customVar).toBe(9);
    expect(lastHand.attachments[0][StateSymbol]).toBe("attachment");
    expect(lastHand.attachments[0].variables.costModifier).toBe(-1);

    expect(outP0.supports).toHaveLength(1);
    expect(outP0.summons).toHaveLength(1);
    expect(outP0.combatStatuses).toHaveLength(1);
    expect(outP0.initialPile.length).toBe(rich.players[0].initialPile.length);
    expect(outP0.dice).toEqual([DiceType.Omni, DiceType.Pyro, DiceType.Cryo]);
    expect(outP0.declaredEnd).toBe(true);
    expect(outP0.hasDefeated).toBe(true);
    expect(outP0.canCharged).toBe(false);
    expect(outP0.legendUsed).toBe(true);
    expect(outP0.skipNextTurn).toBe(true);
    expect(outP0.defeatedSwitching).toBe(true);
    expect(outP0.plungingStatus).toBe(PlungingStatus.ELIGIBLE);
    expect(Array.from(outP0.roundSkillLog.entries())).toEqual(
      Array.from(rich.players[0].roundSkillLog.entries()),
    );
    expect(outP0.removedEntities.map((item) => item[StateSymbol])).toEqual([
      "character",
      "entity",
      "attachment",
    ]);

    if (firstExtDef) {
      expect(out.extensions).toHaveLength(rich.extensions.length);
      const lastExt = out.extensions[out.extensions.length - 1];
      expect(lastExt[StateSymbol]).toBe("extension");
      expect(lastExt.definition.id).toBe(firstExtDef.id);
      expect(lastExt.state).toEqual({ flag: true, step: 2 });
    }
  });

  test("falls back to v0 format when phase logs are present and warns on unknown gv", async () => {
    const base = createDefaultGameState();
    const withPhaseLog = mutate(base, (draft) => {
      draft.players[0].phaseDamageLog = [{ sample: 123 }];
      draft.roundNumber = 5;
    });

    const token = await encodeStateUrlToken(withPhaseLog, "v99.9.9");
    expect(token.startsWith("v0.")).toBe(true);

    const decoded = await decodeStateUrlToken(token, base.data);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.version).toBe("v99.9.9");
      expect(decoded.versionWarning).toBe("v99.9.9");
      expect(decoded.value.roundNumber).toBe(5);
      expect(decoded.value.players[0].phaseDamageLog).toEqual([{ sample: 123 }]);
    }
  });

  test("warns and falls back cleanly on unsupported gv in v1 tokens", async () => {
    const base = createDefaultGameState();
    const token = await encodeStateUrlToken(base, "v99.0.0");
    expect(token.startsWith("v1.")).toBe(true);

    const decoded = await decodeStateUrlToken(token, base.data);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.version).toBe("v99.0.0");
      expect(decoded.versionWarning).toBe("v99.0.0");
    }
  });

  test("builds and extracts tokens from share URLs and location hashes", () => {
    const token = "v1.abc_DEF-123";
    const editorUrl = buildStateShareUrl(
      "https://example.com/standalone/?x=1",
      token,
      "editor",
    );
    expect(editorUrl).toBe(
      "https://example.com/standalone/?x=1#editor=v1.abc_DEF-123",
    );

    const playUrl = buildStateShareUrl(
      "https://example.com/standalone/",
      token,
      "play",
    );

    expect(extractStateTokenFromInput(token)).toBe(token);
    expect(extractStateTokenFromInput(editorUrl)).toBe(token);
    expect(extractStateTokenFromInput(playUrl)).toBe(token);
    expect(extractStateTokenFromInput(`#state=${token}`)).toBe(token);
    expect(extractStateTokenFromInput(`v0.xyz`)).toBe("v0.xyz");
    expect(extractStateTokenFromInput("{}")).toBeNull();
    expect(extractStateTokenFromInput("   ")).toBeNull();

    expect(readStateHashParam(`#play=${token}`)).toEqual({
      mode: "play",
      token,
    });
    expect(readStateHashParam(`#editor=${token}`)).toEqual({
      mode: "editor",
      token,
    });
    expect(readStateHashParam(`#state=${token}`)).toEqual({
      mode: "editor",
      token,
    });
    expect(readStateHashParam("#other=123")).toBeNull();
  });

  test("rejects corrupted tokens, unknown prefixes, oversized tokens, and decompression bombs safely", async () => {
    const { data } = createDefaultGameState();

    expect((await decodeStateUrlToken("", data)).ok).toBe(false);
    expect((await decodeStateUrlToken("v9.abcd", data)).ok).toBe(false);
    expect((await decodeStateUrlToken("v1.not$valid!", data)).ok).toBe(false);
    expect((await decodeStateUrlToken("v1.AAAA", data)).ok).toBe(false);
    expect(
      (await decodeStateUrlToken(`v1.${"a".repeat(130_000)}`, data)).ok,
    ).toBe(false);

    // Highly compressible payload exceeding MAX_DECOMPRESSED_BYTES (1 MB)
    const bombStream = new Blob([new Uint8Array(1_200_000).fill(0x41)])
      .stream()
      .pipeThrough(new CompressionStream("deflate-raw"));
    const bombBytes = new Uint8Array(
      await new Response(bombStream).arrayBuffer(),
    );
    const chunkCount = Math.ceil(bombBytes.length / 8192);
    const binary = Array.from({ length: chunkCount }, (_, index) => {
      const start = index * 8192;
      return String.fromCharCode(...bombBytes.subarray(start, start + 8192));
    }).join("");
    const bombToken = `v1.${btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`;
    expect(bombToken.length).toBeLessThan(20_000);

    const bombResult = await decodeStateUrlToken(bombToken, data);
    expect(bombResult.ok).toBe(false);
  });

  test("encodeStateUrlWithMeta reports format and v0 fallback reason", async () => {
    const base = createDefaultGameState();
    const v1Meta = await encodeStateUrlWithMeta(base, CURRENT_VERSION);
    expect(v1Meta.format).toBe("v1");
    expect(v1Meta.fallbackReason).toBeUndefined();
    expect(v1Meta.length).toBe(v1Meta.token.length);

    const withLog = mutate(base, (draft) => {
      draft.players[0].phaseDamageLog.push({
        source: base.players[0].characters[0]!,
        target: base.players[1].characters[0]!,
        damage: 2,
        element: 0,
        bySkill: false,
      });
    });
    const v0Meta = await encodeStateUrlWithMeta(withLog, CURRENT_VERSION);
    expect(v0Meta.format).toBe("v0");
    expect(v0Meta.fallbackReason).toBe("phaseLogs");
  });
});
