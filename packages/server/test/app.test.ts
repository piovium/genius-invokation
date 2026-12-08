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
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { Hono } from "hono";
import { createApp } from "../src/app.ts";
import { loadEnv } from "../src/env.ts";
import { asUserId } from "../src/ids.ts";
import { ProfileRegistry } from "../src/profiles/index.ts";
import { loadReference } from "../src/profiles/reference.ts";
import { presetSchema } from "../src/profiles/schema.ts";
import type { ServerRuntime } from "../src/runtime.ts";
import { TaskScope } from "../src/tasks.ts";

async function createTestApp() {
  const env = loadEnv({ JWT_SECRET: "test-secret" });
  const profiles = await ProfileRegistry.load();

  const runtime = {
    env,
    db: {} as ServerRuntime["db"],
    tasks: new TaskScope(),
    coordinator: {
      isDeploying: async () => false,
      trackActiveRoom: async () => {},
      untrackActiveRoom: async () => {},
      probeHealthz: async () => ({ ok: true as const }),
    },
    github: {
      exchangeCode: async () => ({ id: asUserId(1), ghToken: "token" }),
      fetchUser: async () => null,
    },
    profiles,
    users: {
      findById: async () => null,
      upsertUser: async () => {},
      updateUserInfo: async () => {},
    },
    decks: {
      deckToCode: async () => {
        throw new Error("unused");
      },
      createDeck: async () => {
        throw new Error("unused");
      },
      getAllDecks: async () => ({ data: [], count: 0 }),
      getDeck: async () => null,
      updateDeck: async () => {
        throw new Error("unused");
      },
      deleteDeck: async () => {},
    },
    games: {
      addGame: async () => {
        throw new Error("unused");
      },
      getAllGames: async () => ({ data: [], count: 0 }),
      getGame: async () => null,
      getGamesForUser: async () => ({ data: [], count: 0 }),
    },
    rooms: {
      getAllRooms: () => [],
      currentRoom: () => null,
      getRoom: () => {
        throw new Error("unused");
      },
      getRoomGameLog: () => {
        throw new Error("unused");
      },
      getRoomGameLogJson: () => {
        throw new Error("unused");
      },
      deleteRoom: () => {},
      createRoomFromUser: async () => {
        throw new Error("unused");
      },
      createRoomFromGuest: async () => {
        throw new Error("unused");
      },
      joinRoomFromUser: async () => {},
      joinRoomFromGuest: async () => {
        throw new Error("unused");
      },
      prepareNotification: () => {
        throw new Error("unused");
      },
      receivePlayerResponse: () => {},
      receivePlayerGiveUp: () => {},
    } as unknown as ServerRuntime["rooms"],
    disposeStack: new AsyncDisposableStack(),
  } satisfies ServerRuntime;

  return createApp(
    runtime,
    new Hono().get("*", (c) => c.html("SPA")),
  );
}

describe("Hono v5 app", () => {
  it("handles API routing, 405 Method Not Allowed, 404 JSON, validation errors, CORS, and profile ETags", async () => {
    const app = await createTestApp();
    const apiBase = `${WEB_CLIENT_BASE_PATH}api`;

    const hello = await app.request(`${apiBase}/hello`);
    assert.equal(hello.status, 200);
    assert.equal(await hello.text(), "Hello World!");

    const teapot = await app.request(`${apiBase}/teapot`);
    assert.equal(teapot.status, 418);
    assert.deepEqual(await teapot.json(), { error: "I'm a teapot~" });

    const methodNotAllowed = await app.request(`${apiBase}/hello`, {
      method: "POST",
    });
    assert.equal(methodNotAllowed.status, 405);
    assert.equal(methodNotAllowed.headers.get("Allow"), "GET, HEAD");
    assert.deepEqual(await methodNotAllowed.json(), {
      error: "Method Not Allowed",
    });

    const missing = await app.request(`${apiBase}/no-such-endpoint`);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: "Not Found" });

    const invalidDeck = await app.request(`${apiBase}/decks/version`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "x", characters: [], cards: [] }),
    });
    assert.equal(invalidDeck.status, 400);
    const invalidJson = (await invalidDeck.json()) as { error?: unknown };
    assert.equal(typeof invalidJson.error, "string");

    const malformedJson = await app.request(`${apiBase}/decks/version`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{broken",
    });
    assert.equal(malformedJson.status, 400);
    assert.deepEqual(await malformedJson.json(), {
      error: "Malformed JSON in request body",
    });

    const usersMe = await app.request(`${apiBase}/users/me`);
    assert.equal(usersMe.status, 200);
    assert.equal(await usersMe.json(), null);

    const currentRoom = await app.request(`${apiBase}/rooms/current`);
    assert.equal(currentRoom.status, 200);
    assert.equal(await currentRoom.json(), null);

    const usersMePost = await app.request(`${apiBase}/users/me`, {
      method: "POST",
    });
    assert.equal(usersMePost.status, 405);
    assert.equal(usersMePost.headers.get("Allow"), "GET, HEAD, PATCH");

    const gamesUnauth = await app.request(`${apiBase}/games`);
    assert.equal(gamesUnauth.status, 401);

    const gamesPost = await app.request(`${apiBase}/games`, { method: "POST" });
    assert.equal(gamesPost.status, 405);
    assert.equal(gamesPost.headers.get("Allow"), "GET, HEAD");

    const authMissingCode = await app.request(`${apiBase}/auth/github/callback`);
    assert.equal(authMissingCode.status, 400);

    const authCallback = await app.request(
      `${apiBase}/auth/github/callback?code=ok`,
    );
    assert.equal(authCallback.status, 200);
    assert.match(authCallback.headers.get("Content-Type") ?? "", /^text\/html\b/);

    const preflight = await app.request(`${apiBase}/hello`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
      },
    });
    assert.equal(preflight.status, 204);

    const profilesRes = await app.request(`${apiBase}/profiles`);
    assert.equal(profilesRes.status, 200);
    const etag = profilesRes.headers.get("ETag");
    assert.ok(etag);
    assert.equal(
      profilesRes.headers.get("Cache-Control"),
      "public, max-age=300",
    );
    const profilesNotModified = await app.request(`${apiBase}/profiles`, {
      headers: { "If-None-Match": etag },
    });
    assert.equal(profilesNotModified.status, 304);
  });
});

describe("Profile presets", () => {
  it("validates bundled preset manifests with ArkType schemas", async () => {
    for (const rel of [
      "lianyu/live/preset.yml",
      "lianyu/s1/preset.yml",
      "moyu-s7/preset.yml",
    ]) {
      const url = pathToFileURL(
        path.resolve(import.meta.dirname, "../presets", rel),
      );
      const loaded = await loadReference(
        `./${path.basename(rel)}`,
        url,
        presetSchema,
      );
      assert.ok(loaded.value.id.includes("/"));
    }
  });
});
