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
  createEditorHistory,
  pushHistory,
  redoHistory,
  undoHistory,
} from "../src/state/history";

describe("state-editor pure EditorHistory", () => {
  test("supports multi-step undo and redo round-trips while resetting redo on new edits", () => {
    let history = createEditorHistory<number>();
    expect(undoHistory(history, 1)).toBeNull();
    expect(redoHistory(history, 1)).toBeNull();

    history = pushHistory(history, 1);
    history = pushHistory(history, 2);
    expect(history.past).toEqual([1, 2]);
    expect(history.future).toEqual([]);

    const stepBack1 = undoHistory(history, 3);
    expect(stepBack1).not.toBeNull();
    expect(stepBack1?.state).toBe(2);
    expect(stepBack1?.history.past).toEqual([1]);
    expect(stepBack1?.history.future).toEqual([3]);

    const stepBack2 = undoHistory(stepBack1!.history, stepBack1!.state);
    expect(stepBack2?.state).toBe(1);
    expect(stepBack2?.history.past).toEqual([]);
    expect(stepBack2?.history.future).toEqual([3, 2]);

    const stepForward = redoHistory(stepBack2!.history, stepBack2!.state);
    expect(stepForward?.state).toBe(2);
    expect(stepForward?.history.past).toEqual([1]);
    expect(stepForward?.history.future).toEqual([3]);

    const branched = pushHistory(stepForward!.history, 2);
    expect(branched.future).toEqual([]);
    expect(redoHistory(branched, 99)).toBeNull();
  });

  test("caps past snapshots to configured capacity", () => {
    let history = createEditorHistory<number>(3);
    history = pushHistory(history, 1);
    history = pushHistory(history, 2);
    history = pushHistory(history, 3);
    history = pushHistory(history, 4);

    expect(history.past).toEqual([2, 3, 4]);
    expect(history.limit).toBe(3);
  });
});
