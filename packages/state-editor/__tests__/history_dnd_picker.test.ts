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

import { createRoot } from "solid-js";
import { describe, expect, test } from "vitest";
import { CURRENT_VERSION } from "@gi-tcg/core";
import { createEditorHistory } from "../src/hooks/createEditorHistory";
import { moveGridIndex } from "../src/inspector/modals/pickerNavigation";
import { createDefaultGameState } from "../src/state/factory";
import { computeDropPositionFromRect } from "../src/ui/dnd";

describe("createEditorHistory", () => {
  test("restores snapshotVersion across replaceState, undo, and redo", () => {
    let currentTime = 1000;
    const initial = createDefaultGameState();
    const { history, dispose } = createRoot((disposeRoot) => ({
      history: createEditorHistory({
        initialState: initial,
        initialVersion: CURRENT_VERSION,
        now: () => currentTime,
      }),
      dispose: disposeRoot,
    }));

    try {
      const imported = { ...createDefaultGameState(), roundNumber: 4 };
      history.replaceState(imported, "5.1.0");

      expect(history.snapshotVersion()).toBe("5.1.0");
      expect(history.state.roundNumber).toBe(4);
      expect(history.isDirty()).toBe(true);

      expect(history.undo()).toBe(true);
      expect(history.snapshotVersion()).toBe(CURRENT_VERSION);
      expect(history.state.roundNumber).toBe(initial.roundNumber);

      expect(history.redo()).toBe(true);
      expect(history.snapshotVersion()).toBe("5.1.0");
      expect(history.state.roundNumber).toBe(4);

      expect(history.resetToInitial()).toBe(true);
      expect(history.snapshotVersion()).toBe(CURRENT_VERSION);
      expect(history.isDirty()).toBe(false);
    } finally {
      dispose();
    }
  });

  test("coalesces rapid updates with same coalesceKey within 500ms and ignores no-ops", () => {
    let currentTime = 1000;
    const { history, dispose } = createRoot((disposeRoot) => ({
      history: createEditorHistory({
        initialState: createDefaultGameState(),
        now: () => currentTime,
      }),
      dispose: disposeRoot,
    }));

    try {
      history.updateState((draft) => {
        if (draft.roundNumber === 1) {
          return false;
        }
      });
      expect(history.canUndo()).toBe(false);
      expect(history.isDirty()).toBe(false);

      history.updateState(
        (draft) => {
          draft.roundNumber = 2;
        },
        { coalesceKey: "global:round" },
      );
      currentTime += 150;
      history.updateState(
        (draft) => {
          draft.roundNumber = 3;
        },
        { coalesceKey: "global:round" },
      );
      currentTime += 150;
      history.updateState(
        (draft) => {
          draft.roundNumber = 4;
        },
        { coalesceKey: "global:round" },
      );

      expect(history.state.roundNumber).toBe(4);
      expect(history.undoStackCount()).toBe(1);

      currentTime += 600;
      history.updateState(
        (draft) => {
          draft.roundNumber = 5;
        },
        { coalesceKey: "global:round" },
      );
      expect(history.undoStackCount()).toBe(2);

      history.undo();
      expect(history.state.roundNumber).toBe(4);
      history.undo();
      expect(history.state.roundNumber).toBe(1);
      expect(history.isDirty()).toBe(false);
    } finally {
      dispose();
    }
  });
});

describe("computeDropPositionFromRect & moveGridIndex", () => {
  test("computes before/after drop position along both axes", () => {
    const rect = { left: 100, top: 200, width: 80, height: 40 };
    expect(computeDropPositionFromRect(rect, 130, 210, "horizontal")).toBe(
      "before",
    );
    expect(computeDropPositionFromRect(rect, 150, 210, "horizontal")).toBe(
      "after",
    );
    expect(computeDropPositionFromRect(rect, 130, 210, "vertical")).toBe(
      "before",
    );
    expect(computeDropPositionFromRect(rect, 130, 225, "vertical")).toBe(
      "after",
    );
  });

  test("navigates 2D grids with wrapping and ragged last row", () => {
    expect(moveGridIndex(0, 3, 5, "ArrowRight", true)).toBe(1);
    expect(moveGridIndex(0, 3, 5, "ArrowRight", false)).toBeNull();
    expect(moveGridIndex(0, 3, 5, "ArrowLeft", true)).toBe(4);
    expect(moveGridIndex(2, 3, 5, "ArrowDown", true)).toBe(4);
    expect(moveGridIndex(2, 3, 5, "ArrowUp", true)).toBe(2);
    expect(moveGridIndex(1, 3, 5, "ArrowUp", true)).toBe(4);
    expect(moveGridIndex(0, 3, 0, "ArrowDown", true)).toBeNull();
  });
});
