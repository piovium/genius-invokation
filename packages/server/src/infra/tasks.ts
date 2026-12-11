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
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import console from "node:console";

/** Structured concurrency scope that tracks spawned background tasks and drains them on disposal. */
export class TaskScope implements AsyncDisposable {
  private readonly pending = new Set<Promise<void>>();

  spawn(label: string, work: () => Promise<void>): void {
    const task = Promise.try(work)
      .catch((error) => {
        console.error(`Background task "${label}" failed:`, error);
      })
      .finally(() => {
        this.pending.delete(task);
      });
    this.pending.add(task);
  }

  async drain(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.drain();
  }
}
