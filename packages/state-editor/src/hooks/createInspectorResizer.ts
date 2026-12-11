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

import { createSignal } from "solid-js";
import { makePersisted } from "@solid-primitives/storage";

const INSPECTOR_WIDTH_STORAGE_KEY = "gi-tcg-state-editor-inspector-width";
const MIN_INSPECTOR_WIDTH = 320;
const FALLBACK_MAX_INSPECTOR_WIDTH = 840;

function parseStoredWidth(raw: string): number | null {
  if (!raw) {
    return null;
  }
  const num = Number(raw);
  return Number.isFinite(num) && num >= MIN_INSPECTOR_WIDTH
    ? Math.round(num)
    : null;
}

export function createInspectorResizer(refs: {
  readonly getSplitEl: () => HTMLDivElement | undefined;
  readonly getInspectorEl: () => HTMLElement | undefined;
}) {
  const [inspectorWidth, setInspectorWidth] = makePersisted(
    createSignal<number | null>(null),
    {
      name: INSPECTOR_WIDTH_STORAGE_KEY,
      serialize: (value) => (value === null ? "" : String(value)),
      deserialize: parseStoredWidth,
    },
  );
  const [isResizing, setIsResizing] = createSignal(false);

  const clampWidth = (candidate: number) => {
    const splitEl = refs.getSplitEl();
    const maxWidth = splitEl
      ? Math.max(
          MIN_INSPECTOR_WIDTH,
          Math.round(splitEl.getBoundingClientRect().width * 0.52),
        )
      : FALLBACK_MAX_INSPECTOR_WIDTH;
    return Math.min(maxWidth, Math.max(MIN_INSPECTOR_WIDTH, candidate));
  };

  const handlePointerDown = (event: PointerEvent) => {
    const splitEl = refs.getSplitEl();
    const inspectorEl = refs.getInspectorEl();
    if (event.button !== 0 || !splitEl || !inspectorEl) {
      return;
    }
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = inspectorEl.getBoundingClientRect().width;
    setIsResizing(true);

    const onPointerMove = (moveEvent: PointerEvent) => {
      setInspectorWidth(
        clampWidth(Math.round(startWidth + (startX - moveEvent.clientX))),
      );
    };

    const stopResize = () => {
      setIsResizing(false);
      target.removeEventListener("pointermove", onPointerMove);
      target.removeEventListener("pointerup", stopResize);
      target.removeEventListener("pointercancel", stopResize);
    };

    target.addEventListener("pointermove", onPointerMove);
    target.addEventListener("pointerup", stopResize);
    target.addEventListener("pointercancel", stopResize);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    const inspectorEl = refs.getInspectorEl();
    const current =
      inspectorWidth() ??
      (inspectorEl
        ? Math.round(inspectorEl.getBoundingClientRect().width)
        : 400);
    const delta = event.key === "ArrowLeft" ? 24 : -24;
    setInspectorWidth(clampWidth(current + delta));
  };

  const resetWidth = () => {
    setInspectorWidth(null);
  };

  return {
    inspectorWidth,
    isResizing,
    handlePointerDown,
    handleKeyDown,
    resetWidth,
  };
}
