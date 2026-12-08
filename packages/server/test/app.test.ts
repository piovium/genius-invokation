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
import { MetricsCollector } from "../src/metrics.ts";
import { loadReference } from "../src/profiles/reference.ts";
import { presetSchema } from "../src/profiles/schema.ts";
import type { ServerRuntime } from "../src/runtime.ts";
import { TaskScope } from "../src/tasks.ts";

function createTestApp() {
  const env = loadEnv({ JWT_SECRET: "test-secret" });
  const metrics = new MetricsCollector();
  metrics.setRoomMetricsProvider(() => ({
    activeRooms: 2,
    roomPlayers: 3,
    roomsByStatus: { waiting: 1, playing: 1, finished: 0 },
  }));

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
    profiles: {
      list: () => ({ defaultProfileId: "official/v7.2.0", profiles: [] }),
      get: () => {
        throw new Error("missing");
      },
    } as unknown as ServerRuntime["profiles"],
    metrics,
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

describe("Hono v5 app & metrics", () => {
  it("handles API routing, 405 Method Not Allowed, 404 JSON, validation errors, CORS, and metrics", async () => {
    const app = createTestApp();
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
    const invalidJson = await invalidDeck.json();
    assert.equal(typeof invalidJson, "object");

    const preflight = await app.request(`${apiBase}/hello`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
      },
    });
    assert.equal(preflight.status, 204);

    const metrics = await app.request("/metrics");
    assert.equal(metrics.status, 200);
    const body = await metrics.text();
    assert.match(body, /gi_rooms_active 2/);
    assert.match(body, /gi_players_in_active_rooms 3/);
    assert.match(body, /gi_rooms\{status="waiting"\} 1/);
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
