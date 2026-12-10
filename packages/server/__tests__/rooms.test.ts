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

import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { CURRENT_VERSION } from "@gi-tcg/core";
import {
  ActionValidity,
  base64Encode,
  DiceType,
  Notification as PbNotification,
  RpcRequest as PbRpcRequest,
  RpcResponse as PbRpcResponse,
} from "@gi-tcg/typings";
import type Redis from "ioredis";
import { describe, expect, it } from "vitest";
import { createDeployCoordinator } from "../src/coordination.ts";
import type { DeckWithDeckModel } from "../src/decks/index.ts";
import type { VerifiedDeck } from "../src/decks/verify.ts";
import { DomainError } from "../src/errors.ts";
import { asDeckId, asRoomId, asUserId, createGuestId } from "../src/ids.ts";
import { officialProfile } from "../src/profiles/compiler.ts";
import { TurnClock } from "../src/rooms/clock.ts";
import { RoomManager } from "../src/rooms/manager.ts";
import {
  PlayerSession,
  type SessionClock,
} from "../src/rooms/player_session.ts";
import { Room, type RoomStopEvent } from "../src/rooms/room.ts";
import type { RoomConfig } from "../src/rooms/types.ts";
import { TaskScope } from "../src/tasks.ts";

DEFAULT_ASSETS_MANAGER.prepareForSync();
const profile = officialProfile(CURRENT_VERSION);

const roomConfig: RoomConfig = {
  profile: profile.summary,
  initTotalActionTime: 45,
  rerollTime: 40,
  roundTotalActionTime: 60,
  actionTime: 25,
  watchable: false,
  private: false,
  allowGuest: true,
};

const dummyDeck = {
  characters: [1208, 2504, 1511],
  cards: [
    312101, 312101, 312201, 312201, 312301, 312301, 312401, 312401, 312501,
    312501, 312601, 312601, 312701, 312701, 312102, 312102, 312202, 312202,
    312302, 312302, 312402, 312402, 312502, 312502, 312602, 312602, 312702,
    312702, 312001, 312001,
  ],
} as VerifiedDeck;

const dummyDeckModel: DeckWithDeckModel = {
  id: 1,
  name: "Test Deck",
  characters: dummyDeck.characters,
  cards: dummyDeck.cards,
  requiredVersion: 0,
  ownerUserId: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  code: "",
};

function expectDomainError(fn: () => unknown, kind: DomainError["kind"]) {
  try {
    fn();
    expect.unreachable(`Expected DomainError(${kind}) to be thrown`);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe(kind);
  }
}

class FakeClock implements SessionClock {
  private currentMs = 0;
  private nextTimerId = 1;
  private readonly timers = new Map<
    number,
    { readonly fireAtMs: number; readonly callback: () => void }
  >();

  now(): number {
    return this.currentMs;
  }

  get pendingTimers(): number {
    return this.timers.size;
  }

