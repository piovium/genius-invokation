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

export interface EditorHistory<T> {
  readonly past: readonly T[];
  readonly future: readonly T[];
  readonly limit: number;
}

export function createEditorHistory<T>(limit = 50): EditorHistory<T> {
  return {
    past: [],
    future: [],
    limit: Math.max(1, limit),
  };
}

export function pushHistory<T>(
  history: EditorHistory<T>,
  snapshotValue: T,
): EditorHistory<T> {
  return {
    past: [...history.past.slice(-(history.limit - 1)), snapshotValue],
    future: [],
    limit: history.limit,
  };
}

export function undoHistory<T>(
  history: EditorHistory<T>,
  current: T,
): { readonly history: EditorHistory<T>; readonly state: T } | null {
  if (history.past.length === 0) {
    return null;
  }
  const previous = history.past[history.past.length - 1];
  return {
    state: previous,
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future.slice(-(history.limit - 1)), current],
      limit: history.limit,
    },
  };
}

export function redoHistory<T>(
  history: EditorHistory<T>,
  current: T,
): { readonly history: EditorHistory<T>; readonly state: T } | null {
  if (history.future.length === 0) {
    return null;
  }
  const next = history.future[history.future.length - 1];
  return {
    state: next,
    history: {
      past: [...history.past.slice(-(history.limit - 1)), current],
      future: history.future.slice(0, -1),
      limit: history.limit,
    },
  };
}
