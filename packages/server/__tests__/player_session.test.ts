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

import {
  ActionValidity,
  base64Encode,
  DiceType,
  Notification as PbNotification,
  RpcRequest as PbRpcRequest,
  RpcResponse as PbRpcResponse,
} from "@gi-tcg/typings";
import { describe, expect, it } from "vitest";
import { createGuestId, TaskScope } from "../src/http.ts";
import { Room, type RoomStopEvent } from "../src/rooms/manager.ts";
import { PlayerSession, TurnClock } from "../src/rooms/session.ts";
import {
  expectDomainError,
  FakeClock,
  mulberry32,
  SAMPLE_DECK,
  TEST_PROFILE,
  TEST_ROOM_CONFIG,
} from "./harness.ts";

describe("TurnClock", () => {
  it("tracks action budget, mutation bonus, and reroll turns", () => {
    const clock = new TurnClock(TEST_ROOM_CONFIG);
    clock.addMutationBonus(3);

    const reroll = clock.beginTurn("rerollDice");
    expect(reroll.timeoutSeconds).toBe(42);
    expect(reroll.totalSeconds).toBe(85);
    reroll.finish(10);

    const action = clock.beginTurn("action");
    expect(action.timeoutSeconds).toBe(70);
    expect(action.totalSeconds).toBe(70);
    action.finish(20);

    const nextAction = clock.beginTurn("action");
    expect(nextAction.timeoutSeconds).toBe(46);

    clock.resetRound();
    const afterReset = clock.beginTurn("action");
    expect(afterReset.totalSeconds).toBe(85);
  });

  it("clamps roundTimeout at zero when finish receives negative remainingSeconds during grace", () => {
    const clock = new TurnClock(TEST_ROOM_CONFIG);
    const turn = clock.beginTurn("action");
    turn.finish(-2);

    const next = clock.beginTurn("action");
    expect(next.timeoutSeconds).toBe(TEST_ROOM_CONFIG.actionTime);
  });

  it("ignores stale finish() from a prior round after resetRound()", () => {
    const clock = new TurnClock(TEST_ROOM_CONFIG);
    const prevTurn = clock.beginTurn("action");
    clock.resetRound();

    // Even if a prior-round turn settles late or multiple times, it cannot shrink the new round budget.
    prevTurn.finish(0);
    prevTurn.timeout();
    prevTurn.finish(5);

    const freshTurn = clock.beginTurn("action");
    expect(freshTurn.timeoutSeconds).toBe(
      TEST_ROOM_CONFIG.roundTotalActionTime + TEST_ROOM_CONFIG.actionTime,
    );
  });

  it("zeroes remaining roundTimeout on action timeout() while preserving roundTimeout on reroll timeout()", () => {
    const clock = new TurnClock(TEST_ROOM_CONFIG);
    clock.addMutationBonus(2);
    const reroll = clock.beginTurn("rerollDice");
    reroll.timeout();

    const firstAction = clock.beginTurn("action");
    expect(firstAction.timeoutSeconds).toBe(
      TEST_ROOM_CONFIG.initTotalActionTime + TEST_ROOM_CONFIG.actionTime,
    );
    firstAction.timeout();

    const afterTimeout = clock.beginTurn("action");
    expect(afterTimeout.timeoutSeconds).toBe(TEST_ROOM_CONFIG.actionTime);
  });
});

