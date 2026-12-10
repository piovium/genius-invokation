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
import { signGuestToken, signUserToken, verifyToken } from "../src/auth.ts";
import { loadEnv } from "../src/env.ts";
import { DomainError } from "../src/errors.ts";
import {
  intParam,
  paginationQuery,
  parseInput,
  unicodeLength,
} from "../src/http.ts";
import { asDeckId, asUserId, createGuestId, isGuestId } from "../src/ids.ts";
import {
  guestCreateRoomSchema,
  playerActionResponseSchema,
  userCreateRoomSchema,
} from "../src/rooms/types.ts";
import { TaskScope } from "../src/tasks.ts";

describe("TaskScope", () => {
  it("drains nested spawned tasks via AsyncDisposable", async () => {
    const events: string[] = [];
    {
      await using tasks = new TaskScope();
      tasks.spawn("outer", async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        events.push("outer");
        tasks.spawn("inner", async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          events.push("inner");
        });
      });
      tasks.spawn("failing", async () => {
        throw new Error("expected");
      });
    }
    assert.deepEqual(events, ["outer", "inner"]);
  });
});

describe("ids", () => {
  it("accepts generated guest IDs and rejects malformed prefixes or suffixes", () => {
    const guestId = createGuestId();
    assert.equal(isGuestId(guestId), true);
    assert.equal(isGuestId(`${guestId}-extra`), false);
    assert.equal(isGuestId("guest-"), false);
    assert.equal(isGuestId("user-123"), false);
    assert.equal(isGuestId(123), false);
  });
});

describe("loadEnv", () => {
  it("parses defaults, port coercion, and optional DB connection limit", () => {
    const basic = loadEnv({ JWT_SECRET: "secret" });
    assert.equal(basic.port, 3000);
    assert.equal(basic.databaseConnectionLimit, undefined);
    assert.equal(basic.s3, null);

    const custom = loadEnv({
      JWT_SECRET: "secret",
      PORT: "8080",
      DATABASE_CONNECTION_LIMIT: "16",
    });
    assert.equal(custom.port, 8080);
    assert.equal(custom.databaseConnectionLimit, 16);

    const invalidLimit = loadEnv({
      JWT_SECRET: "secret",
      DATABASE_CONNECTION_LIMIT: "not-a-number",
    });
    assert.equal(invalidLimit.databaseConnectionLimit, undefined);
  });

  it("allows dev JWT fallback outside production and enforces JWT_SECRET in production", () => {
    const devFallback = loadEnv({ NODE_TEST_CONTEXT: "1" });
    assert.ok(devFallback.jwtSecret.length > 0);
    assert.equal(devFallback.isProduction, false);

    assert.throws(
      () => loadEnv({ NODE_ENV: "production", JWT_SECRET: "" }),
      /JWT_SECRET environment variable is not set\./,
    );
    assert.throws(
      () => loadEnv({ NODE_ENV: "production" }),
      /JWT_SECRET environment variable is not set\./,
    );
    assert.throws(() => loadEnv({ JWT_SECRET: "secret", PORT: "99999" }));
    assert.throws(
      () => loadEnv({ JWT_SECRET: "secret", S3_ENDPOINT: "https://s3.local" }),
      (error: unknown) => {
        const message =
          error instanceof Error ? error.message : String(error);
        return (
          message.includes(
            "S3_BUCKET environment variable is required when S3_ENDPOINT is set.",
          ) &&
          message.includes(
            "S3_ACCESS_KEY_ID environment variable is required when S3_ENDPOINT is set.",
          ) &&
          message.includes(
            "S3_SECRET_ACCESS_KEY environment variable is required when S3_ENDPOINT is set.",
          )
        );
      },
    );
  });
});

describe("auth JWT boundary", () => {
  it("round-trips user and guest tokens and rejects invalid secrets", async () => {
    const userId = asUserId(1001);
    const guestId = createGuestId();
    const userToken = await signUserToken(userId, "secret");
    const guestToken = await signGuestToken(guestId, "secret");

    assert.deepEqual(await verifyToken(userToken, "secret"), {
      kind: "user",
      userId,
    });
    assert.deepEqual(await verifyToken(guestToken, "secret"), {
      kind: "guest",
      guestId,
    });
    assert.equal(await verifyToken(userToken, "wrong-secret"), null);
  });
});

describe("http & ArkType schemas", () => {
  it("parses safe integer params and rejects unsafe or non-integer values", () => {
    assert.equal(intParam(" 42 "), 42);
    assert.equal(intParam("-7"), -7);
    assert.throws(() => intParam.assert("abc"), /Expected an integer/);
    assert.throws(
      () => intParam.assert("99999999999999999999999"),
      /Expected an integer/,
    );
  });

  it("counts Unicode code points for string lengths and validates DTOs", () => {
    const threeChars = unicodeLength(1, 3);
    assert.equal(threeChars.assert("😀😀😀"), "😀😀😀");
    assert.throws(
      () => threeChars.assert("😀😀😀😀"),
      /Expected a string of 1–3 characters/,
    );

    assert.deepEqual(paginationQuery.assert({ skip: "0", take: "30" }), {
      skip: 0,
      take: 30,
    });
    assert.throws(() => paginationQuery.assert({ take: "31" }));

    const userRoom = parseInput(userCreateRoomSchema, {
      hostDeckId: 5,
      actionTime: 60,
    });
    assert.equal(userRoom.hostDeckId, asDeckId(5));

    assert.throws(
      () =>
        parseInput(guestCreateRoomSchema, {
          name: "Host",
          deck: { characters: [1], cards: [] },
        }),
      (error: unknown) =>
        error instanceof DomainError && error.kind === "bad_request",
    );

    assert.deepEqual(
      playerActionResponseSchema.assert({ id: 1, response: "AQID" }),
      { id: 1, response: "AQID" },
    );
    assert.throws(() =>
      playerActionResponseSchema.assert({ id: 1, response: "not!base64!" }),
    );
  });
});
