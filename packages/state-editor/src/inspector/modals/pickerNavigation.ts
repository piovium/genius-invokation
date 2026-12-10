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

/** Resolves the next highlighted item index for 2D grid arrow-key navigation. */
export function resolveGridArrowIndex(options: {
  readonly container: HTMLElement | undefined;
  readonly current: number;
  readonly key: string;
  readonly total: number;
  readonly allowHorizontal: boolean;
}): number | null {
  const { container, current, key, total, allowHorizontal } = options;
  if (total <= 0) {
    return null;
  }
  if (key === "ArrowRight" && allowHorizontal) {
    return (current + 1) % total;
  }
  if (key === "ArrowLeft" && allowHorizontal) {
    return (current - 1 + total) % total;
  }
  if (key !== "ArrowDown" && key !== "ArrowUp") {
    return null;
  }
  const cols = measureGridColumnCount(container);
  if (key === "ArrowDown") {
    if (current + cols < total) {
      return current + cols;
    }
    const lastRow = Math.floor((total - 1) / cols);
    if (Math.floor(current / cols) < lastRow) {
      return total - 1;
    }
    return current % cols;
  }
  if (current - cols >= 0) {
    return current - cols;
  }
  const lastRowStart = Math.floor((total - 1) / cols) * cols;
  const candidate = lastRowStart + (current % cols);
  return candidate < total ? candidate : Math.max(0, candidate - cols);
}