describe("Room & PlayerSession typestate", () => {
  it("auto-stops waiting room after idle timeout and replays waiting snapshot on SSE", async () => {
    const hostId = 1;
    const host = new PlayerSession({
      isGuest: false,
      id: hostId,
      name: "Host",
      deck: SAMPLE_DECK,
    });
    const room = new Room(
      100,
      { ...TEST_ROOM_CONFIG, hostWho: 0 },
      TEST_PROFILE,
      host,
      20,
    );

    const clientAbort = new AbortController();
    const frames: string[] = [];
    let prevSeq = 0;
    for await (const frame of host.stream(room.signal, clientAbort.signal)) {
      const seq = Number(frame.id);
      expect(seq).toBeGreaterThan(prevSeq);
      prevSeq = seq;
      frames.push((JSON.parse(frame.data) as { type: string }).type);
    }

    expect(room.status).toBe("finished");
    expect(frames).toEqual(["waiting", "rpc", "oppRpc", "closed"]);
  });

  it("caches serialized stateLog once finished", () => {
    const hostId = 1;
    const host = new PlayerSession({
      isGuest: false,
      id: hostId,
      name: "Host",
      deck: SAMPLE_DECK,
    });
    const room = new Room(
      102,
      { ...TEST_ROOM_CONFIG, hostWho: 0 },
      TEST_PROFILE,
      host,
    );
    room.stop();

    const first = room.getSerializedStateLog();
    const second = room.getSerializedStateLog();
    expect(first).toBe(second);
    expect(room.getStateLog()).toEqual(JSON.parse(first));
  });

  it("enforces watch and gameLog visibility rules", () => {
    const hostId = 1;
    const otherId = 2;
    const host = new PlayerSession({
      isGuest: false,
      id: hostId,
      name: "Host",
      deck: SAMPLE_DECK,
    });
    const room = new Room(
      101,
      { ...TEST_ROOM_CONFIG, hostWho: 0 },
      TEST_PROFILE,
      host,
    );

    expect(room.assertCanWatch(hostId, hostId)).toBe(host);
    expectDomainError(
      () => room.assertCanWatch(otherId, hostId),
      "unauthorized",
    );
    expectDomainError(() => room.assertCanReadGameLog(hostId), "conflict");

    room.stop();
    expect(() => room.assertCanReadGameLog(hostId)).not.toThrow();
    expectDomainError(() => room.assertCanReadGameLog(otherId), "unauthorized");
  });

  it("rejects RPC calls outside active state", async () => {
    const session = new PlayerSession({
      isGuest: true,
      id: createGuestId(),
      name: "Guest",
      deck: SAMPLE_DECK,
    });
    expectDomainError(
      () => session.receiveResponse({ id: 0, response: "AA==" }),
      "not_found",
    );
    await expect(session.rpc({})).rejects.toThrow("Room terminated");
  });

  it("delivers frames emitted between snapshot capture and live consumption", async () => {
    const host = new PlayerSession({
      isGuest: false,
      id: 10,
      name: "Host",
      deck: SAMPLE_DECK,
    });
    const roomAbort = new AbortController();
    const clientAbort = new AbortController();
    const iter = host.stream(roomAbort.signal, clientAbort.signal);

    // Pull only the first snapshot frame so the live loop has not started yet.
    const first = await iter.next();
    expect(first.done).toBe(false);
    if (!first.done) {
      expect((JSON.parse(first.value.data) as { type: string }).type).toBe(
        "waiting",
      );
    }

    // Emit a notification while the generator is suspended mid-snapshot.
    host.notify(PbNotification.fromPartial({ mutation: [] }));

    const receivedTypes: string[] = [];
    for await (const frame of { [Symbol.asyncIterator]: () => iter }) {
      const parsed = JSON.parse(frame.data) as { type: string };
      receivedTypes.push(parsed.type);
      if (parsed.type === "notification") {
        clientAbort.abort();
      }
    }

    expect(receivedTypes).toEqual(["rpc", "oppRpc", "notification"]);
  });

  it("delivers bursts of oppRpc and notification frames cleanly", async () => {
    const fakeClock = new FakeClock();
    const host = new PlayerSession(
      {
        isGuest: false,
        id: 15,
        name: "Host",
        deck: SAMPLE_DECK,
      },
      fakeClock,
    );
    const roomAbort = new AbortController();
    const clientAbort = new AbortController();
    const iter = host.stream(roomAbort.signal, clientAbort.signal);

    await iter.next();
    for (let i = 1; i <= 50; i++) {
      host.sendOppRpc({ current: i, total: 600 });
    }
    host.notify(PbNotification.fromPartial({ mutation: [] }));

    const seenOppTimers: Array<number | null> = [];
    const seenTypes: string[] = [];
    for await (const frame of { [Symbol.asyncIterator]: () => iter }) {
      const parsed = JSON.parse(frame.data) as {
        type: string;
        oppTimer?: { current: number } | null;
      };
      seenTypes.push(parsed.type);
      if (parsed.type === "oppRpc") {
        seenOppTimers.push(parsed.oppTimer?.current ?? null);
      }
      if (parsed.type === "notification") {
        clientAbort.abort();
      }
    }

    expect(seenTypes).toContain("notification");
    expect(seenOppTimers.at(-1)).toBe(50);
    expect(fakeClock.pendingTimers).toBe(0);
  });

  it("never returns chosenActionIndex -1 when action RPC lacks declareEnd on timeout", async () => {
    const fakeClock = new FakeClock();
    const host = new PlayerSession(
      {
        isGuest: false,
        id: 16,
        name: "Host",
        deck: SAMPLE_DECK,
      },
      fakeClock,
    );
    const opp = new PlayerSession(
      {
        isGuest: false,
        id: 17,
        name: "Opp",
        deck: SAMPLE_DECK,
      },
      fakeClock,
    );
    const roomAbort = new AbortController();
    const game = {
      state: { phase: "action", winner: null },
      giveUp: () => {},
    } as unknown as Parameters<PlayerSession["bind"]>[1];
    host.bind(0, game, opp, TEST_ROOM_CONFIG, roomAbort.signal);
    opp.bind(1, game, host, TEST_ROOM_CONFIG, roomAbort.signal);

    const rpcPromise = host.rpc(
      PbRpcRequest.fromPartial({
        request: {
          $case: "action",
          value: {
            action: [
              {
                validity: ActionValidity.VALID,
                action: {
                  $case: "switchActive",
                  value: {},
                },
              },
            ],
          },
        },
      }),
    );

    // Advance past initTotalActionTime(45) + actionTime(25) + RPC_GRACE_SECONDS(2) = 72s.
    fakeClock.advance(72_000);
    const result = await rpcPromise;
    expect(result.response?.$case).toBe("action");
    if (result.response?.$case === "action") {
      expect(result.response.value.chosenActionIndex).toBe(0);
    }
    host.close();
    opp.close();
    expect(fakeClock.pendingTimers).toBe(0);
  });

  it("holds invariants across 100 deterministic simulation seeds with FakeClock", async () => {
    const rerollOkPayload = base64Encode(
      PbRpcResponse.encode(
        PbRpcResponse.fromPartial({
          response: { $case: "rerollDice", value: { diceToReroll: [] } },
        }),
      ).finish(),
    );
    const rerollAltPayload = base64Encode(
      PbRpcResponse.encode(
        PbRpcResponse.fromPartial({
          response: {
            $case: "rerollDice",
            value: { diceToReroll: [DiceType.Omni] },
          },
        }),
      ).finish(),
    );

    for (let seed = 1; seed <= 100; seed++) {
      const rand = mulberry32(seed);
      const fakeClock = new FakeClock();
      const host = new PlayerSession(
        {
          isGuest: false,
          id: 1000 + seed,
          name: `SimHost-${seed}`,
          deck: SAMPLE_DECK,
        },
        fakeClock,
      );
      const opp = new PlayerSession(
        {
          isGuest: false,
          id: 2000 + seed,
          name: `SimOpp-${seed}`,
          deck: SAMPLE_DECK,
        },
        fakeClock,
      );
      const roomAbort = new AbortController();
      const game = {
        state: { phase: "roll", winner: null },
        giveUp: () => {
          roomAbort.abort();
        },
      } as unknown as Parameters<PlayerSession["bind"]>[1];
      host.bind(0, game, opp, TEST_ROOM_CONFIG, roomAbort.signal);
      opp.bind(1, game, host, TEST_ROOM_CONFIG, roomAbort.signal);

      let pending: { id: number; promise: Promise<unknown> } | null = null;
      let nextExpectedId = 0;
      let accepted: { id: number; payload: string } | null = null;
      let activeStream: {
        abort: AbortController;
        done: Promise<void>;
      } | null = null;
      let lastSeenSeq = 0;

      const startStream = () => {
        if (activeStream) {
          return;
        }
        const abort = new AbortController();
        const done = (async () => {
          for await (const frame of host.stream(
            roomAbort.signal,
            abort.signal,
          )) {
            const seq = Number(frame.id);
            const parsed = JSON.parse(frame.data) as { type: string };
            if (parsed.type !== "ping") {
              expect(seq).toBeGreaterThan(0);
            }
            lastSeenSeq = Math.max(lastSeenSeq, seq);
          }
        })();
        activeStream = { abort, done };
      };
      const stopStream = async () => {
        if (!activeStream) {
          return;
        }
        const { abort, done } = activeStream;
        activeStream = null;
        abort.abort();
        await done;
      };
      startStream();

      for (let step = 0; step < 30; step++) {
        const roll = rand();
        if (roll < 0.25 && !pending) {
          const id = nextExpectedId++;
          const promise = host
            .rpc(
              PbRpcRequest.fromPartial({
                request: { $case: "rerollDice", value: {} },
              }),
            )
            .catch(() => null);
          pending = { id, promise };
        } else if (roll < 0.45 && pending) {
          const current = pending;
          host.receiveResponse({ id: current.id, response: rerollOkPayload });
          accepted = { id: current.id, payload: rerollOkPayload };
          pending = null;
          // Immediate conflicting second submit must throw not_found.
          expectDomainError(
            () =>
              host.receiveResponse({
                id: current.id,
                response: rerollAltPayload,
              }),
            "not_found",
          );
          await current.promise;
        } else if (roll < 0.55 && accepted) {
          const retryTarget = accepted;
          expect(() =>
            host.receiveResponse({
              id: retryTarget.id,
              response: retryTarget.payload,
            }),
          ).not.toThrow();
        } else if (roll < 0.7) {
          const advanceMs = Math.floor(rand() * 15_000);
          fakeClock.advance(advanceMs);
          await Promise.resolve();
          // If RPC timed out during clock advance, drain its promise cleanly.
          if (pending && host.getTimer() === null) {
            await pending.promise;
            pending = null;
          }
        } else if (roll < 0.8) {
          host.notify(PbNotification.fromPartial({ mutation: [] }));
          host.sendOppRpc({
            current: Math.floor(rand() * 30),
            total: 60,
          });
        } else if (roll < 0.9) {
          host.resetRoundClock();
        } else {
          await stopStream();
          startStream();
        }

        const timer = host.getTimer();
        if (timer !== null) {
          expect(timer.current).toBeGreaterThanOrEqual(0);
          expect(timer.total).toBeGreaterThan(0);
        }
      }

      await stopStream();
      host.close();
      opp.close();
      if (pending) {
        await pending.promise;
      }
      if (accepted) {
        expect(() =>
          host.receiveResponse({
            id: accepted.id,
            response: accepted.payload,
          }),
        ).not.toThrow();
      }
      expect(fakeClock.pendingTimers).toBe(0);
    }
  });

  it("handles RPC response retries idempotently, makes giveUp idempotent once completed, and emits discriminated stop events", async () => {
    const host = new PlayerSession({
      isGuest: false,
      id: 11,
      name: "Host",
      deck: SAMPLE_DECK,
    });
    const guest = new PlayerSession({
      isGuest: false,
      id: 12,
      name: "Guest",
      deck: SAMPLE_DECK,
    });
    const outsiderId = 99;
    const room = new Room(
      103,
      { ...TEST_ROOM_CONFIG, hostWho: 0 },
      TEST_PROFILE,
      host,
    );
    const stopEvents: RoomStopEvent[] = [];
    room.onStop((event) => {
      stopEvents.push(event);
    });

    const controller = new AbortController();
    const game = {
      state: { phase: "roll", winner: null },
      giveUp: () => {
        room.stop();
      },
    } as unknown as Parameters<PlayerSession["bind"]>[1];
    host.bind(0, game, guest, TEST_ROOM_CONFIG, controller.signal);
    guest.bind(1, game, host, TEST_ROOM_CONFIG, controller.signal);

    // Exercise same-tick double-submit linear consumption & post-close idempotent final-move retry.
    const rpcPromise = host.rpc(
      PbRpcRequest.fromPartial({
        request: { $case: "rerollDice", value: {} },
      }),
    );
    const payload = base64Encode(
      PbRpcResponse.encode(
        PbRpcResponse.fromPartial({
          response: { $case: "rerollDice", value: { diceToReroll: [] } },
        }),
      ).finish(),
    );
    const differentPayload = base64Encode(
      PbRpcResponse.encode(
        PbRpcResponse.fromPartial({
          response: {
            $case: "rerollDice",
            value: { diceToReroll: [DiceType.Omni] },
          },
        }),
      ).finish(),
    );
    host.receiveResponse({ id: 0, response: payload });
    // Conflicting payload in the same tick before awaiting rpcPromise must fail immediately.
    expectDomainError(
      () => host.receiveResponse({ id: 0, response: differentPayload }),
      "not_found",
    );
    const resolvedRpc = await rpcPromise;
    expect(resolvedRpc.response?.$case).toBe("rerollDice");
    if (resolvedRpc.response?.$case === "rerollDice") {
      expect(resolvedRpc.response.value.diceToReroll).toEqual([]);
    }

    // Duplicate retry after activeRpc cleared must succeed idempotently.
    expect(() =>
      host.receiveResponse({ id: 0, response: payload }),
    ).not.toThrow();
    // Retrying the final accepted payload even after close() still succeeds idempotently.
    const pendingBeforeClose = host.rpc(
      PbRpcRequest.fromPartial({
        request: { $case: "rerollDice", value: {} },
      }),
    );
    host.close();
    await expect(pendingBeforeClose).rejects.toThrow("Room terminated");
    expect(() =>
      host.receiveResponse({ id: 0, response: payload }),
    ).not.toThrow();
    expectDomainError(
      () => host.receiveResponse({ id: 0, response: differentPayload }),
      "not_found",
    );

    // Join and start a real room so giveUp + stop transition through "playing" -> "completed".
    const host2 = new PlayerSession({
      isGuest: false,
      id: 21,
      name: "Host2",
      deck: SAMPLE_DECK,
    });
    const joiner2 = new PlayerSession({
      isGuest: false,
      id: 22,
      name: "Joiner2",
      deck: SAMPLE_DECK,
    });
    await using tasks = new TaskScope();
    const liveRoom = new Room(
      104,
      { ...TEST_ROOM_CONFIG, hostWho: 0 },
      TEST_PROFILE,
      host2,
      undefined,
      tasks,
    );
    const liveStops: RoomStopEvent[] = [];
    liveRoom.onStop((event) => {
      liveStops.push(event);
    });
    liveRoom.joinAndStart(joiner2, () => {});

    liveRoom.giveUp(host2.info.id);
    await tasks.drain();

    expect(liveRoom.status).toBe("finished");
    expect(liveStops).toHaveLength(1);
    expect(liveStops[0]?.kind).toBe("completed");

    // Repeated giveUp by a participant after room completion is idempotent.
    expect(() => liveRoom.giveUp(host2.info.id)).not.toThrow();
    expect(() => liveRoom.giveUp(joiner2.info.id)).not.toThrow();
    // Non-participant still receives not_found.
    expectDomainError(() => liveRoom.giveUp(outsiderId), "not_found");

    // Cancelled waiting room emits { kind: "cancelled" }.
    room.stop();
    expect(stopEvents).toHaveLength(1);
    expect(stopEvents[0]?.kind).toBe("cancelled");
    expect(stopEvents[0]?.room).toBe(room);
  });

  it("emits keepalive pings without incrementing sequence and closes active streams cleanly", async () => {
    const fakeClock = new FakeClock();
    const host = new PlayerSession(
      { isGuest: false, id: 30, name: "PingHost", deck: SAMPLE_DECK },
      fakeClock,
    );
    const roomAbort = new AbortController();
    const clientAbort = new AbortController();
    const iter = host.stream(roomAbort.signal, clientAbort.signal);

    const waiting = await iter.next();
    expect(waiting.value?.id).toBe("1");
    await iter.next(); // rpc
    const oppRpc = await iter.next(); // oppRpc
    const seqBeforePing = oppRpc.value?.id;

    const pingPromise = iter.next();
    await Promise.resolve();
    fakeClock.advance(10_000);
    const ping = await pingPromise;
    expect(ping.value?.id).toBe(seqBeforePing);
    expect((JSON.parse(ping.value!.data) as { type: string }).type).toBe(
      "ping",
    );

    const closing = iter.next();
    host.close();
    const closed = await closing;
    expect((JSON.parse(closed.value!.data) as { type: string }).type).toBe(
      "closed",
    );
    expect((await iter.next()).done).toBe(true);
    expect(fakeClock.pendingTimers).toBe(0);
  });
});