  setTimeout(callback: () => void, ms: number): number {
    const id = this.nextTimerId++;
    this.timers.set(id, { fireAtMs: this.currentMs + ms, callback });
    return id;
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle === "number") {
      this.timers.delete(handle);
    }
  }

  advance(ms: number): void {
    const targetMs = this.currentMs + ms;
    while (true) {
      let earliestId: number | null = null;
      let earliestAt = Number.POSITIVE_INFINITY;
      for (const [id, entry] of this.timers) {
        if (entry.fireAtMs <= targetMs && entry.fireAtMs < earliestAt) {
          earliestId = id;
          earliestAt = entry.fireAtMs;
        }
      }
      if (earliestId === null) {
        break;
      }
      const entry = this.timers.get(earliestId)!;
      this.timers.delete(earliestId);
      this.currentMs = Math.max(this.currentMs, entry.fireAtMs);
      entry.callback();
    }
    this.currentMs = targetMs;
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("TurnClock", () => {
  it("tracks action budget, mutation bonus, and reroll turns", () => {
    const clock = new TurnClock(roomConfig);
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
    const clock = new TurnClock(roomConfig);
    const turn = clock.beginTurn("action");
    turn.finish(-2);

    const next = clock.beginTurn("action");
    expect(next.timeoutSeconds).toBe(roomConfig.actionTime);
  });

  it("ignores stale finish() from a prior round after resetRound()", () => {
    const clock = new TurnClock(roomConfig);
    const prevTurn = clock.beginTurn("action");
    clock.resetRound();

    // Even if a prior-round turn settles late or multiple times, it cannot shrink the new round budget.
    prevTurn.finish(0);
    prevTurn.timeout();
    prevTurn.finish(5);

    const freshTurn = clock.beginTurn("action");
    expect(freshTurn.timeoutSeconds).toBe(
      roomConfig.roundTotalActionTime + roomConfig.actionTime,
    );
  });

  it("zeroes remaining roundTimeout on action timeout() while preserving roundTimeout on reroll timeout()", () => {
    const clock = new TurnClock(roomConfig);
    clock.addMutationBonus(2);
    const reroll = clock.beginTurn("rerollDice");
    reroll.timeout();

    const firstAction = clock.beginTurn("action");
    expect(firstAction.timeoutSeconds).toBe(
      roomConfig.initTotalActionTime + roomConfig.actionTime,
    );
    firstAction.timeout();

    const afterTimeout = clock.beginTurn("action");
    expect(afterTimeout.timeoutSeconds).toBe(roomConfig.actionTime);
  });
});

describe("Room & PlayerSession typestate", () => {
  it("auto-stops waiting room after idle timeout and replays waiting snapshot on SSE", async () => {
    const hostId = asUserId(1);
    const host = new PlayerSession({
      isGuest: false,
      id: hostId,
      name: "Host",
      deck: dummyDeck,
    });
    const room = new Room(
      asRoomId(100),
      { ...roomConfig, hostWho: 0 },
      profile,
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
    const hostId = asUserId(1);
    const host = new PlayerSession({
      isGuest: false,
      id: hostId,
      name: "Host",
      deck: dummyDeck,
    });
    const room = new Room(
      asRoomId(102),
      { ...roomConfig, hostWho: 0 },
      profile,
      host,
    );
    room.stop();

    const first = room.getSerializedStateLog();
    const second = room.getSerializedStateLog();
    expect(first).toBe(second);
    expect(room.getStateLog()).toEqual(JSON.parse(first));
    expect(host.hasListenerCapacity()).toBe(true);
  });

  it("enforces watch and gameLog visibility rules", () => {
    const hostId = asUserId(1);
    const otherId = asUserId(2);
    const host = new PlayerSession({
      isGuest: false,
      id: hostId,
      name: "Host",
      deck: dummyDeck,
    });
    const room = new Room(
      asRoomId(101),
      { ...roomConfig, hostWho: 0 },
      profile,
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
      deck: dummyDeck,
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
      id: asUserId(10),
      name: "Host",
      deck: dummyDeck,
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

  it("conflates bursts of oppRpc frames without overflowing the delta queue", async () => {
    const fakeClock = new FakeClock();
    const host = new PlayerSession(
      {
        isGuest: false,
        id: asUserId(15),
        name: "Host",
        deck: dummyDeck,
      },
      fakeClock,
    );
    const roomAbort = new AbortController();
    const clientAbort = new AbortController();
    const iter = host.stream(roomAbort.signal, clientAbort.signal);

    await iter.next();
    for (let i = 1; i <= 500; i++) {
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
        // After draining both buffered notification and conflated latest oppRpc, abort cleanly.
        if (parsed.oppTimer?.current === 500) {
          clientAbort.abort();
        }
      }
    }

    expect(seenTypes).toContain("notification");
    expect(seenOppTimers.at(-1)).toBe(500);
    expect(fakeClock.pendingTimers).toBe(0);
  });

  it("never returns chosenActionIndex -1 when action RPC lacks declareEnd on timeout", async () => {
    const fakeClock = new FakeClock();
    const host = new PlayerSession(
      {
        isGuest: false,
        id: asUserId(16),
        name: "Host",
        deck: dummyDeck,
      },
      fakeClock,
    );
    const opp = new PlayerSession(
      {
        isGuest: false,
        id: asUserId(17),
        name: "Opp",
        deck: dummyDeck,
      },
      fakeClock,
    );
    const roomAbort = new AbortController();
    const game = {
      state: { phase: "action", winner: null },
      giveUp: () => {},
    } as unknown as Parameters<PlayerSession["bind"]>[1];
    host.bind(0, game, opp, roomConfig, roomAbort.signal);
    opp.bind(1, game, host, roomConfig, roomAbort.signal);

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
          id: asUserId(1000 + seed),
          name: `SimHost-${seed}`,
          deck: dummyDeck,
        },
        fakeClock,
      );
      const opp = new PlayerSession(
        {
          isGuest: false,
          id: asUserId(2000 + seed),
          name: `SimOpp-${seed}`,
          deck: dummyDeck,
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
      host.bind(0, game, opp, roomConfig, roomAbort.signal);
      opp.bind(1, game, host, roomConfig, roomAbort.signal);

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
      id: asUserId(11),
      name: "Host",
      deck: dummyDeck,
    });
    const guest = new PlayerSession({
      isGuest: false,
      id: asUserId(12),
      name: "Guest",
      deck: dummyDeck,
    });
    const outsiderId = asUserId(99);
    const room = new Room(
      asRoomId(103),
      { ...roomConfig, hostWho: 0 },
      profile,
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
    host.bind(0, game, guest, roomConfig, controller.signal);
    guest.bind(1, game, host, roomConfig, controller.signal);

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
      id: asUserId(21),
      name: "Host2",
      deck: dummyDeck,
    });
    const joiner2 = new PlayerSession({
      isGuest: false,
      id: asUserId(22),
      name: "Joiner2",
      deck: dummyDeck,
    });
    await using tasks = new TaskScope();
    const liveRoom = new Room(
      asRoomId(104),
      { ...roomConfig, hostWho: 0 },
      profile,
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
});

describe("RoomManager lifecycle", () => {
  it("rejects room creation and joins after waitForShutdown() and immediately stops waiting rooms", async () => {
    await using tasks = new TaskScope();
    const hostId = asUserId(1);
    const guestJoinerId = asUserId(2);
    const untrackCalls: number[] = [];
    const manager = new RoomManager({
      profiles: { get: () => profile },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => dummyDeckModel,
      },
      coordinator: {
        isDeploying: async () => false,
        trackActiveRoom: async () => {},
        untrackActiveRoom: async (id) => {
          untrackCalls.push(id);
        },
        probeHealthz: async () => ({ ok: true }),
      },
      archiver: {
        sendDebugLog: () => {},
        archiveFinishedRoom: () => {},
      },
      tasks,
      jwtSecret: "test-secret",
    });

    const created = await manager.createRoomFromUser(hostId, {
      hostDeckId: asDeckId(1),
    });
    expect(created.room.status).toBe("waiting");

    // waitForShutdown must immediately stop waiting rooms and never invoke Redis untrack for cancelled rooms.
    await Promise.all([manager.waitForShutdown(), manager.waitForShutdown()]);
    await tasks.drain();
    expect(untrackCalls).toEqual([]);

    await expect(
      manager.createRoomFromUser(hostId, { hostDeckId: asDeckId(1) }),
    ).rejects.toMatchObject({
      kind: "conflict",
      message: expect.stringContaining("maintenance"),
    });
    await expect(
      manager.createRoomFromGuest({
        name: "Guest",
        deck: dummyDeck,
      }),
    ).rejects.toMatchObject({
      kind: "conflict",
      message: expect.stringContaining("maintenance"),
    });
    await expect(
      manager.joinRoomFromUser(guestJoinerId, created.room.id, asDeckId(1)),
    ).rejects.toMatchObject({
      kind: "conflict",
      message: expect.stringContaining("maintenance"),
    });
  });

  it("enforces strict Redis track -> untrack -> shutdown happens-before ordering", async () => {
    await using tasks = new TaskScope();
    const events: string[] = [];
    const trackGate = Promise.withResolvers<void>();
    const manager = new RoomManager({
      profiles: { get: () => profile },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => dummyDeckModel,
      },
      coordinator: {
        isDeploying: async () => false,
        trackActiveRoom: async (id) => {
          await trackGate.promise;
          events.push(`track:${id}`);
        },
        untrackActiveRoom: async (id) => {
          events.push(`untrack:${id}`);
        },
        probeHealthz: async () => ({ ok: true }),
      },
      archiver: {
        sendDebugLog: () => {},
        archiveFinishedRoom: () => {},
      },
      tasks,
      jwtSecret: "test-secret",
    });

    const created = await manager.createRoomFromUser(asUserId(1), {
      hostDeckId: asDeckId(1),
    });
    const joinPromise = manager.joinRoomFromUser(
      asUserId(2),
      created.room.id,
      asDeckId(1),
    );

    // Wait a tick for commitJoinRoom to start the game, then immediately give up while trackGate is still blocked.
    await new Promise((resolve) => setTimeout(resolve, 10));
    manager.receivePlayerGiveUp(created.room.id, asUserId(1));

    let shutdownResolved = false;
    const shutdownPromise = Promise.all([
      manager.waitForShutdown(),
      manager.waitForShutdown(),
    ]).then(() => {
      shutdownResolved = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 15));
    // Must wait for trackActiveRoom before running untrackActiveRoom or completing shutdown.
    expect(shutdownResolved).toBe(false);
    expect(events).toEqual([]);

    trackGate.resolve();
    await joinPromise;
    await shutdownPromise;
    await tasks.drain();

    expect(shutdownResolved).toBe(true);
    expect(events).toEqual([
      `track:${created.room.id}`,
      `untrack:${created.room.id}`,
    ]);
  });

  it("cools down recycled room IDs with FIFO ordering to prevent ABA reuse", async () => {
    await using tasks = new TaskScope();
    const manager = new RoomManager({
      profiles: { get: () => profile },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => dummyDeckModel,
      },
      coordinator: {
        isDeploying: async () => false,
        trackActiveRoom: async () => {},
        untrackActiveRoom: async () => {},
        probeHealthz: async () => ({ ok: true }),
      },
      archiver: {
        sendDebugLog: () => {},
        archiveFinishedRoom: () => {},
      },
      tasks,
      jwtSecret: "test-secret",
    });

    const first = await manager.createRoomFromUser(asUserId(1), {
      hostDeckId: asDeckId(1),
    });
    manager.deleteRoom(asUserId(1), first.room.id);
    await tasks.drain();

    const second = await manager.createRoomFromUser(asUserId(1), {
      hostDeckId: asDeckId(1),
    });
    expect(second.room.id).not.toBe(first.room.id);

    await manager.waitForShutdown();
  });

  it("untracks active room immediately when a playing room stops", async () => {
    await using tasks = new TaskScope();
    const untracked: number[] = [];
    const manager = new RoomManager({
      profiles: { get: () => profile },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => dummyDeckModel,
      },
      coordinator: {
        isDeploying: async () => false,
        trackActiveRoom: async () => {},
        untrackActiveRoom: async (id) => {
          untracked.push(id);
        },
        probeHealthz: async () => ({ ok: true }),
      },
      archiver: {
        sendDebugLog: () => {},
        archiveFinishedRoom: () => {},
      },
      tasks,
      jwtSecret: "test-secret",
    });

    const created = await manager.createRoomFromUser(asUserId(1), {
      hostDeckId: asDeckId(1),
    });
    await manager.joinRoomFromUser(asUserId(2), created.room.id, asDeckId(1));
    manager.receivePlayerGiveUp(created.room.id, asUserId(1));

    // Flush microtasks without waiting for FINISHED_ROOM_KEEP_MS or calling waitForShutdown().
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(untracked).toEqual([created.room.id]);

    await manager.waitForShutdown();
  });

  it("stops playing rooms immediately on shutdown when drainOnShutdown is false", async () => {
    await using tasks = new TaskScope();
    const untracked: number[] = [];
    const manager = new RoomManager({
      profiles: { get: () => profile },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => dummyDeckModel,
      },
      coordinator: {
        isDeploying: async () => false,
        trackActiveRoom: async () => {},
        untrackActiveRoom: async (id) => {
          untracked.push(id);
        },
        probeHealthz: async () => ({ ok: true }),
      },
      archiver: {
        sendDebugLog: () => {},
        archiveFinishedRoom: () => {},
      },
      tasks,
      jwtSecret: "test-secret",
      drainOnShutdown: false,
    });

    const created = await manager.createRoomFromUser(asUserId(1), {
      hostDeckId: asDeckId(1),
    });
    await manager.joinRoomFromUser(asUserId(2), created.room.id, asDeckId(1));
    expect(manager.getRoom(created.room.id).status).toBe("playing");

    await manager.waitForShutdown();
    await tasks.drain();

    expect(untracked).toEqual([created.room.id]);
    expect(() => manager.getRoom(created.room.id)).toThrow(/not found/i);
  });
});

describe("DeployCoordinator", () => {
  it("tracks active rooms atomically with multi().hset().hexpire().exec() and handles partial command errors", async () => {
    const ops: string[] = [];
    const chain = {
      hset: (key: string, field: string) => {
        ops.push(`hset:${key}:${field}`);
        return chain;
      },
      hexpire: (key: string, ttl: number, ...rest: unknown[]) => {
        ops.push(`hexpire:${key}:${ttl}:${rest.join(":")}`);
        return chain;
      },
      exec: async () => {
        ops.push("exec");
        return [
          [null, 1],
          [new Error("WRONGTYPE"), null],
        ];
      },
    };
    const fakeRedis = {
      multi: () => {
        ops.push("multi");
        return chain;
      },
    } as unknown as Redis;

    const coordinator = createDeployCoordinator(fakeRedis);
    await expect(
      coordinator.trackActiveRoom(asRoomId(42), roomConfig),
    ).resolves.toBeUndefined();

    expect(ops).toEqual([
      "multi",
      "hset:meta:active_rooms:42",
      "hexpire:meta:active_rooms:3600:FIELDS:1:42",
      "exec",
    ]);
  });
});
