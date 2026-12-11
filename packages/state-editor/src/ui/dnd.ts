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

import { createEffect, createMemo, createSignal, type Accessor } from "solid-js";
import type { EditorDragItem } from "../state/types";

export function isRelatedTargetInside(event: DragEvent): boolean {
  return (
    event.currentTarget instanceof Node &&
    event.relatedTarget instanceof Node &&
    event.currentTarget.contains(event.relatedTarget)
  );
}

export function isNoDragTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(
      target.closest(
        "[data-no-drag], button, input, select, textarea, a, [role='menuitem']",
      ),
    )
  );
}

export function computeInsertIndex(
  fromIndex: number,
  targetIndex: number,
  position: "before" | "after",
  sameList: boolean,
): number {
  const raw = position === "before" ? targetIndex : targetIndex + 1;
  return sameList && fromIndex < raw ? raw - 1 : raw;
}

export function computeDropPositionFromRect(
  rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  clientX: number,
  clientY: number,
  axis: "horizontal" | "vertical" = "horizontal",
): "before" | "after" {
  if (axis === "vertical") {
    return clientY < rect.top + rect.height / 2 ? "before" : "after";
  }
  return clientX < rect.left + rect.width / 2 ? "before" : "after";
}

const BOARD_SIZE_VARS = [
  "--gi-char-card-w",
  "--gi-zone-slot-max-w",
  "--gi-hand-card-w",
  "--gi-pile-card-w",
  "--gi-status-icon-size",
  "--gi-dice-icon-size",
  "--gi-aura-icon-size",
  "--gi-char-entity-icon-size",
] as const;

const GHOST_STRIP_CLASSES = [
  "gi-pile-top-stack",
  "gi-dragging",
  "gi-drop-valid",
  "gi-drop-over",
  "gi-drop-before",
  "gi-drop-after",
  "gi-drop-insert-before",
  "gi-drop-insert-after",
  "gi-char-active-self",
  "gi-char-active-opp",
] as const;

export function applyDragImage(
  event: DragEvent,
  sourceEl: HTMLElement | null,
): void {
  if (!event.dataTransfer || !sourceEl) {
    return;
  }
  const rect = sourceEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return;
  }

  const host = document.createElement("div");
  host.className = "gi-state-editor gi-drag-ghost-host";
  const editorTheme =
    sourceEl.closest<HTMLElement>(".gi-state-editor")?.dataset.theme;
  if (editorTheme) {
    host.dataset.theme = editorTheme;
  }
  const computed = getComputedStyle(sourceEl);
  BOARD_SIZE_VARS.forEach((varName) => {
    const val = computed.getPropertyValue(varName).trim();
    if (val) {
      host.style.setProperty(varName, val);
    }
  });

  const ghost = sourceEl.cloneNode(true) as HTMLElement;
  ghost
    .querySelectorAll(".gi-row-hover-actions, .gi-row-menu-btn, .gi-pile-draw-btn")
    .forEach((node) => node.remove());
  ghost.classList.remove(...GHOST_STRIP_CLASSES);
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.margin = "0";
  ghost.style.transform = "none";
  ghost.style.boxShadow = "none";
  ghost.style.transition = "none";
  ghost.style.opacity = "1";
  ghost.style.pointerEvents = "none";

  host.appendChild(ghost);
  document.body.appendChild(host);
  event.dataTransfer.setDragImage(ghost, rect.width / 2, rect.height / 2);
  requestAnimationFrame(() => host.remove());
}

export function createZoneDropHandlers(options: {
  readonly dragItem: Accessor<EditorDragItem | null>;
  readonly setDragItem: (item: EditorDragItem | null) => void;
  readonly canAccept: (item: EditorDragItem) => boolean;
  readonly onDrop: (item: EditorDragItem) => void;
}) {
  const [isOver, setIsOver] = createSignal(false);

  createEffect(options.dragItem, (active) => {
    if (!active) {
      setIsOver(false);
    }
  });

  const canDrop = createMemo(() => {
    const active = options.dragItem();
    return Boolean(active && options.canAccept(active));
  });

  return {
    canDrop,
    isOver,
    dropClass: () => {
      const valid = canDrop();
      if (isOver() && valid) {
        return "gi-drop-over";
      }
      return valid ? "gi-drop-valid" : "";
    },
    onDragEnter: (event: DragEvent) => {
      if (!canDrop()) {
        return;
      }
      event.preventDefault();
      setIsOver(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!canDrop()) {
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
      setIsOver(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (isRelatedTargetInside(event)) {
        return;
      }
      setIsOver(false);
    },
    onDrop: (event: DragEvent) => {
      setIsOver(false);
      const active = options.dragItem();
      if (!active || !options.canAccept(active)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      options.setDragItem(null);
      options.onDrop(active);
    },
  };
}

export function createInsertDropHandlers(options: {
  readonly axis?: "horizontal" | "vertical";
  readonly dragItem: Accessor<EditorDragItem | null>;
  readonly setDragItem: (item: EditorDragItem | null) => void;
  readonly canAccept: (item: EditorDragItem) => boolean;
  readonly onDrop: (
    item: EditorDragItem,
    position: "before" | "after",
  ) => void;
}) {
  const [dropPosition, setDropPosition] = createSignal<
    "before" | "after" | null
  >(null);
  let cachedRect: DOMRect | null = null;

  createEffect(options.dragItem, (active) => {
    if (!active) {
      cachedRect = null;
      setDropPosition(null);
    }
  });

  const canDrop = createMemo(() => {
    const active = options.dragItem();
    return Boolean(active && options.canAccept(active));
  });

  const computePosition = (event: DragEvent): "before" | "after" => {
    const rect =
      cachedRect ??
      (event.currentTarget as HTMLElement).getBoundingClientRect();
    return computeDropPositionFromRect(
      rect,
      event.clientX,
      event.clientY,
      options.axis ?? "horizontal",
    );
  };

  return {
    canDrop,
    dropPosition,
    insertClass: () => {
      const pos = dropPosition();
      if (!pos) {
        return "";
      }
      if (options.axis === "vertical") {
        return pos === "before" ? "gi-drop-before" : "gi-drop-after";
      }
      return pos === "before"
        ? "gi-drop-insert-before"
        : "gi-drop-insert-after";
    },
    onDragEnter: (event: DragEvent) => {
      if (!canDrop()) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      cachedRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    },
    onDragOver: (event: DragEvent) => {
      if (!canDrop()) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
      setDropPosition(computePosition(event));
    },
    onDragLeave: (event: DragEvent) => {
      if (isRelatedTargetInside(event)) {
        return;
      }
      cachedRect = null;
      setDropPosition(null);
    },
    onDrop: (event: DragEvent) => {
      const position = computePosition(event);
      cachedRect = null;
      setDropPosition(null);
      const active = options.dragItem();
      if (!active || !options.canAccept(active)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      options.setDragItem(null);
      options.onDrop(active, position);
    },
  };
}
