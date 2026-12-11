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

import { describe, expect, it } from "vitest";
import { SseChannel } from "../src/domains/rooms/sse_channel.ts";
import { DomainError } from "../src/infra/errors.ts";
import { FakeClock } from "./harness.ts";

describe("SseChannel", () => {
  it("delivers snapshot and live frames synchronously without gaps", async () => {
    const clock = new FakeClock();
    const channel = new SseChannel({
      pingFrame: "ping",
      closedFrame: "closed",
      clock,
    });
    const channelAbort = new AbortController();
    const clientAbort = new AbortController();
    const iter = channel.stream(channelAbort.signal, clientAbort.signal, () => [
      channel.makeFrame("snap-1"),
      channel.makeFrame("snap-2"),
    ]);

    const first = await iter.next();
    expect(first.done).toBe(false);
    if (!first.done) {
      expect(first.value).toEqual({ id: "1", data: "snap-1" });
    }

    // Broadcast while generator is suspended mid-snapshot.
    channel.broadcast("live-1");

    const rest: Array<{ id: string; data: string }> = [];
    for await (const frame of { [Symbol.asyncIterator]: () => iter }) {
      rest.push(frame);
      if (frame.data === "live-1") {
        clientAbort.abort();
      }
    }

    expect(rest).toEqual([
      { id: "2", data: "snap-2" },
      { id: "3", data: "live-1" },
    ]);
    expect(clock.pendingTimers).toBe(0);
  });

  it("emits keepalive pings without incrementing sequence numbers", async () => {
    const clock = new FakeClock();
    const channel = new SseChannel({
      pingFrame: "ping",
      closedFrame: "closed",
      clock,
      pingIntervalMs: 1000,
    });
    const channelAbort = new AbortController();
    const clientAbort = new AbortController();
    const iter = channel.stream(channelAbort.signal, clientAbort.signal, () => [
      channel.makeFrame("snap"),
    ]);

    const snap = await iter.next();
    expect(snap.value).toEqual({ id: "1", data: "snap" });

    const pingPromise = iter.next();
    await Promise.resolve();
    clock.advance(1000);
    const ping = await pingPromise;
    expect(ping.value).toEqual({ id: "1", data: "ping" });

    clientAbort.abort();
    expect((await iter.next()).done).toBe(true);
    expect(clock.pendingTimers).toBe(0);
  });

  it("conflates bursts and closes overflowing listeners without closedFrame", async () => {
    const clock = new FakeClock();
    const channel = new SseChannel({
      pingFrame: "ping",
      closedFrame: "closed",
      clock,
      maxQueueSize: 3,
    });
    const channelAbort = new AbortController();

    const conflateAbort = new AbortController();
    const conflateIter = channel.stream(
      channelAbort.signal,
      conflateAbort.signal,
      () => [channel.makeFrame("init")],
    );
    await conflateIter.next();
    for (let i = 1; i <= 50; i++) {
      channel.broadcastConflated(`opp-${i}`);
    }
    const nextConflated = await conflateIter.next();
    expect(nextConflated.value?.data).toBe("opp-50");
    conflateAbort.abort();
    expect((await conflateIter.next()).done).toBe(true);

    const overflowAbort = new AbortController();
    const overflowIter = channel.stream(
      channelAbort.signal,
      overflowAbort.signal,
      () => [channel.makeFrame("init")],
    );
    await overflowIter.next();
    channel.broadcast("m1");
    channel.broadcast("m2");
    channel.broadcast("m3");
    // 4th queued message exceeds maxQueueSize=3 and disconnects without closedFrame.
    channel.broadcast("m4");

    const drained: string[] = [];
    for await (const frame of { [Symbol.asyncIterator]: () => overflowIter }) {
      drained.push(frame.data);
    }
    expect(drained).toEqual([]);
    expect(clock.pendingTimers).toBe(0);
  });

  it("enforces maxListeners and terminates active streams cleanly on close()", async () => {
    const clock = new FakeClock();
    const channel = new SseChannel({
      pingFrame: "ping",
      closedFrame: "closed",
      clock,
      maxListeners: 1,
    });
    const channelAbort = new AbortController();
    const clientAbort1 = new AbortController();
    const clientAbort2 = new AbortController();

    const iter1 = channel.stream(
      channelAbort.signal,
      clientAbort1.signal,
      () => [],
    );
    const iter2 = channel.stream(
      channelAbort.signal,
      clientAbort2.signal,
      () => [],
    );

    const firstWaiting = iter1.next();
    await expect(iter2.next()).rejects.toThrow(DomainError);

    channel.close();
    const closedFrame = await firstWaiting;
    expect(closedFrame.value?.data).toBe("closed");
    expect((await iter1.next()).done).toBe(true);
    expect(clock.pendingTimers).toBe(0);
  });
});
