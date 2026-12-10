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
  return target instanceof Element && Boolean(target.closest("[data-no-drag]"));
}

export function applyCardDragImage(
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
  const ghost = sourceEl.cloneNode(true) as HTMLElement;
  ghost.style.position = "fixed";
  ghost.style.top = "-9999px";
  ghost.style.left = "-9999px";
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.margin = "0";
  ghost.style.pointerEvents = "none";
  ghost.style.transform = "rotate(2deg) scale(1.03)";
  ghost.style.boxShadow = "0 14px 30px rgba(0, 0, 0, 0.32)";
  ghost.style.opacity = "0.96";
  ghost.style.zIndex = "9999";
  document.body.appendChild(ghost);
  event.dataTransfer.setDragImage(ghost, rect.width / 2, rect.height / 2);
  requestAnimationFrame(() => ghost.remove());
}

export function createZoneDropHandlers(options: {
  readonly dragItem: Accessor<EditorDragItem | null>;
  readonly setDragItem: (item: EditorDragItem | null) => void;
  readonly canAccept: (item: EditorDragItem) => boolean;
  readonly onDrop: (item: EditorDragItem) => void;
}) {
  const [isOver, setIsOver] = createSignal(false);
  let dragDepth = 0;

  createEffect(options.dragItem, (active) => {
    if (!active) {
      dragDepth = 0;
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
      return isOver() && valid
        ? "gi-drop-over"
        : valid
          ? "gi-drop-valid"
          : "";
    },
    onDragEnter: (event: DragEvent) => {
      if (!canDrop()) {
        return;
      }
      event.preventDefault();
      dragDepth += 1;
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
      if (!isOver()) {
        setIsOver(true);
      }
    },
    onDragLeave: (event: DragEvent) => {
      if (isRelatedTargetInside(event)) {
        return;
      }
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        setIsOver(false);
      }
    },
    onDrop: (event: DragEvent) => {
      dragDepth = 0;
      setIsOver(false);
      const active = options.dragItem();
      if (!active || !options.canAccept(active)) {
        return;
      }
      event.preventDefault();
      options.setDragItem(null);
      options.onDrop(active);
    },
  };
}

export function createInlineReorderHandlers(options: {
  readonly dragItem: Accessor<EditorDragItem | null>;
  readonly setDragItem: (item: EditorDragItem | null) => void;
  readonly canAccept: (item: EditorDragItem) => boolean;
  readonly onDrop: (item: EditorDragItem, position: "before" | "after") => void;
  readonly axis?: "horizontal" | "vertical";
}) {
  const [dropPosition, setDropPosition] = createSignal<"before" | "after" | null>(
    null,
  );
  let dragDepth = 0;

  createEffect(options.dragItem, (active) => {
    if (!active) {
      dragDepth = 0;
      setDropPosition(null);
    }
  });

  const canDrop = createMemo(() => {
    const active = options.dragItem();
    return Boolean(active && options.canAccept(active));
  });

  const computePosition = (event: DragEvent): "before" | "after" => {
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    if (options.axis === "vertical") {
      return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    }
    return event.clientX < rect.left + rect.width / 2 ? "before" : "after";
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
      dragDepth += 1;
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
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        setDropPosition(null);
      }
    },
    onDrop: (event: DragEvent) => {
      dragDepth = 0;
      setDropPosition(null);
      const active = options.dragItem();
      if (!active || !options.canAccept(active)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const position = computePosition(event);
      options.setDragItem(null);
      options.onDrop(active, position);
    },
  };
}
