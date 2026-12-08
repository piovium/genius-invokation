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
import { CURRENT_VERSION } from "@gi-tcg/core";
import type { VerifiedDeck } from "../src/decks/verify.ts";
import { DomainError } from "../src/errors.ts";
import { asRoomId, asUserId, createGuestId } from "../src/ids.ts";
import { officialProfile } from "../src/profiles/compiler.ts";
import { TurnClock } from "../src/rooms/clock.ts";
import { RoomManager } from "../src/rooms/manager.ts";
import { PlayerSession } from "../src/rooms/player_session.ts";
import { Room } from "../src/rooms/room.ts";
import type { RoomConfig } from "../src/rooms/types.ts";
import { TaskScope } from "../src/tasks.ts";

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
  characters: [1101, 1102, 1103],
  cards: Array.from({ length: 30 }, () => 311001),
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
});

describe("RoomManager lifecycle", () => {
  it("rejects room creation after 0-room waitForShutdown()", async () => {
    await using tasks = new TaskScope();
    const manager = new RoomManager({
      profiles: { get: () => profile },
      findUser: async () => null,
      findDeck: async () => null,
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

    await manager.waitForShutdown();

    await assert.rejects(
      () => manager.createRoomFromUser(asUserId(1), { hostDeckId: 1 as never }),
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
  });
});
