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

import {
  createMemo,
  createSignal,
  createStore,
  flush,
  reconcile,
  snapshot,
  type Accessor,
} from "solid-js";
import { CURRENT_VERSION, type GameState } from "@gi-tcg/core";
import { cloneGameState } from "../state/factory";
import type { MutableDraft, UpdateGameState } from "../state/types";

const MAX_HISTORY_SIZE = 50;
const COALESCE_WINDOW_MS = 500;

interface HistoryEntry {
  readonly state: GameState;
  readonly version: string;
  readonly coalesceKey?: string;
  readonly timestamp: number;
}

export interface CreateEditorHistoryOptions {
  readonly initialState: GameState;
  readonly initialVersion?: string;
  readonly now?: () => number;
  readonly onSnapshotApplied?: (nextState: GameState) => void;
}

export interface EditorHistory {
  readonly state: GameState;
  readonly snapshotVersion: Accessor<string>;
  readonly undoStackCount: Accessor<number>;
  readonly redoStackCount: Accessor<number>;
  readonly canUndo: Accessor<boolean>;
  readonly canRedo: Accessor<boolean>;
  readonly isDirty: Accessor<boolean>;
  readonly updateState: UpdateGameState;
  readonly replaceState: (nextState: GameState, version?: string) => void;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly resetToInitial: () => boolean;
  readonly snapshotState: () => GameState;
}

export function createEditorHistory(
  options: CreateEditorHistoryOptions,
): EditorHistory {
  const now = options.now ?? (() => Date.now());
  const initialVersion = options.initialVersion ?? CURRENT_VERSION;
  const initialSnapshot = cloneGameState(options.initialState);

  const [state, setState] = createStore<GameState>(
    cloneGameState(initialSnapshot),
  );
  const [snapshotVersion, setSnapshotVersion] =
    createSignal<string>(initialVersion);
  const [undoStack, setUndoStack] = createSignal<readonly HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = createSignal<readonly HistoryEntry[]>([]);
  const [cleanAtUndoDepth, setCleanAtUndoDepth] = createSignal<number | null>(
    0,
  );

  const canUndo = () => undoStack().length > 0;
  const canRedo = () => redoStack().length > 0;
  const undoStackCount = () => undoStack().length;
  const redoStackCount = () => redoStack().length;
  const isDirty = createMemo(
    () => undoStack().length !== cleanAtUndoDepth(),
  );

  const snapshotState = () => cloneGameState(snapshot(state));

  const applySnapshotToStore = (entry: {
    readonly state: GameState;
    readonly version: string;
  }) => {
    const cloned = cloneGameState(entry.state);
    setSnapshotVersion(entry.version);
    setState(reconcile(cloned));
    setState((draft) => {
      const mutable = draft as MutableDraft<GameState>;
      // Clone Maps explicitly because Solid 2.0 reconcile does not deep-clone Map values.
      mutable.players[0].roundSkillLog = new Map(
        cloned.players[0].roundSkillLog,
      );
      mutable.players[1].roundSkillLog = new Map(
        cloned.players[1].roundSkillLog,
      );
    });
    options.onSnapshotApplied?.(cloned);
  };

  const pushUndoEntry = (entry: HistoryEntry) => {
    const prevDepth = undoStack().length;
    setCleanAtUndoDepth((depth) => {
      if (depth === null || prevDepth < depth) {
        return null;
      }
      if (prevDepth + 1 > MAX_HISTORY_SIZE) {
        return depth > 0 ? depth - 1 : null;
      }
      return depth;
    });
    setUndoStack((prev) => {
      const next = [...prev, entry];
      return next.length > MAX_HISTORY_SIZE
        ? next.slice(next.length - MAX_HISTORY_SIZE)
        : next;
    });
    setRedoStack([]);
  };

  const updateState: UpdateGameState = (updater, updateOptions) => {
    const timestamp = now();
    const coalesceKey = updateOptions?.coalesceKey;
    const currentStack = undoStack();
    const topEntry = currentStack[currentStack.length - 1];
    const shouldCoalesce =
      Boolean(coalesceKey) &&
      redoStack().length === 0 &&
      typeof topEntry !== "undefined" &&
      topEntry.coalesceKey === coalesceKey &&
      timestamp - topEntry.timestamp <= COALESCE_WINDOW_MS;

    const before = shouldCoalesce ? null : snapshotState();
    const beforeVersion = snapshotVersion();
    flush(() => {
      let mutated = true;
      setState((draft) => {
        const mutable = draft as MutableDraft<GameState>;
        if (updater(mutable) === false) {
          mutated = false;
        }
      });
      if (!mutated) {
        return;
      }
      if (shouldCoalesce && topEntry) {
        setUndoStack((prev) => [
          ...prev.slice(0, -1),
          { ...topEntry, timestamp },
        ]);
        return;
      }
      if (before) {
        pushUndoEntry({
          state: before,
          version: beforeVersion,
          ...(coalesceKey ? { coalesceKey } : {}),
          timestamp,
        });
      }
    });
  };

  const replaceState = (nextState: GameState, version?: string) => {
    flush(() => {
      pushUndoEntry({
        state: snapshotState(),
        version: snapshotVersion(),
        timestamp: now(),
      });
      applySnapshotToStore({
        state: nextState,
        version: version ?? snapshotVersion(),
      });
    });
  };

  const undo = () => {
    const stack = undoStack();
    if (stack.length === 0) {
      return false;
    }
    const previous = stack[stack.length - 1];
    flush(() => {
      setRedoStack((prev) => [
        ...prev.slice(-(MAX_HISTORY_SIZE - 1)),
        {
          state: snapshotState(),
          version: snapshotVersion(),
          timestamp: now(),
        },
      ]);
      setUndoStack(stack.slice(0, -1));
      applySnapshotToStore(previous);
    });
    return true;
  };

  const redo = () => {
    const stack = redoStack();
    if (stack.length === 0) {
      return false;
    }
    const next = stack[stack.length - 1];
    flush(() => {
      setUndoStack((prev) => [
        ...prev.slice(-(MAX_HISTORY_SIZE - 1)),
        {
          state: snapshotState(),
          version: snapshotVersion(),
          timestamp: now(),
        },
      ]);
      setRedoStack(stack.slice(0, -1));
      applySnapshotToStore(next);
    });
    return true;
  };

  const resetToInitial = () => {
    if (!isDirty()) {
      return false;
    }
    replaceState(initialSnapshot, initialVersion);
    flush(() => {
      setCleanAtUndoDepth(undoStack().length);
    });
    return true;
  };

  return {
    state,
    snapshotVersion,
    undoStackCount,
    redoStackCount,
    canUndo,
    canRedo,
    isDirty,
    updateState,
    replaceState,
    undo,
    redo,
    resetToInitial,
    snapshotState,
  };
}
