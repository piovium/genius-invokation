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

import type { GameState } from "@gi-tcg/core";
import {
  executeEditorCommands,
  getCommandCoalesceKey,
  type EditorCommand,
} from "./commands";
import {
  canRedoHistory,
  canUndoHistory,
  commitHistory,
  createEditorHistory,
  redoHistory,
  undoHistory,
  type EditorHistory,
} from "./history";
import type { EditorCatalog } from "./types";
import { validateState } from "./validator";

const DEFAULT_HISTORY_LIMIT = 50;
const MAX_REPAIR_PASSES = 4;

/**
 * Immutable editing session bundling the current {@link GameState} snapshot with
 * its undo/redo zipper {@link EditorHistory}.
 */
export interface EditorSession {
  readonly state: GameState;
  readonly history: EditorHistory<GameState>;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

function fromHistory(history: EditorHistory<GameState>): EditorSession {
  return {
    state: history.present,
    history,
    canUndo: canUndoHistory(history),
    canRedo: canRedoHistory(history),
  };
}

/** Create a new headless editing session seeded with `initialState`. */
export function createEditorSession(
  initialState: GameState,
  historyLimit = DEFAULT_HISTORY_LIMIT,
): EditorSession {
  return fromHistory(createEditorHistory(initialState, historyLimit));
}

/** Commit one atomic batch of commands to `session` via Immer structural sharing. */
export function commitSessionCommands(
  session: EditorSession,
  commands: readonly EditorCommand[],
  coalesceKey: string | null = null,
  now?: number,
): EditorSession {
  if (commands.length === 0) {
    return session;
  }
  const nextState = executeEditorCommands(session.state, commands);
  if (Object.is(nextState, session.state)) {
    return session;
  }
  return fromHistory(
    commitHistory(session.history, nextState, { coalesceKey, now }),
  );
}

/** Dispatch a single {@link EditorCommand} using its automatic coalesce key. */
export function dispatchSessionCommand(
  session: EditorSession,
  command: EditorCommand,
  now?: number,
): EditorSession {
  return commitSessionCommands(
    session,
    [command],
    getCommandCoalesceKey(command),
    now,
  );
}

/** Step back one snapshot in `session`, returning `null` if undo history is empty. */
export function undoSession(session: EditorSession): EditorSession | null {
  const next = undoHistory(session.history);
  return next ? fromHistory(next) : null;
}

/** Step forward one snapshot in `session`, returning `null` if redo history is empty. */
export function redoSession(session: EditorSession): EditorSession | null {
  const next = redoHistory(session.history);
  return next ? fromHistory(next) : null;
}

/** Apply all repairable validation diagnostics to a fixpoint in one atomic history entry. */
export function fixAllSessionIssues(
  session: EditorSession,
  catalog: EditorCatalog,
  now?: number,
): EditorSession {
  let cursor = session.state;
  for (let pass = 0; pass < MAX_REPAIR_PASSES; pass += 1) {
    const result = validateState(cursor, catalog);
    if (result.ok) {
      break;
    }
    const repairs = result.errors
      .map((issue) => issue.repair)
      .filter(
        (repair): repair is EditorCommand => typeof repair !== "undefined",
      );
    if (repairs.length === 0) {
      break;
    }
    const next = executeEditorCommands(cursor, repairs);
    if (Object.is(next, cursor)) {
      break;
    }
    cursor = next;
  }
  if (Object.is(cursor, session.state)) {
    return session;
  }
  return fromHistory(
    commitHistory(session.history, cursor, { coalesceKey: null, now }),
  );
}
