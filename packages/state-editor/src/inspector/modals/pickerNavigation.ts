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

function measureGridColumnCount(container: HTMLElement | undefined): number {
  if (!container) {
    return 1;
  }
  const items = Array.from(
    container.querySelectorAll<HTMLElement>("[data-picker-index]"),
  );
  if (items.length <= 1) {
    return 1;
  }
  const firstTop = items[0].offsetTop;
  return Math.max(
    1,
    items.filter((item) => item.offsetTop === firstTop).length,
  );
}

/** Pure 2D grid index movement helper shared across pickers and tests. */
export function moveGridIndex(
  current: number,
  cols: number,
  total: number,
  key: string,
  allowHorizontal: boolean,
): number | null {
  if (total <= 0) {
    return null;
  }
  const safeCols = Math.max(1, cols);
  if (key === "ArrowRight" && allowHorizontal) {
    return (current + 1) % total;
  }
  if (key === "ArrowLeft" && allowHorizontal) {
    return (current - 1 + total) % total;
  }
  if (key !== "ArrowDown" && key !== "ArrowUp") {
    return null;
  }
  if (key === "ArrowDown") {
    if (current + safeCols < total) {
      return current + safeCols;
    }
    const lastRow = Math.floor((total - 1) / safeCols);
    if (Math.floor(current / safeCols) < lastRow) {
      return total - 1;
    }
    return current % safeCols;
  }
  if (current - safeCols >= 0) {
    return current - safeCols;
  }
  const lastRowStart = Math.floor((total - 1) / safeCols) * safeCols;
  const candidate = lastRowStart + (current % safeCols);
  return candidate < total ? candidate : Math.max(0, candidate - safeCols);
}

/** Resolves the next highlighted item index for 2D grid arrow-key navigation. */
export function resolveGridArrowIndex(options: {
  readonly container: HTMLElement | undefined;
  readonly current: number;
  readonly key: string;
  readonly total: number;
  readonly allowHorizontal: boolean;
}): number | null {
  return moveGridIndex(
    options.current,
    measureGridColumnCount(options.container),
    options.total,
    options.key,
    options.allowHorizontal,
  );
}

export function createPickerGridNavigation(options: {
  readonly itemCount: Accessor<number>;
  readonly filterKey: Accessor<unknown>;
  readonly allowHorizontal: Accessor<boolean>;
}) {
  let gridContainerRef: HTMLDivElement | undefined;
  const [highlightedIndex, setHighlightedIndex] = createSignal(0);
  let highlightFromKeyboard = false;

  createEffect(options.filterKey, () => {
    setHighlightedIndex(0);
    if (gridContainerRef) {
      gridContainerRef.scrollTop = 0;
    }
  });

  createEffect(options.itemCount, (len) => {
    if (len === 0) {
      setHighlightedIndex(0);
    } else if (highlightedIndex() >= len) {
      setHighlightedIndex(len - 1);
    }
  });

  createEffect(highlightedIndex, (idx) => {
    if (!highlightFromKeyboard) {
      return;
    }
    highlightFromKeyboard = false;
    const el = gridContainerRef?.querySelector(`[data-picker-index="${idx}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: "nearest" });
    }
  });

  const handleKeyDown = (event: KeyboardEvent) => {
    const next = resolveGridArrowIndex({
      container: gridContainerRef,
      current: highlightedIndex(),
      key: event.key,
      total: options.itemCount(),
      allowHorizontal: options.allowHorizontal(),
    });
    if (next !== null) {
      event.preventDefault();
      highlightFromKeyboard = true;
      setHighlightedIndex(next);
    }
  };

  return {
    highlightedIndex,
    setGridRef: (el: HTMLDivElement) => {
      gridContainerRef = el;
    },
    onItemHover: (index: number) => {
      highlightFromKeyboard = false;
      setHighlightedIndex(index);
    },
    handleKeyDown,
  };
}
