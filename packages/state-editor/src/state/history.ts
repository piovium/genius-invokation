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

const DEFAULT_COALESCE_WINDOW_MS = 800;

export interface EditorHistory<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  readonly limit: number;
  readonly lastCoalesceKey: string | null;
  readonly lastCommitAt: number | null;
}

export interface CommitHistoryOptions {
  readonly coalesceKey?: string | null;
  readonly now?: number;
  readonly windowMs?: number;
}

export function createEditorHistory<T>(
  initial: T,
  limit = 50,
): EditorHistory<T> {
  return {
    past: [],
    present: initial,
    future: [],
    limit: Math.max(1, limit),
    lastCoalesceKey: null,
    lastCommitAt: null,
  };
}

export function canUndoHistory<T>(history: EditorHistory<T>): boolean {
  return history.past.length > 0;
}

export function canRedoHistory<T>(history: EditorHistory<T>): boolean {
  return history.future.length > 0;
}

export function commitHistory<T>(
  history: EditorHistory<T>,
  next: NoInfer<T>,
  options?: CommitHistoryOptions,
): EditorHistory<T> {
  if (Object.is(next, history.present)) {
    return history;
  }
  const coalesceKey = options?.coalesceKey ?? null;
  const now = options?.now;
  const windowMs = options?.windowMs ?? DEFAULT_COALESCE_WINDOW_MS;

  const canCoalesce =
    coalesceKey !== null &&
    coalesceKey === history.lastCoalesceKey &&
    history.past.length > 0 &&
    typeof now !== "undefined" &&
    history.lastCommitAt !== null &&
    now >= history.lastCommitAt &&
    now - history.lastCommitAt <= windowMs;

  if (canCoalesce) {
    return {
      past: history.past,
      present: next,
      future: [],
      limit: history.limit,
      lastCoalesceKey: coalesceKey,
      lastCommitAt: now,
    };
  }

  return {
    past: [...history.past, history.present].slice(-history.limit),
    present: next,
    future: [],
    limit: history.limit,
    lastCoalesceKey: coalesceKey,
    lastCommitAt: now ?? null,
  };
}

export function undoHistory<T>(
  history: EditorHistory<T>,
): EditorHistory<T> | null {
  if (history.past.length === 0) {
    return null;
  }
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [...history.future, history.present].slice(-history.limit),
    limit: history.limit,
    lastCoalesceKey: null,
    lastCommitAt: null,
  };
}

export function redoHistory<T>(
  history: EditorHistory<T>,
): EditorHistory<T> | null {
  if (history.future.length === 0) {
    return null;
  }
  const next = history.future[history.future.length - 1];
  return {
    past: [...history.past, history.present].slice(-history.limit),
    present: next,
    future: history.future.slice(0, -1),
    limit: history.limit,
    lastCoalesceKey: null,
    lastCommitAt: null,
  };
}

/**
 * Jump backward (`offset < 0`) or forward (`offset > 0`) by `|offset|` steps
 * in the temporal zipper, returning `null` if `offset === 0` or out of bounds.
 */
export function jumpHistory<T>(
  history: EditorHistory<T>,
  offset: number,
): EditorHistory<T> | null {
  if (!Number.isInteger(offset) || offset === 0) {
    return null;
  }
  if (offset < 0) {
    const steps = -offset;
    if (steps > history.past.length) {
      return null;
    }
    const splitIndex = history.past.length - steps;
    const target = history.past[splitIndex];
    const moved = history.past.slice(splitIndex + 1).toReversed();
    return {
      past: history.past.slice(0, splitIndex),
      present: target,
      future: [...history.future, history.present, ...moved].slice(
        -history.limit,
      ),
      limit: history.limit,
      lastCoalesceKey: null,
      lastCommitAt: null,
    };
  }
  if (offset > history.future.length) {
    return null;
  }
  const splitIndex = history.future.length - offset;
  const target = history.future[splitIndex];
  const moved = history.future.slice(splitIndex + 1).toReversed();
  return {
    past: [...history.past, history.present, ...moved].slice(-history.limit),
    present: target,
    future: history.future.slice(0, splitIndex),
    limit: history.limit,
    lastCoalesceKey: null,
    lastCommitAt: null,
  };
}
