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
import { TaskScope } from "../src/http.ts";
import { RoomManager } from "../src/rooms/manager.ts";
import {
  SAMPLE_DECK,
  SAMPLE_DECK_MODEL,
  TEST_PROFILE,
} from "./harness.ts";

function createTestManager(tasks: TaskScope, drainOnShutdown?: boolean) {
  return new RoomManager({
    profiles: { get: () => TEST_PROFILE },
    users: {
      findById: async (id) => ({
        id,
        login: `user-${id}`,
        name: `User ${id}`,
        avatarUrl: "",
      }),
    },
    getDeck: async () => SAMPLE_DECK_MODEL,
    archiver: {
      sendDebugLog: () => {},
      archiveFinishedRoom: () => {},
    },
    tasks,
    jwtSecret: "test-secret",
    drainOnShutdown,
  });
}

describe("RoomManager lifecycle", () => {
  it("rejects room creation and joins after waitForShutdown() and immediately stops waiting rooms", async () => {
    await using tasks = new TaskScope();
    const hostId = 1;
    const guestJoinerId = 2;
    const manager = createTestManager(tasks);

    const created = await manager.createRoomFromUser(hostId, {
      hostDeckId: 1,
    });
    expect(created.room.status).toBe("waiting");

    await Promise.all([manager.waitForShutdown(), manager.waitForShutdown()]);
    await tasks.drain();

    await expect(
      manager.createRoomFromUser(hostId, { hostDeckId: 1 }),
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
      manager.joinRoomFromUser(guestJoinerId, created.room.id, 1),
    ).rejects.toMatchObject({
      kind: "conflict",
      message: expect.stringContaining("maintenance"),
    });
  });

  it("cools down recycled room IDs with FIFO ordering to prevent ABA reuse", async () => {
    await using tasks = new TaskScope();
    const manager = createTestManager(tasks);

    const first = await manager.createRoomFromUser(1, {
      hostDeckId: 1,
    });
    manager.deleteRoom(1, first.room.id);
    await tasks.drain();

    const second = await manager.createRoomFromUser(1, {
      hostDeckId: 1,
    });
    expect(second.room.id).not.toBe(first.room.id);

    await manager.waitForShutdown();
  });

  it("stops playing rooms immediately on shutdown when drainOnShutdown is false", async () => {
    await using tasks = new TaskScope();
    const manager = createTestManager(tasks, false);

    const created = await manager.createRoomFromUser(1, {
      hostDeckId: 1,
    });
    await manager.joinRoomFromUser(2, created.room.id, 1);
    expect(manager.getRoom(created.room.id).status).toBe("playing");

    await manager.waitForShutdown();
    await tasks.drain();

    expect(() => manager.getRoom(created.room.id)).toThrow(/not found/i);
  });
});
