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
import { produce } from "immer";
import { Aura, DiceType } from "@gi-tcg/typings";
import {
  buildEditorCatalog,
  commitSessionCommands,
  createDefaultGameState,
  createEditorSession,
  dispatchSessionCommand,
  fixAllSessionIssues,
  jumpSessionHistory,
  redoSession,
  replaceSessionState,
  undoSession,
  validateState,
} from "../src/state";

describe("headless EditorSession", () => {
  test("tracks dispatch, scalar coalescing, undo, and redo cleanly", () => {
    const initial = createDefaultGameState();
    let session = createEditorSession(initial, 10);
    expect(session.canUndo).toBe(false);
    expect(session.canRedo).toBe(false);
    expect(undoSession(session)).toBeNull();
    expect(redoSession(session)).toBeNull();

    // Two consecutive round adjustments inside coalesce window fold into one step.
    session = dispatchSessionCommand(
      session,
      { type: "setRoundNumber", roundNumber: 2 },
      1000,
    );
    session = dispatchSessionCommand(
      session,
      { type: "setRoundNumber", roundNumber: 3 },
      1200,
    );
    expect(session.state.roundNumber).toBe(3);
    expect(session.history.past.length).toBe(1);
    expect(session.canUndo).toBe(true);

    // Distinct non-coalescing command creates a new history step.
    session = dispatchSessionCommand(
      session,
      { type: "setDice", who: 0, dice: [DiceType.Omni, DiceType.Pyro] },
      1300,
    );
    expect(session.history.past.length).toBe(2);
    expect(session.state.players[0].dice).toEqual([
      DiceType.Omni,
      DiceType.Pyro,
    ]);

    const undoneOnce = undoSession(session)!;
    expect(undoneOnce.state.players[0].dice).toEqual([]);
    expect(undoneOnce.state.roundNumber).toBe(3);
    expect(undoneOnce.canRedo).toBe(true);

    const undoneTwice = undoSession(undoneOnce)!;
    expect(undoneTwice.state.roundNumber).toBe(1);
    expect(undoneTwice.canUndo).toBe(false);

    const redone = redoSession(undoneTwice)!;
    expect(redone.state.roundNumber).toBe(3);
  });

  test("fixAllSessionIssues repairs all repairable diagnostics in one atomic history entry", () => {
    const base = createDefaultGameState();
    const catalog = buildEditorCatalog(base, "zh-CN");
    const broken = produce(base, (draft) => {
      draft.phase = "initHands";
      draft.roundNumber = 99;
      draft.players[0].characters[0]!.variables.aura = 999 as Aura;
    });
    const brokenSession = createEditorSession(broken);
    expect(validateState(brokenSession.state, catalog).ok).toBe(false);

    const fixedSession = fixAllSessionIssues(brokenSession, catalog, 2000);
    expect(validateState(fixedSession.state, catalog).ok).toBe(true);
    expect(fixedSession.history.past.length).toBe(
      brokenSession.history.past.length + 1,
    );

    // Undoing fixAll reverts all repairs atomically.
    const reverted = undoSession(fixedSession)!;
    expect(validateState(reverted.state, catalog).ok).toBe(false);

    // fixAllSessionIssues is strictly idempotent at a valid fixpoint.
    expect(fixAllSessionIssues(fixedSession, catalog, 3000)).toBe(fixedSession);
  });

  test("coalesces rapid setExtensionState commands into one history step", () => {
    const initial = createDefaultGameState();
    let session = createEditorSession(initial, 10);
    session = dispatchSessionCommand(
      session,
      { type: "setExtensionState", index: 0, nextState: { v: 1 } },
      1000,
    );
    session = dispatchSessionCommand(
      session,
      { type: "setExtensionState", index: 0, nextState: { v: 2 } },
      1200,
    );
    expect(session.history.past.length).toBe(1);
    expect(session.state.extensions[0]?.state).toEqual({ v: 2 });
  });

  test("preserves history identity and redo stack on no-op commands", () => {
    const initial = createDefaultGameState();
    let session = createEditorSession(initial, 10);
    session = dispatchSessionCommand(
      session,
      { type: "setRoundNumber", roundNumber: 2 },
      1000,
    );
    session = dispatchSessionCommand(
      session,
      { type: "setRoundNumber", roundNumber: 3 },
      2500,
    );
    const undone = undoSession(session)!;
    expect(undone.canRedo).toBe(true);

    // Clear already-empty pile and move out-of-bounds are no-ops.
    const afterNoopClear = dispatchSessionCommand(
      undone,
      { type: "clearEntities", target: { kind: "collection", who: 0, area: "pile" } },
      3000,
    );
    const afterNoopMove = dispatchSessionCommand(
      afterNoopClear,
      { type: "moveCharacter", who: 0, index: 0, delta: -1 },
      3100,
    );
    expect(afterNoopClear).toBe(undone);
    expect(afterNoopMove).toBe(undone);
    expect(afterNoopMove.canRedo).toBe(true);
    expect(redoSession(afterNoopMove)?.state.roundNumber).toBe(3);
  });

  test("keeps labeled timeline in lockstep across dispatch, coalesce, undo, redo, jump, and replaceSessionState", () => {
    const initial = createDefaultGameState();
    let session = createEditorSession(initial, 10);
    expect(session.presentLabel).toEqual({ kind: "initial" });

    session = dispatchSessionCommand(
      session,
      { type: "setRoundNumber", roundNumber: 2 },
      1000,
    );
    session = dispatchSessionCommand(
      session,
      { type: "setRoundNumber", roundNumber: 3 },
      1200,
    );
    session = dispatchSessionCommand(
      session,
      { type: "swapPlayers" },
      1500,
    );
    session = replaceSessionState(
      session,
      initial,
      { kind: "reset" },
      1800,
    );

    expect(session.state).toBe(initial);
    expect(session.presentLabel).toEqual({ kind: "reset" });
    expect(session.pastLabels).toEqual([
      { kind: "initial" },
      { kind: "command", commandType: "setRoundNumber", who: undefined },
      { kind: "command", commandType: "swapPlayers", who: undefined },
    ]);

    const jumpedBack = jumpSessionHistory(session, -2)!;
    expect(jumpedBack.state.roundNumber).toBe(3);
    expect(jumpedBack.presentLabel).toEqual({
      kind: "command",
      commandType: "setRoundNumber",
      who: undefined,
    });
    expect(jumpedBack.futureLabels.length).toBe(2);

    const jumpedForward = jumpSessionHistory(jumpedBack, 2)!;
    expect(jumpedForward.state).toBe(initial);
    expect(jumpedForward.presentLabel).toEqual({ kind: "reset" });
    expect(jumpedForward.futureLabels).toEqual([]);

    // replaceSessionState with identical reference is a no-op.
    expect(replaceSessionState(jumpedForward, initial, { kind: "reset" })).toBe(
      jumpedForward,
    );
  });
});
