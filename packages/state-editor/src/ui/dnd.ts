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

import { createEffect, createSignal, type Accessor } from "solid-js";
import type { EditorDragItem } from "../state/types";

export function isRelatedTargetInside(event: DragEvent): boolean {
  return (
    event.currentTarget instanceof Node &&
    event.relatedTarget instanceof Node &&
    event.currentTarget.contains(event.relatedTarget)
  );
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

  const canDrop = () => {
    const active = options.dragItem();
    return Boolean(active && options.canAccept(active));
  };

  return {
    canDrop,
    isOver,
    dropClass: () =>
      isOver() && canDrop()
        ? "gi-drop-over"
        : canDrop()
          ? "gi-drop-valid"
          : "",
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
      options.setDragItem(null);
      options.onDrop(active);
    },
  };
}
