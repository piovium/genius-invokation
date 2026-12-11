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

import { onSettled } from "solid-js";
import type { EditorSection, PlayerIndex } from "../state/types";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export interface CreateEditorShortcutsOptions {
  readonly hasOpenModals: () => boolean;
  readonly getContextPlayer: () => PlayerIndex;
  readonly onSubmit: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onSelectSection: (section: EditorSection) => void;
  readonly onOpenShortcutsHelp: () => void;
}

export function attachEditorShortcuts(options: CreateEditorShortcutsOptions) {
  onSettled(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) {
        return;
      }
      const openDialog = document.querySelector("dialog[open]");
      const allowModalUndo =
        openDialog instanceof HTMLDialogElement &&
        openDialog.dataset.allowUndo === "true";

      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && !event.altKey) {
        if (options.hasOpenModals() || openDialog) {
          if (
            allowModalUndo &&
            !isEditableTarget(event.target) &&
            (key === "z" || key === "y")
          ) {
            if (key === "z" && !event.shiftKey) {
              event.preventDefault();
              options.onUndo();
            } else if (
              (key === "z" && event.shiftKey) ||
              (key === "y" && !event.shiftKey)
            ) {
              event.preventDefault();
              options.onRedo();
            }
          }
          return;
        }
        if (key === "s" && !event.shiftKey) {
          event.preventDefault();
          options.onSubmit();
          return;
        }
        if (isEditableTarget(event.target)) {
          return;
        }
        if (key === "z" && !event.shiftKey) {
          event.preventDefault();
          options.onUndo();
        } else if (
          (key === "z" && event.shiftKey) ||
          (key === "y" && !event.shiftKey)
        ) {
          event.preventDefault();
          options.onRedo();
        }
        return;
      }

      if (
        options.hasOpenModals() ||
        openDialog ||
        isEditableTarget(event.target) ||
        event.altKey
      ) {
        return;
      }

      if (event.key === "?") {
        event.preventDefault();
        options.onOpenShortcutsHelp();
      } else if (key === "g" && !event.shiftKey) {
        event.preventDefault();
        options.onSelectSection({ kind: "global" });
      } else if (key === "d" && !event.shiftKey) {
        event.preventDefault();
        options.onSelectSection({ kind: "dice", who: options.getContextPlayer() });
      } else if (key === "h" && !event.shiftKey) {
        event.preventDefault();
        options.onSelectSection({
          kind: "hands",
          who: options.getContextPlayer(),
        });
      } else if (key === "p" && !event.shiftKey) {
        event.preventDefault();
        options.onSelectSection({ kind: "pile", who: options.getContextPlayer() });
      } else if (!event.shiftKey && event.key >= "1" && event.key <= "6") {
        event.preventDefault();
        const slotNum = Number(event.key) - 1;
        options.onSelectSection({
          kind: "character",
          who: slotNum < 3 ? 0 : 1,
          characterIndex: slotNum % 3,
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  });
}
