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
import { createTranslator, type Locale, type Translator } from "./i18n";
import type {
  EditorCatalog,
  EditorDragItem,
  EditorSection,
  UpdateGameState,
} from "./state/types";

export interface SelectSectionOptions {
  readonly openInspector?: boolean;
}

export interface StateEditorContextValue {
  readonly gameState: Accessor<GameState>;
  readonly updateState: UpdateGameState;
  readonly replaceState: (nextState: GameState, version?: string) => void;
  readonly snapshotVersion: Accessor<string>;
  readonly catalog: Accessor<EditorCatalog>;
  readonly selectedSection: Accessor<EditorSection>;
  readonly selectSection: (
    section: EditorSection,
    options?: SelectSectionOptions,
  ) => void;
  readonly dragItem: Accessor<EditorDragItem | null>;
  readonly setDragItem: (item: EditorDragItem | null) => void;
  readonly openModal: (modalCode: () => JSX.Element) => void;
  readonly locale: Accessor<Locale>;
  readonly setLocale: (locale: Locale) => void;
  readonly t: Translator;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly canUndo: Accessor<boolean>;
  readonly canRedo: Accessor<boolean>;
  readonly isDirty: Accessor<boolean>;
  readonly resetToInitial: () => void;
  readonly notify: (
    message: string,
    options?: { readonly undoable?: boolean },
  ) => void;
  readonly shareUrlBuilder?: (token: string) => string;
  readonly copyShareLink?: () => Promise<void>;
}

export const StateEditorContext = createContext<StateEditorContextValue>();

const fallbackTranslator = createTranslator("zh-CN");

export function useStateEditorContext(): StateEditorContextValue {
  const ctx = useContext(StateEditorContext);
  if (!ctx) {
    throw new Error("useStateEditorContext must be used inside GameStateEditor");
  }
  return ctx;
}

export function useEditorTranslator(): Translator {
  return useContext(StateEditorContext)?.t ?? fallbackTranslator;
}
