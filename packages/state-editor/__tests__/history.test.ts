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
  canRedoHistory,
  canUndoHistory,
  commitHistory,
  createEditorHistory,
  jumpHistory,
  redoHistory,
  undoHistory,
} from "../src/state/history";

describe("state-editor temporal zipper EditorHistory", () => {
  test("supports multi-step undo and redo round-trips while pruning future on branch", () => {
    const initial = createEditorHistory(1);
    expect(canUndoHistory(initial)).toBe(false);
    expect(canRedoHistory(initial)).toBe(false);
    expect(undoHistory(initial)).toBeNull();
    expect(redoHistory(initial)).toBeNull();

    const h2 = commitHistory(initial, 2);
    const h3 = commitHistory(h2, 3);
    expect(h3.past).toEqual([1, 2]);
    expect(h3.present).toBe(3);
    expect(h3.future).toEqual([]);
    expect(canUndoHistory(h3)).toBe(true);

    const back1 = undoHistory(h3);
    expect(back1?.present).toBe(2);
    expect(back1?.past).toEqual([1]);
    expect(back1?.future).toEqual([3]);

    const back2 = undoHistory(back1!);
    expect(back2?.present).toBe(1);
    expect(back2?.past).toEqual([]);
    expect(back2?.future).toEqual([3, 2]);
    expect(undoHistory(back2!)).toBeNull();

    const forward1 = redoHistory(back2!);
    expect(forward1?.present).toBe(2);
    expect(forward1?.past).toEqual([1]);
    expect(forward1?.future).toEqual([3]);

    const branched = commitHistory(forward1!, 99);
    expect(branched.past).toEqual([1, 2]);
    expect(branched.present).toBe(99);
    expect(branched.future).toEqual([]);
    expect(canRedoHistory(branched)).toBe(false);
  });

  test("caps past snapshots to configured limit", () => {
    let history = createEditorHistory(0, 3);
    history = commitHistory(history, 1);
    history = commitHistory(history, 2);
    history = commitHistory(history, 3);
    history = commitHistory(history, 4);

    expect(history.past).toEqual([1, 2, 3]);
    expect(history.present).toBe(4);
    expect(history.limit).toBe(3);
  });

  test("coalesces rapid commits with matching key inside windowMs and separates outside window or across barriers", () => {
    const base = createEditorHistory(1);
    const edit1 = commitHistory(base, 2, {
      coalesceKey: "global:roundNumber",
      now: 1000,
    });
    const edit2 = commitHistory(edit1, 3, {
      coalesceKey: "global:roundNumber",
      now: 1200,
    });
    const edit3 = commitHistory(edit2, 4, {
      coalesceKey: "global:roundNumber",
      now: 1500,
    });

    // All three scalar edits within 800ms fuse into one undo step back to 1.
    expect(edit3.past).toEqual([1]);
    expect(edit3.present).toBe(4);

    // Beyond default 800ms opens a new snapshot.
    const lateEdit = commitHistory(edit3, 5, {
      coalesceKey: "global:roundNumber",
      now: 2500,
    });
    expect(lateEdit.past).toEqual([1, 4]);
    expect(lateEdit.present).toBe(5);

    // Non-coalescable (null key) acts as a barrier even inside windowMs.
    const barrier = commitHistory(lateEdit, 6, {
      coalesceKey: null,
      now: 2600,
    });
    const afterBarrier = commitHistory(barrier, 7, {
      coalesceKey: "global:roundNumber",
      now: 2700,
    });
    expect(afterBarrier.past).toEqual([1, 4, 5, 6]);
    expect(afterBarrier.present).toBe(7);

    // Undo clears lastCoalesceKey so resuming doesn't fuse with pre-undo history.
    const undone = undoHistory(lateEdit)!;
    const postUndoEdit = commitHistory(undone, 9, {
      coalesceKey: "global:roundNumber",
      now: 2600,
    });
    expect(postUndoEdit.past).toEqual([1, 4]);
    expect(postUndoEdit.present).toBe(9);

    // Committing an identical value preserves the existing history and redo stack.
    const sameValue = commitHistory(undone, undone.present, {
      coalesceKey: null,
      now: 2650,
    });
    expect(sameValue).toBe(undone);
    expect(sameValue.future).toEqual(undone.future);

    // Non-monotonic timestamps (now < lastCommitAt) never coalesce with the prior commit.
    const backwardsClock = commitHistory(edit3, 8, {
      coalesceKey: "global:roundNumber",
      now: 1400,
    });
    expect(backwardsClock.past).toEqual([1, 4]);
    expect(backwardsClock.present).toBe(8);
  });

  test("jumpHistory moves atomically backward and forward and rejects invalid offsets", () => {
    let h = createEditorHistory("s0", 10);
    h = commitHistory(h, "s1");
    h = commitHistory(h, "s2");
    h = commitHistory(h, "s3");

    expect(jumpHistory(h, 0)).toBeNull();
    expect(jumpHistory(h, -4)).toBeNull();
    expect(jumpHistory(h, 1)).toBeNull();

    const backTwo = jumpHistory(h, -2)!;
    expect(backTwo.past).toEqual(["s0"]);
    expect(backTwo.present).toBe("s1");
    expect(backTwo.future).toEqual(["s3", "s2"]);

    const forwardOne = jumpHistory(backTwo, 1)!;
    expect(forwardOne.past).toEqual(["s0", "s1"]);
    expect(forwardOne.present).toBe("s2");
    expect(forwardOne.future).toEqual(["s3"]);

    const backToStart = jumpHistory(forwardOne, -2)!;
    expect(backToStart.present).toBe("s0");
    expect(jumpHistory(backToStart, 3)?.present).toBe("s3");
  });
});
