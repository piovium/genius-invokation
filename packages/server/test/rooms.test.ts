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

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { CURRENT_VERSION } from "@gi-tcg/core";
import {
  base64Encode,
  DiceType,
  Notification as PbNotification,
  RpcRequest as PbRpcRequest,
  RpcResponse as PbRpcResponse,
} from "@gi-tcg/typings";
import type Redis from "ioredis";
import { createDeployCoordinator } from "../src/coordination.ts";
import type { VerifiedDeck } from "../src/decks/verify.ts";
import { DomainError } from "../src/errors.ts";
import { asRoomId, asUserId, createGuestId } from "../src/ids.ts";
import { officialProfile } from "../src/profiles/compiler.ts";
import { TurnClock } from "../src/rooms/clock.ts";
import { RoomManager } from "../src/rooms/manager.ts";
import { PlayerSession } from "../src/rooms/player_session.ts";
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

describe("TurnClock", () => {
  it("tracks action budget, mutation bonus, and reroll turns", () => {
    const clock = new TurnClock(roomConfig);
    clock.addMutationBonus(3);

    const reroll = clock.beginTurn("rerollDice");
    assert.equal(reroll.timeoutSeconds, 42);
    assert.equal(reroll.totalSeconds, 85);
    reroll.finish(10);

    const action = clock.beginTurn("action");
    assert.equal(action.timeoutSeconds, 70);
    assert.equal(action.totalSeconds, 70);
    action.finish(20);

    const nextAction = clock.beginTurn("action");
    assert.equal(nextAction.timeoutSeconds, 46);

    clock.resetRound();
    const afterReset = clock.beginTurn("action");
    assert.equal(afterReset.totalSeconds, 85);
  });

  it("clamps roundTimeout at zero when finish receives negative remainingSeconds during grace", () => {
    const clock = new TurnClock(roomConfig);
    const turn = clock.beginTurn("action");
    turn.finish(-2);

    const next = clock.beginTurn("action");
    assert.equal(next.timeoutSeconds, roomConfig.actionTime);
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
    for await (const frame of host.stream(room.signal, clientAbort.signal)) {
      frames.push(JSON.parse(frame).type);
    }

    assert.equal(room.status, "finished");
    assert.deepEqual(frames, ["waiting", "rpc", "oppRpc", "closed"]);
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
    assert.equal(first, second);
    assert.deepEqual(room.getStateLog(), JSON.parse(first));
    assert.equal(host.hasListenerCapacity(), true);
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

    assert.equal(room.assertCanWatch(hostId, hostId), host);
    assert.throws(
      () => room.assertCanWatch(otherId, hostId),
      (error: unknown) =>
        error instanceof DomainError && error.kind === "unauthorized",
    );
    assert.throws(
      () => room.assertCanReadGameLog(hostId),
      (error: unknown) =>
        error instanceof DomainError && error.kind === "conflict",
    );

    room.stop();
    assert.doesNotThrow(() => room.assertCanReadGameLog(hostId));
    assert.throws(
      () => room.assertCanReadGameLog(otherId),
      (error: unknown) =>
        error instanceof DomainError && error.kind === "unauthorized",
    );
  });

  it("rejects RPC calls outside active state", async () => {
    const session = new PlayerSession({
      isGuest: true,
      id: createGuestId(),
      name: "Guest",
      deck: dummyDeck,
    });
    assert.throws(
      () => session.receiveResponse({ id: 0, response: "AA==" }),
      (error: unknown) =>
        error instanceof DomainError && error.kind === "not_found",
    );
    await assert.rejects(
      () => session.rpc({}),
      (error: unknown) =>
        error instanceof Error && error.message === "Room terminated",
    );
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
    assert.equal(first.done, false);
    assert.equal(JSON.parse(first.value).type, "waiting");

    // Emit a notification while the generator is suspended mid-snapshot.
    host.notify(PbNotification.fromPartial({ mutation: [] }));

    const receivedTypes: string[] = [];
    for await (const frame of { [Symbol.asyncIterator]: () => iter }) {
      const parsed = JSON.parse(frame) as { type: string };
      receivedTypes.push(parsed.type);
      if (parsed.type === "notification") {
        clientAbort.abort();
      }
    }

    assert.deepEqual(receivedTypes, ["rpc", "oppRpc", "notification"]);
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
    assert.throws(
      () => host.receiveResponse({ id: 0, response: differentPayload }),
      (error: unknown) =>
        error instanceof DomainError && error.kind === "not_found",
    );
    const resolvedRpc = await rpcPromise;
    assert.equal(resolvedRpc.response?.$case, "rerollDice");
    assert.deepEqual(resolvedRpc.response.value.diceToReroll, []);

    // Duplicate retry after activeRpc cleared must succeed idempotently.
    assert.doesNotThrow(() =>
      host.receiveResponse({ id: 0, response: payload }),
    );
    // Retrying the final accepted payload even after close() still succeeds idempotently.
    const pendingBeforeClose = host.rpc(
      PbRpcRequest.fromPartial({
        request: { $case: "rerollDice", value: {} },
      }),
    );
    host.close();
    await assert.rejects(
      () => pendingBeforeClose,
      (error: unknown) =>
        error instanceof Error && error.message === "Room terminated",
    );
    assert.doesNotThrow(() =>
      host.receiveResponse({ id: 0, response: payload }),
    );
    assert.throws(
      () => host.receiveResponse({ id: 0, response: differentPayload }),
      (error: unknown) =>
        error instanceof DomainError && error.kind === "not_found",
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

    assert.equal(liveRoom.status, "finished");
    assert.equal(liveStops.length, 1);
    assert.equal(liveStops[0]?.kind, "completed");

    // Repeated giveUp by a participant after room completion is idempotent.
    assert.doesNotThrow(() => liveRoom.giveUp(host2.info.id));
    assert.doesNotThrow(() => liveRoom.giveUp(joiner2.info.id));
    // Non-participant still receives not_found.
    assert.throws(
      () => liveRoom.giveUp(outsiderId),
      (error: unknown) =>
        error instanceof DomainError && error.kind === "not_found",
    );

    // Cancelled waiting room emits { kind: "cancelled" }.
    room.stop();
    assert.equal(stopEvents.length, 1);
    assert.equal(stopEvents[0]?.kind, "cancelled");
    assert.equal(stopEvents[0]?.room, room);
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
      findUser: async (id) => ({
        id,
        login: `user-${id}`,
        name: `User ${id}`,
        avatarUrl: "",
        settings: {},
      }),
      findDeck: async () => dummyDeck as never,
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
      signGuestToken: async () => "token",
    });

    const created = await manager.createRoomFromUser(hostId, {
      hostDeckId: 1 as never,
    });
    assert.equal(created.room.status, "waiting");

    // waitForShutdown must immediately stop waiting rooms and never invoke Redis untrack for cancelled rooms.
    await Promise.all([manager.waitForShutdown(), manager.waitForShutdown()]);
    await tasks.drain();
    assert.deepEqual(untrackCalls, []);

    await assert.rejects(
      () =>
        manager.createRoomFromUser(hostId, { hostDeckId: 1 as never }),
      (error: unknown) =>
        error instanceof DomainError &&
        error.kind === "conflict" &&
        error.message.includes("maintenance"),
    );
    await assert.rejects(
      () =>
        manager.createRoomFromGuest({
          name: "Guest",
          deck: dummyDeck,
        }),
      (error: unknown) =>
        error instanceof DomainError &&
        error.kind === "conflict" &&
        error.message.includes("maintenance"),
    );
    await assert.rejects(
      () =>
        manager.joinRoomFromUser(
          guestJoinerId,
          created.room.id,
          1 as never,
        ),
      (error: unknown) =>
        error instanceof DomainError &&
        error.kind === "conflict" &&
        error.message.includes("maintenance"),
    );
  });

  it("enforces strict Redis track -> untrack -> shutdown happens-before ordering", async () => {
    await using tasks = new TaskScope();
    const events: string[] = [];
    const trackGate = Promise.withResolvers<void>();
    const manager = new RoomManager({
      profiles: { get: () => profile },
      findUser: async (id) => ({
        id,
        login: `user-${id}`,
        name: `User ${id}`,
        avatarUrl: "",
        settings: {},
      }),
      findDeck: async () => dummyDeck as never,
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
      signGuestToken: async () => "token",
    });

    const created = await manager.createRoomFromUser(asUserId(1), {
      hostDeckId: 1 as never,
    });
    const joinPromise = manager.joinRoomFromUser(
      asUserId(2),
      created.room.id,
      1 as never,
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
    // Must strictly wait for trackActiveRoom before running untrackActiveRoom or completing shutdown.
    assert.equal(shutdownResolved, false);
    assert.deepEqual(events, []);

    trackGate.resolve();
    await joinPromise;
    await shutdownPromise;
    await tasks.drain();

    assert.equal(shutdownResolved, true);
    assert.deepEqual(events, [
      `track:${created.room.id}`,
      `untrack:${created.room.id}`,
    ]);
  });

  it("cools down recycled room IDs with FIFO ordering to prevent ABA reuse", async () => {
    await using tasks = new TaskScope();
    const manager = new RoomManager({
      profiles: { get: () => profile },
      findUser: async (id) => ({
        id,
        login: `user-${id}`,
        name: `User ${id}`,
        avatarUrl: "",
        settings: {},
      }),
      findDeck: async () => dummyDeck as never,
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
      signGuestToken: async () => "token",
    });

    const first = await manager.createRoomFromUser(asUserId(1), {
      hostDeckId: 1 as never,
    });
    manager.deleteRoom(asUserId(1), first.room.id);
    await tasks.drain();

    const second = await manager.createRoomFromUser(asUserId(1), {
      hostDeckId: 1 as never,
    });
    assert.notEqual(second.room.id, first.room.id);

    await manager.waitForShutdown();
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
    await assert.doesNotReject(() =>
      coordinator.trackActiveRoom(asRoomId(42), roomConfig),
    );

    assert.deepEqual(ops, [
      "multi",
      "hset:meta:active_rooms:42",
      "hexpire:meta:active_rooms:3600:FIELDS:1:42",
      "exec",
    ]);
  });
});
