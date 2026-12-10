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
import { DiceType } from "@gi-tcg/typings";
import {
  createTranslator,
  formatValidationIssue,
} from "../src/i18n";
import enDict from "../src/i18n/locales/en";
import zhCnDict from "../src/i18n/locales/zh-CN";
import { getSafeName } from "../src/state/assets";
import { buildEditorCatalog } from "../src/state/catalog";
import { executeEditorCommands } from "../src/state/commands";
import { getPhaseLabel, getPhaseShortLabel } from "../src/state/constants";
import {
  allocateId,
  createDefaultGameState,
  createEntityState,
} from "../src/state/factory";
import { validateGameState, validateState } from "../src/state/validator";

enableMapSet();

describe("state-editor validator, catalog, and i18n", () => {
  test("validateGameState reports targeted sections and formats messages in both locales", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0]!;

    const invalid = produce(base, (draft) => {
      draft.roundNumber = 99;
      draft.winner = 0;
      draft.players[0].dice = [999 as DiceType];
      draft.players[1].activeCharacterId = -999999;

      // Duplicate runtime IDs across two entities.
      const sharedId = allocateId(draft);
      draft.players[0].supports.push(
        castDraft(createEntityState(cardDef, sharedId)),
        castDraft(createEntityState(cardDef, sharedId)),
      );

      // Corrupt an extension value if an extension defines a schema.
      if (draft.extensions[0]?.definition.schema) {
        draft.extensions[0].state = 12345;
      }
    });

    const catalog = buildEditorCatalog(invalid, "zh-CN");
    const issues = validateGameState(invalid, catalog);

    expect(issues.some((issue) => issue.section?.kind === "global")).toBe(true);
    expect(
      issues.some(
        (issue) => issue.section?.kind === "dice" && issue.section.who === 0,
      ),
    ).toBe(true);
    expect(
      issues.some(
        (issue) =>
          issue.section?.kind === "character" && issue.section.who === 1,
      ),
    ).toBe(true);
    expect(
      issues.some((issue) => issue.message.kind === "duplicateIds"),
    ).toBe(true);

    const tEn = createTranslator("en");
    const tZh = createTranslator("zh-CN");
    const formattedEn = issues.map((issue) => formatValidationIssue(issue, tEn));
    const formattedZh = issues.map((issue) => formatValidationIssue(issue, tZh));

    expect(formattedEn).toContain("Round number is out of range");
    expect(formattedEn).toContain("Winner must be null");
    expect(formattedZh.some((msg) => msg.includes("回合数"))).toBe(true);

    const validation = validateState(invalid, catalog);
    expect(validation.ok).toBe(false);
    if (!validation.ok) {
      const roundIssue = validation.errors.find(
        (issue) => issue.message.kind === "roundOutOfRange",
      );
      const activeIssue = validation.errors.find(
        (issue) => issue.message.kind === "activeCharacterMissing",
      );
      expect(roundIssue?.repair).toBeDefined();
      expect(activeIssue?.repair).toBeDefined();
      const fixed = executeEditorCommands(invalid, [
        roundIssue!.repair!,
        activeIssue!.repair!,
      ]);
      const nextIssues = validateGameState(fixed, catalog);
      expect(
        nextIssues.some((i) => i.message.kind === "roundOutOfRange"),
      ).toBe(false);
      expect(
        nextIssues.some((i) => i.message.kind === "activeCharacterMissing"),
      ).toBe(false);
    }
  });

  test("buildEditorCatalog prioritizes active character entities and builds localized search index", () => {
    const state = createDefaultGameState();
    const catalogEn = buildEditorCatalog(state, "en");
    const catalogZh = buildEditorCatalog(state, "zh-CN");

    expect(catalogEn.characters.length).toBe(state.data.characters.size);
    const dilucEn = catalogEn.characters.find((c) => c.id === 1301);
    const dilucZh = catalogZh.characters.find((c) => c.id === 1301);
    expect(dilucEn?.name).toBe("Diluc");
    expect(dilucZh?.name).toBe("迪卢克");
    expect(dilucEn?.search).toContain("1301");
    expect(dilucEn?.search).toContain("diluc");
  });

  test("zh-CN and en dictionaries share exact keys and resolve asset names", () => {
    expect(
      new Set(Object.keys(enDict)).symmetricDifference(
        new Set(Object.keys(zhCnDict)),
      ).size,
    ).toBe(0);

    const tEn = createTranslator("en");
    const tZh = createTranslator("zh-CN");
    expect(tEn("roundBadge", { round: 3 })).toBe("Round 3");
    expect(tZh("roundBadge", { round: 3 })).toBe("第 3 回合");

    expect(getSafeName(1301, "en")).toBe("Diluc");
    expect(getSafeName(1301, "zh-CN")).toBe("迪卢克");
  });

  test("handles non-editable initial phases gracefully and provides quick-fix repair", () => {
    const tEn = createTranslator("en");
    const tZh = createTranslator("zh-CN");
    expect(getPhaseLabel("initHands", tEn)).toBe("initHands");
    expect(getPhaseShortLabel("initHands", tZh)).toBe("initHands");

    const base = createDefaultGameState();
    const initState = produce(base, (draft) => {
      draft.phase = "initHands";
    });
    const catalog = buildEditorCatalog(initState, "zh-CN");
    const validation = validateState(initState, catalog);
    expect(validation.ok).toBe(false);
    if (!validation.ok) {
      const phaseIssue = validation.errors.find(
        (issue) => issue.message.kind === "unsupportedPhase",
      );
      expect(phaseIssue?.repair).toEqual({ type: "setPhase", phase: "action" });
      const repaired = executeEditorCommands(initState, [phaseIssue!.repair!]);
      expect(validateState(repaired, catalog).ok).toBe(true);
    }
  });

  test("validateState flags non-safe-integer variables inside entity attachments", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0]!;
    const attachmentDef = Array.from(base.data.attachments.values())[0]!;
    const withAttachment = executeEditorCommands(base, [
      {
        type: "addEntity",
        target: { kind: "collection", who: 0, area: "hands" },
        definition: cardDef,
      },
    ]);
    const handCardId = withAttachment.players[0].hands[0]!.id;
    const withBrokenAttachmentVar = executeEditorCommands(
      executeEditorCommands(withAttachment, [
        {
          type: "addAttachment",
          entityId: handCardId,
          definition: attachmentDef,
        },
      ]),
      [],
    );
    const attachmentId =
      withBrokenAttachmentVar.players[0].hands[0]!.attachments[0]!.id;
    const broken = executeEditorCommands(withBrokenAttachmentVar, [
      {
        type: "setStateVariable",
        targetId: attachmentId,
        key: "usage",
        value: Number.NaN,
      },
    ]);

    const catalog = buildEditorCatalog(broken, "en");
    const result = validateState(broken, catalog);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(
        result.errors.some(
          (issue) =>
            issue.section?.kind === "hands" &&
            issue.message.kind === "notSafeInteger" &&
            issue.message.target.kind === "areaEntityVariable" &&
            issue.message.target.id === attachmentId,
        ),
      ).toBe(true);
    }
  });

  test("rejects null-holed character arrays, non-finite numbers, and extension tuple length mismatches", () => {
    const base = createDefaultGameState();
    const catalog = buildEditorCatalog(base, "en");
    const broken = produce(base, (draft) => {
      // 4 elements with a null hole: filter(Boolean).length === 3, length !== 3.
      draft.players[0].characters.splice(1, 0, null as never);
      const firstExt = draft.extensions[0];
      if (firstExt) {
        const initState = firstExt.definition.initialState as Record<
          string,
          unknown
        >;
        const key = Object.keys(initState)[0]!;
        firstExt.state = {
          ...initState,
          [key]: [Number.POSITIVE_INFINITY, 0, 1],
        };
      }
    });

    const result = validateState(broken, catalog);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(
        result.errors.some(
          (issue) =>
            issue.message.kind === "characterCountInvalid" &&
            issue.message.who === 0,
        ),
      ).toBe(true);
      expect(
        result.errors.some(
          (issue) => issue.message.kind === "extensionTupleLength",
        ),
      ).toBe(true);
      expect(
        result.errors.some((issue) => issue.message.kind === "extensionType"),
      ).toBe(true);
    }
  });

  test("flags invalidAliveFlag and defeated active characters when living characters remain, and repairs both", () => {
    const base = createDefaultGameState();
    const catalog = buildEditorCatalog(base, "en");
    const broken = produce(base, (draft) => {
      draft.players[0].characters[0]!.variables.alive = 0;
      draft.players[0].characters[1]!.variables.alive = 2 as 0 | 1;
    });

    const result = validateState(broken, catalog);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const activeIssue = result.errors.find(
        (issue) => issue.message.kind === "activeCharacterMissing",
      );
      const aliveIssue = result.errors.find(
        (issue) => issue.message.kind === "invalidAliveFlag",
      );
      expect(activeIssue?.repair).toBeDefined();
      expect(aliveIssue?.repair).toBeDefined();
      const repaired = executeEditorCommands(broken, [
        activeIssue!.repair!,
        aliveIssue!.repair!,
      ]);
      expect(validateState(repaired, catalog).ok).toBe(true);
    }
  });
});
