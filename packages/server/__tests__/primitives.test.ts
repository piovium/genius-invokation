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

import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { describe, expect, it } from "vitest";
import {
  signGuestToken,
  signUserToken,
  verifyToken,
} from "../src/domains/auth.ts";
import { updateDeckSchema } from "../src/domains/decks/index.ts";
import {
  DeckVerificationError,
  DeckVerificationErrorCode,
  verifyDeck,
} from "../src/domains/decks/verify.ts";
import { loadReference, resolveReference } from "../src/domains/profiles/reference.ts";
import { presetSchema } from "../src/domains/profiles/schema.ts";
import {
  guestCreateRoomSchema,
  playerActionResponseSchema,
  userCreateRoomSchema,
} from "../src/domains/rooms/types.ts";
import { loadEnv } from "../src/infra/env.ts";
import { DomainError } from "../src/infra/errors.ts";
import {
  deckIdParam,
  gameIdParam,
  intParam,
  paginationQuery,
  parseInput,
  roomIdParam,
  unicodeLength,
  userIdParam,
} from "../src/infra/http.ts";
import { asDeckId, asUserId, createGuestId, isGuestId } from "../src/infra/ids.ts";
import { TaskScope } from "../src/infra/tasks.ts";
import {
  isSsePayloadType,
  RPC_GRACE_SECONDS,
  SSE_PAYLOAD_TYPES,
} from "../src/protocol.ts";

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

  it("allows dev JWT fallback outside production and enforces JWT_SECRET in production", () => {
    const devFallback = loadEnv({});
    expect(devFallback.jwtSecret.length).toBeGreaterThan(0);
    expect(devFallback.isProduction).toBe(false);

    expect(() => loadEnv({ NODE_ENV: "production", JWT_SECRET: "" })).toThrow(
      /JWT_SECRET environment variable is not set\./,
    );
    expect(() => loadEnv({ NODE_ENV: "production" })).toThrow(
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
    for (const schema of [userIdParam, deckIdParam, gameIdParam, roomIdParam]) {
      expect(() => schema.assert("0")).toThrow();
      expect(() => schema.assert("-1")).toThrow();
      expect(() => schema.assert("3000000000")).toThrow();
    }
    expect(() =>
      parseInput(userCreateRoomSchema, { hostDeckId: 3_000_000_000 }),
    ).toThrow();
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

    expect(() => parseInput(updateDeckSchema, {})).toThrow(
      /At least one field must be provided/,
    );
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

    // Unknown IDs must resolve from preloaded official assets as NotFoundError without external fetch.
    await expect(
      verifyDeck({
        characters: [9_999_999, 2504, 1511],
        cards: validCards,
      }),
    ).rejects.toMatchObject({
      code: DeckVerificationErrorCode.NotFoundError,
    });
    await expect(
      verifyDeck({
        characters: [1208, 2504, 1511],
        cards: [9_999_999, ...validCards.slice(1)],
      }),
    ).rejects.toMatchObject({
      code: DeckVerificationErrorCode.NotFoundError,
    });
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
    const tempPkgRoot = mkdtempSync(path.join(tmpdir(), "gi-ref-resolve-"));
    try {
      const pkgDir = path.join(tempPkgRoot, "node_modules", "custom-preset-pkg");
      mkdirSync(pkgDir, { recursive: true });
      writeFileSync(
        path.join(pkgDir, "package.json"),
        JSON.stringify({
          name: "custom-preset-pkg",
          exports: { "./preset.yml": "./preset.yml" },
        }),
      );
      writeFileSync(
        path.join(pkgDir, "preset.yml"),
        "$schema_version: 1\nid: custom/pkg\nname: Custom\nversion: v5.8.0\n",
      );
      const resolvedPkgUrl = resolveReference(
        "custom-preset-pkg/preset.yml",
        pathToFileURL(path.join(tempPkgRoot, "entry.yml")),
      );
      expect(resolvedPkgUrl.href).toBe(
        pathToFileURL(path.join(realpathSync(pkgDir), "preset.yml")).href,
      );
    } finally {
      rmSync(tempPkgRoot, { recursive: true, force: true });
    }
    expect(() => resolveReference("@gi-tcg/core", remoteParent)).toThrow(
      /Remote configuration cannot resolve local packages/,
    );
  });

  it("uses post-redirect extension and blocks redirects to remote executable configs", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/latest") {
        res.statusCode = 302;
        res.setHeader("Location", "/v1/preset.yml");
        res.end();
        return;
      }
      if (req.url === "/v1/preset.yml") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/yaml");
        res.end(
          "$schema_version: 1\nid: example/redirected\nname: Redirected\nversion: v5.8.0\n",
        );
        return;
      }
      if (req.url === "/sneaky") {
        res.statusCode = 302;
        res.setHeader("Location", "/evil.js");
        res.end();
        return;
      }
      if (req.url === "/evil.js") {
        res.statusCode = 200;
        res.end("export default {};\n");
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const base = new URL(`http://127.0.0.1:${port}/`);
    try {
      const loaded = await loadReference("/latest", base, presetSchema);
      expect(loaded.value.id).toBe("example/redirected");
      expect(loaded.source.pathname).toBe("/v1/preset.yml");

      await expect(loadReference("/sneaky", base, presetSchema)).rejects.toThrow(
        /Remote executable configuration is not supported/,
      );
    } finally {
      server.close();
      await once(server, "close");
    }
  });
});

describe("protocol", () => {
  it("exports grace window and SSE payload type guards", () => {
    expect(RPC_GRACE_SECONDS).toBe(2);
    for (const type of SSE_PAYLOAD_TYPES) {
      expect(isSsePayloadType(type)).toBe(true);
    }
    expect(isSsePayloadType("unknown")).toBe(false);
    expect(isSsePayloadType(null)).toBe(false);
  });
});
