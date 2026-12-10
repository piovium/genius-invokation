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

import { createContext, useContext, type Accessor } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { GameState } from "@gi-tcg/core";
import type { Locale, Translator } from "./i18n";
import type { DispatchEditorCommand, EditorCommand } from "./state/commands";
import type {
  EditorCatalog,
  EditorDragItem,
  EditorSection,
  EditorThemeMode,
  ValidationIssue,
} from "./state/types";

export interface StateEditorContextValue {
  readonly gameState: Accessor<GameState>;
  readonly dispatch: DispatchEditorCommand;
  readonly dispatchBatch: (commands: readonly EditorCommand[]) => void;
  readonly catalog: Accessor<EditorCatalog>;
  readonly selectedSection: Accessor<EditorSection>;
  readonly setSelectedSection: (section: EditorSection) => void;
  readonly dragItem: Accessor<EditorDragItem | null>;
  readonly setDragItem: (item: EditorDragItem | null) => void;
  readonly openModal: (modalCode: () => JSX.Element) => void;
  readonly theme: Accessor<EditorThemeMode>;
  readonly setTheme: (theme: EditorThemeMode) => void;
  readonly locale: Accessor<Locale>;
  readonly setLocale: (locale: Locale) => void;
  readonly t: Translator;
  readonly canUndo: Accessor<boolean>;
  readonly canRedo: Accessor<boolean>;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly issues: Accessor<readonly ValidationIssue[]>;
  readonly isDirty: Accessor<boolean>;
  readonly notify: (
    message: string,
    options?: { readonly undoable?: boolean },
  ) => void;
  readonly resetToInitial: () => void;
  readonly loadSnapshotState: (nextState: GameState) => void;
  readonly openSnapshotModal: (initialTab?: "export" | "import") => void;
  readonly refreshFormValidity: () => void;
}

export const StateEditorContext = createContext<StateEditorContextValue>();

export function useStateEditorContext(): StateEditorContextValue {
  const ctx = useContext(StateEditorContext);
  if (!ctx) {
    throw new Error("useStateEditorContext must be used inside GameStateEditor");
  }
  return ctx;
}
