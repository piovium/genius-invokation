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
import { describe, expect, it } from "vitest";
import { signGuestToken, signUserToken, verifyToken } from "../src/auth.ts";
import { updateDeckSchema } from "../src/decks/index.ts";
import {
  DeckVerificationError,
  DeckVerificationErrorCode,
  verifyDeck,
} from "../src/decks/verify.ts";
import { loadEnv } from "../src/env.ts";
import { DomainError } from "../src/errors.ts";
import {
  intParam,
  paginationQuery,
  parseInput,
  unicodeLength,
} from "../src/http.ts";
import { asDeckId, asUserId, createGuestId, isGuestId } from "../src/ids.ts";
import { resolveReference } from "../src/profiles/reference.ts";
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
    expect(events).toEqual(["outer", "inner"]);
  });
});

describe("ids", () => {
  it("accepts generated guest IDs and rejects malformed prefixes or suffixes", () => {
    const guestId = createGuestId();
    expect(isGuestId(guestId)).toBe(true);
    expect(isGuestId(`${guestId}-extra`)).toBe(false);
    expect(isGuestId("guest-")).toBe(false);
    expect(isGuestId("user-123")).toBe(false);
    expect(isGuestId(123)).toBe(false);
  });
});

describe("loadEnv", () => {
  it("parses defaults, port coercion, and optional DB connection limit", () => {
    const basic = loadEnv({ JWT_SECRET: "secret" });
    expect(basic.port).toBe(3000);
    expect(basic.databaseConnectionLimit).toBeUndefined();
    expect(basic.s3).toBeNull();

    const custom = loadEnv({
      JWT_SECRET: "secret",
      PORT: "8080",
      DATABASE_CONNECTION_LIMIT: "16",
    });
    expect(custom.port).toBe(8080);
    expect(custom.databaseConnectionLimit).toBe(16);

    const invalidLimit = loadEnv({
      JWT_SECRET: "secret",
      DATABASE_CONNECTION_LIMIT: "not-a-number",
    });
    expect(invalidLimit.databaseConnectionLimit).toBeUndefined();
  });

  it("enforces JWT_SECRET and S3 cross-field requirements", () => {
    expect(() => loadEnv({ JWT_SECRET: "" })).toThrow(
      /JWT_SECRET environment variable is not set\./,
    );
    expect(() => loadEnv({ JWT_SECRET: "secret", PORT: "99999" })).toThrow();
    expect(() =>
      loadEnv({ JWT_SECRET: "secret", S3_ENDPOINT: "https://s3.local" }),
    ).toThrow(
      /S3_BUCKET environment variable is required[\s\S]*S3_ACCESS_KEY_ID environment variable is required[\s\S]*S3_SECRET_ACCESS_KEY environment variable is required/,
    );
  });
});

describe("auth JWT boundary", () => {
  it("round-trips user and guest tokens and rejects invalid secrets", async () => {
    const userId = asUserId(1001);
    const guestId = createGuestId();
    const userToken = await signUserToken(userId, "secret");
    const guestToken = await signGuestToken(guestId, "secret");

    expect(await verifyToken(userToken, "secret")).toEqual({
      kind: "user",
      userId,
    });
    expect(await verifyToken(guestToken, "secret")).toEqual({
      kind: "guest",
      guestId,
    });
    expect(await verifyToken(userToken, "wrong-secret")).toBeNull();
  });
});

describe("http & ArkType schemas", () => {
  it("parses safe integer params and rejects unsafe or non-integer values", () => {
    expect(intParam(" 42 ")).toBe(42);
    expect(intParam("-7")).toBe(-7);
    expect(() => intParam.assert("abc")).toThrow(/Expected an integer/);
    expect(() => intParam.assert("99999999999999999999999")).toThrow(
      /Expected an integer/,
    );
  });

  it("counts Unicode code points for string lengths and validates DTOs", () => {
    const threeChars = unicodeLength(1, 3);
    expect(threeChars.assert("😀😀😀")).toBe("😀😀😀");
    expect(() => threeChars.assert("😀😀😀😀")).toThrow(
      /Expected a string of 1–3 characters/,
    );

    expect(paginationQuery.assert({ skip: "0", take: "30" })).toEqual({
      skip: 0,
      take: 30,
    });
    expect(() => paginationQuery.assert({ take: "31" })).toThrow();

    const userRoom = parseInput(userCreateRoomSchema, {
      hostDeckId: 5,
      actionTime: 60,
    });
    expect(userRoom.hostDeckId).toBe(asDeckId(5));

    try {
      parseInput(guestCreateRoomSchema, {
        name: "Host",
        deck: { characters: [1], cards: [] },
      });
      expect.unreachable("Expected parseInput to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("bad_request");
    }

    expect(
      playerActionResponseSchema.assert({ id: 1, response: "AQID" }),
    ).toEqual({ id: 1, response: "AQID" });
    expect(() =>
      playerActionResponseSchema.assert({ id: 1, response: "not!base64!" }),
    ).toThrow();
  });
});

describe("deck & reference boundaries", () => {
  it("enforces paired characters and cards on updateDeckSchema", () => {
    expect(updateDeckSchema.assert({ name: "Renamed" })).toEqual({
      name: "Renamed",
    });

    const validCards = Array.from({ length: 30 }, () => 312101);
    expect(
      updateDeckSchema.assert({
        characters: [1208, 2504, 1511],
        cards: validCards,
      }),
    ).toEqual({
      characters: [1208, 2504, 1511],
      cards: validCards,
    });

    expect(() =>
      parseInput(updateDeckSchema, { characters: [1208, 2504, 1511] }),
    ).toThrow(/characters and cards must be provided together/);
    expect(() => parseInput(updateDeckSchema, { cards: validCards })).toThrow(
      /characters and cards must be provided together/,
    );
  });

  it("rejects mismatched asset entity kinds in verifyDeck without crashing", async () => {
    DEFAULT_ASSETS_MANAGER.prepareForSync();
    const validCards = Array.from({ length: 30 }, (_, i) =>
      i % 2 === 0 ? 312101 : 312201,
    );

    // Character ID placed in cards must fail with NotFoundError (400), not TypeError (500).
    await expect(
      verifyDeck({
        characters: [1208, 2504, 1511],
        cards: [1208, ...validCards.slice(1)],
      }),
    ).rejects.toMatchObject({
      code: DeckVerificationErrorCode.NotFoundError,
    });

    // Action card ID placed in characters must fail with NotFoundError (400), not pass or crash.
    await expect(
      verifyDeck({
        characters: [312101, 2504, 1511],
        cards: validCards,
      }),
    ).rejects.toBeInstanceOf(DeckVerificationError);
  });

  it("enforces remote vs local rules in resolveReference", () => {
    const localParent = new URL("file:///tmp/presets/live/preset.yml");
    expect(resolveReference("./mod.gts", localParent).href).toBe(
      "file:///tmp/presets/live/mod.gts",
    );

    const remoteParent = new URL("https://example.com/presets/live/preset.yml");
    expect(resolveReference("./plugin.yml", remoteParent).href).toBe(
      "https://example.com/presets/live/plugin.yml",
    );
    expect(resolveReference("/shared/base.yml", remoteParent).href).toBe(
      "https://example.com/shared/base.yml",
    );
    expect(() => resolveReference("/etc/passwd", remoteParent)).not.toThrow();
    expect(() => resolveReference("file:///etc/passwd", remoteParent)).toThrow(
      /Unsupported remote configuration protocol/,
    );
    expect(() => resolveReference("@gi-tcg/core", remoteParent)).toThrow(
      /Remote configuration cannot resolve local packages/,
    );
  });
});
