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

import type Redis from "ioredis";
import { describe, expect, it } from "vitest";
import { RoomManager } from "../src/domains/rooms/manager.ts";
import { createDeployCoordinator } from "../src/infra/coordination.ts";
import { asDeckId, asRoomId, asUserId } from "../src/infra/ids.ts";
import { TaskScope } from "../src/infra/tasks.ts";
import {
  SAMPLE_DECK,
  SAMPLE_DECK_MODEL,
  TEST_PROFILE,
  TEST_ROOM_CONFIG,
} from "./harness.ts";

describe("RoomManager lifecycle", () => {
  it("rejects room creation and joins after waitForShutdown() and immediately stops waiting rooms", async () => {
    await using tasks = new TaskScope();
    const hostId = asUserId(1);
    const guestJoinerId = asUserId(2);
    const untrackCalls: number[] = [];
    const manager = new RoomManager({
      profiles: { get: () => TEST_PROFILE },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => SAMPLE_DECK_MODEL,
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
        deck: SAMPLE_DECK,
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
      profiles: { get: () => TEST_PROFILE },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => SAMPLE_DECK_MODEL,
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
      profiles: { get: () => TEST_PROFILE },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => SAMPLE_DECK_MODEL,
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
      profiles: { get: () => TEST_PROFILE },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => SAMPLE_DECK_MODEL,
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
      profiles: { get: () => TEST_PROFILE },
      users: {
        findById: async (id) => ({
          id,
          login: `user-${id}`,
          name: `User ${id}`,
          avatarUrl: "",
        }),
      },
      decks: {
        getDeck: async () => SAMPLE_DECK_MODEL,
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
      coordinator.trackActiveRoom(asRoomId(42), TEST_ROOM_CONFIG),
    ).resolves.toBeUndefined();

    expect(ops).toEqual([
      "multi",
      "hset:meta:active_rooms:42",
      "hexpire:meta:active_rooms:3600:FIELDS:1:42",
      "exec",
    ]);
  });
});
