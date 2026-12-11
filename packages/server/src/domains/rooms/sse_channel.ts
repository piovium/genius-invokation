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

import { DomainError } from "../../infra/errors.ts";

const DEFAULT_PING_INTERVAL_MS = 10 * 1000;
const DEFAULT_MAX_QUEUE_SIZE = 256;
const DEFAULT_MAX_LISTENERS = 256;

export interface SseClock {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface SseFrame {
  readonly id: string;
  readonly data: string;
}

export interface SseChannelOptions {
  readonly pingFrame: string;
  readonly closedFrame: string;
  readonly clock: SseClock;
  readonly pingIntervalMs?: number;
  readonly maxQueueSize?: number;
  readonly maxListeners?: number;
}

interface ChannelListener {
  push(frame: SseFrame): void;
  pushConflated(frame: SseFrame): void;
  wake(): void;
}

/** Bounded, conflatable SSE broadcast channel with synchronous snapshot replay. */
export class SseChannel {
  private readonly pingFrame: string;
  private readonly closedFrame: string;
  private readonly clock: SseClock;
  private readonly pingIntervalMs: number;
  private readonly maxQueueSize: number;
  private readonly maxListeners: number;
  private readonly listeners = new Set<ChannelListener>();

  private nextSeq = 0;
  private closed = false;

  constructor(options: SseChannelOptions) {
    this.pingFrame = options.pingFrame;
    this.closedFrame = options.closedFrame;
    this.clock = options.clock;
    this.pingIntervalMs = options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    this.maxQueueSize = options.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE;
    this.maxListeners = options.maxListeners ?? DEFAULT_MAX_LISTENERS;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  makeFrame(data: string): SseFrame {
    return { id: String(++this.nextSeq), data };
  }

  hasCapacity(): boolean {
    return this.listeners.size < this.maxListeners;
  }

  broadcast(data: string): SseFrame {
    const frame = this.makeFrame(data);
    for (const listener of this.listeners) {
      listener.push(frame);
    }
    return frame;
  }

  broadcastConflated(data: string): SseFrame {
    const frame = this.makeFrame(data);
    for (const listener of this.listeners) {
      listener.pushConflated(frame);
    }
    return frame;
  }

  async *stream(
    channelSignal: AbortSignal,
    clientSignal: AbortSignal,
    buildSnapshot: () => SseFrame[],
  ): AsyncGenerator<SseFrame> {
    if (clientSignal.aborted) {
      return;
    }

    // Capture the snapshot synchronously before yielding so live frames cannot slip through a gap.
    const snapshot = buildSnapshot();

    // Emit the terminal closed frame only on channel end so clients stop reconnecting permanently.
    if (channelSignal.aborted || this.closed) {
      for (const frame of snapshot) {
        if (clientSignal.aborted) {
          return;
        }
        yield frame;
      }
      if (!clientSignal.aborted) {
        yield this.makeFrame(this.closedFrame);
      }
      return;
    }

    if (!this.hasCapacity()) {
      throw new DomainError(
        "service_unavailable",
        "Too many listeners for this room",
      );
    }

    const queue: SseFrame[] = [];
    let head = 0;
    let pendingConflated: SseFrame | null = null;
    let overflowed = false;
    let wakeup: (() => void) | null = null;
    const wake = () => {
      wakeup?.();
      wakeup = null;
    };
    const maxQueueSize = this.maxQueueSize;
    const listener: ChannelListener = {
      push(frame) {
        if (overflowed) {
          return;
        }
        if (queue.length - head >= maxQueueSize) {
          overflowed = true;
          queue.length = 0;
          head = 0;
          pendingConflated = null;
          wake();
          return;
        }
        queue.push(frame);
        wake();
      },
      pushConflated(frame) {
        if (overflowed) {
          return;
        }
        pendingConflated = frame;
        wake();
      },
      wake,
    };

    const combinedSignal = AbortSignal.any([channelSignal, clientSignal]);
    // Register live listener synchronously with snapshot capture so no frames slip through a gap.
    this.listeners.add(listener);
    combinedSignal.addEventListener("abort", wake, { once: true });

    // On queue overflow, close without closedFrame so clients reconnect and resync.
    try {
      for (const frame of snapshot) {
        if (clientSignal.aborted || overflowed) {
          return;
        }
        yield frame;
      }

      while (!clientSignal.aborted && !overflowed) {
        while (head < queue.length) {
          if (clientSignal.aborted || overflowed) {
            return;
          }
          yield queue[head++]!;
        }
        queue.length = 0;
        head = 0;

        if (pendingConflated !== null) {
          if (clientSignal.aborted || overflowed) {
            return;
          }
          const conflatedFrame = pendingConflated;
          pendingConflated = null;
          yield conflatedFrame;
          continue;
        }

        if (clientSignal.aborted || overflowed) {
          return;
        }
        if (channelSignal.aborted || this.closed) {
          yield this.makeFrame(this.closedFrame);
          return;
        }

        const timedOut = await new Promise<boolean>((resolve) => {
          const pingTimer = this.clock.setTimeout(() => {
            wakeup = null;
            resolve(true);
          }, this.pingIntervalMs);
          wakeup = () => {
            this.clock.clearTimeout(pingTimer);
            resolve(false);
          };
        });
        if (
          timedOut &&
          !combinedSignal.aborted &&
          head === queue.length &&
          pendingConflated === null
        ) {
          yield { id: String(this.nextSeq), data: this.pingFrame };
        }
      }
    } finally {
      this.listeners.delete(listener);
      combinedSignal.removeEventListener("abort", wake);
      wake();
    }
  }

  close() {
    this.closed = true;
    for (const listener of this.listeners) {
      listener.wake();
    }
    this.listeners.clear();
  }
}
