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
  jumpHistory,
  redoHistory,
  undoHistory,
  type EditorHistory,
} from "./history";
import type { EditorCatalog, PlayerIndex } from "./types";
import { validateState } from "./validator";

const DEFAULT_HISTORY_LIMIT = 50;
const MAX_REPAIR_PASSES = 4;

/** Human-meaningful tag stored alongside each undo/redo snapshot in {@link EditorSession}. */
export type SessionHistoryLabel =
  | { readonly kind: "initial" }
  | {
      readonly kind: "command";
      readonly commandType: EditorCommand["type"];
      readonly who?: PlayerIndex;
    }
  | { readonly kind: "batch"; readonly count: number }
  | { readonly kind: "fixAll" }
  | { readonly kind: "reset" }
  | { readonly kind: "importSnapshot" };

/**
 * Immutable editing session bundling the current {@link GameState} snapshot with
 * its undo/redo zipper {@link EditorHistory} and synchronized action labels.
 */
export interface EditorSession {
  readonly state: GameState;
  readonly history: EditorHistory<GameState>;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly pastLabels: readonly SessionHistoryLabel[];
  readonly presentLabel: SessionHistoryLabel;
  readonly futureLabels: readonly SessionHistoryLabel[];
}

function fromParts(
  history: EditorHistory<GameState>,
  pastLabels: readonly SessionHistoryLabel[],
  presentLabel: SessionHistoryLabel,
  futureLabels: readonly SessionHistoryLabel[],
): EditorSession {
  return {
    state: history.present,
    history,
    canUndo: canUndoHistory(history),
    canRedo: canRedoHistory(history),
    pastLabels,
    presentLabel,
    futureLabels,
  };
}

function extractCommandWho(command: EditorCommand): PlayerIndex | undefined {
  if ("who" in command && (command.who === 0 || command.who === 1)) {
    return command.who;
  }
  if ("target" in command && "who" in command.target) {
    return command.target.who;
  }
  if ("to" in command && "who" in command.to) {
    return command.to.who;
  }
  return undefined;
}

function labelForCommands(
  commands: readonly EditorCommand[],
): SessionHistoryLabel {
  if (commands.length === 1) {
    const command = commands[0];
    return {
      kind: "command",
      commandType: command.type,
      who: extractCommandWho(command),
    };
  }
  return { kind: "batch", count: commands.length };
}

function commitWithLabel(
  session: EditorSession,
  nextState: GameState,
  label: SessionHistoryLabel,
  coalesceKey: string | null,
  now?: number,
): EditorSession {
  if (Object.is(nextState, session.state)) {
    return session;
  }
  const nextHistory = commitHistory(session.history, nextState, {
    coalesceKey,
    now,
  });
  // `commitHistory` reuses the exact `history.past` reference only when coalescing.
  if (nextHistory.past === session.history.past) {
    return fromParts(nextHistory, session.pastLabels, label, []);
  }
  return fromParts(
    nextHistory,
    [...session.pastLabels, session.presentLabel].slice(-nextHistory.limit),
    label,
    [],
  );
}

/** Create a new headless editing session seeded with `initialState`. */
export function createEditorSession(
  initialState: GameState,
  historyLimit = DEFAULT_HISTORY_LIMIT,
): EditorSession {
  return fromParts(
    createEditorHistory(initialState, historyLimit),
    [],
    { kind: "initial" },
    [],
  );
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
  return commitWithLabel(
    session,
    nextState,
    labelForCommands(commands),
    coalesceKey,
    now,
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

/** Commit an externally constructed state snapshot (e.g. reset or JSON import) as an undoable step. */
export function replaceSessionState(
  session: EditorSession,
  nextState: GameState,
  label: SessionHistoryLabel,
  now?: number,
): EditorSession {
  return commitWithLabel(session, nextState, label, null, now);
}

/** Step back one snapshot in `session`, returning `null` if undo history is empty. */
export function undoSession(session: EditorSession): EditorSession | null {
  const next = undoHistory(session.history);
  if (!next) {
    return null;
  }
  const previousLabel =
    session.pastLabels[session.pastLabels.length - 1] ??
    ({ kind: "initial" } as const);
  return fromParts(
    next,
    session.pastLabels.slice(0, -1),
    previousLabel,
    [...session.futureLabels, session.presentLabel].slice(-next.limit),
  );
}

/** Step forward one snapshot in `session`, returning `null` if redo history is empty. */
export function redoSession(session: EditorSession): EditorSession | null {
  const next = redoHistory(session.history);
  if (!next) {
    return null;
  }
  const nextLabel =
    session.futureLabels[session.futureLabels.length - 1] ??
    ({ kind: "initial" } as const);
  return fromParts(
    next,
    [...session.pastLabels, session.presentLabel].slice(-next.limit),
    nextLabel,
    session.futureLabels.slice(0, -1),
  );
}

/** Jump backward (`offset < 0`) or forward (`offset > 0`) in history, returning `null` if invalid. */
export function jumpSessionHistory(
  session: EditorSession,
  offset: number,
): EditorSession | null {
  const next = jumpHistory(session.history, offset);
  if (!next) {
    return null;
  }
  if (offset < 0) {
    const splitIndex = session.pastLabels.length + offset;
    const targetLabel = session.pastLabels[splitIndex];
    const movedLabels = session.pastLabels.slice(splitIndex + 1).toReversed();
    return fromParts(
      next,
      session.pastLabels.slice(0, splitIndex),
      targetLabel,
      [...session.futureLabels, session.presentLabel, ...movedLabels].slice(
        -next.limit,
      ),
    );
  }
  const splitIndex = session.futureLabels.length - offset;
  const targetLabel = session.futureLabels[splitIndex];
  const movedLabels = session.futureLabels.slice(splitIndex + 1).toReversed();
  return fromParts(
    next,
    [...session.pastLabels, session.presentLabel, ...movedLabels].slice(
      -next.limit,
    ),
    targetLabel,
    session.futureLabels.slice(0, splitIndex),
  );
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
  return commitWithLabel(session, cursor, { kind: "fixAll" }, null, now);
}
