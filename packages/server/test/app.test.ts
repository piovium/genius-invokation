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
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import {
  DEFAULT_ASSETS_MANAGER,
  type CharacterRawData,
  type EntityRawData,
} from "@gi-tcg/assets-manager";
import { CURRENT_VERSION } from "@gi-tcg/core";
import getData from "@gi-tcg/data";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { Hono } from "hono";
import { hc } from "hono/client";
import { renderSchemas, SCHEMA_DIR } from "../scripts/generate-schemas.ts";
import { type ApiApp, createApiApp, createApp } from "../src/app.ts";
import type { ApiErrorBody } from "../src/contract.ts";
import { loadEnv } from "../src/env.ts";
import { asUserId } from "../src/ids.ts";
import { loadReference } from "../src/profiles/reference.ts";
import { presetSchema } from "../src/profiles/schema.ts";
import { createRuntime } from "../src/runtime.ts";

async function findValidDeck() {
  DEFAULT_ASSETS_MANAGER.prepareForSync();
  const data = getData(CURRENT_VERSION);
  const characters: number[] = [];
  for (const id of data.characters.keys()) {
    const raw = (await DEFAULT_ASSETS_MANAGER.getData(id)) as
      | CharacterRawData
      | undefined;
    if (raw && typeof raw.shareId === "number") {
      characters.push(id);
    }
    if (characters.length === 3) {
      break;
    }
  }
  const cards: number[] = [];
  for (const id of data.entities.keys()) {
    const raw = (await DEFAULT_ASSETS_MANAGER.getData(id)) as
      | EntityRawData
      | undefined;
    if (
      raw &&
      typeof raw.shareId === "number" &&
      raw.relatedCharacterId === null &&
      raw.relatedCharacterTags.length === 0 &&
      raw.tags.length === 0
    ) {
      cards.push(id, id);
    }
    if (cards.length === 30) {
      break;
    }
  }
  assert.equal(characters.length, 3);
  assert.equal(cards.length, 30);
  return { characters, cards };
}

describe("Hono v5 app & PGlite integration", () => {
  it("handles API routing, 405 Method Not Allowed, 404 JSON, validation errors, CORS, and profile ETags", async () => {
    const runtime = await createRuntime(
      loadEnv({
        JWT_SECRET: "test-secret",
        PGLITE_DATA_DIR: "memory://",
        NODE_TEST_CONTEXT: "1",
      }),
    );
    await using stack = runtime.disposeStack;
    stack.use(runtime.rooms);

    const app = createApp(
      {
        ...runtime,
        github: {
          exchangeCode: async () => ({ id: asUserId(1), ghToken: "token" }),
          fetchUser: async () => null,
        },
      },
      new Hono().get("*", (c) => c.html("SPA")),
    );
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
    const invalidJson = (await invalidDeck.json()) as ApiErrorBody;
    assert.equal(invalidJson.code, "validation_error");
    assert.equal(typeof invalidJson.error, "string");
    assert.ok(Array.isArray(invalidJson.issues) && invalidJson.issues.length > 0);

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

  it("supports typed hc<ApiApp>() end-to-end flows with real PGlite persistence", async () => {
    const runtime = await createRuntime(
      loadEnv({
        JWT_SECRET: "test-secret",
        PGLITE_DATA_DIR: "memory://",
        NODE_TEST_CONTEXT: "1",
      }),
    );
    await using stack = runtime.disposeStack;
    stack.use(runtime.rooms);

    const apiApp = createApiApp(runtime);
    const client = hc<ApiApp>("http://localhost", {
      fetch: (input: string | URL | Request, init?: RequestInit) =>
        apiApp.request(input, init),
    });

    const loginRes = await client.auth["dev-login"].$post({
      json: { id: 42, name: "Tester" },
    });
    assert.equal(loginRes.status, 200);
    const { accessToken, userId } = await loginRes.json();
    assert.equal(userId, 42);
    const authHeaders = { Authorization: `Bearer ${accessToken}` };

    const meRes = await client.users.me.$get(undefined, {
      headers: authHeaders,
    });
    assert.equal(meRes.status, 200);
    const me = await meRes.json();
    assert.equal(me?.id, 42);
    assert.equal(me?.name, "Tester");

    const patchUserRes = await client.users.me.$patch(
      { json: { chessboardColor: "#112233", name: "UpdatedTester" } },
      { headers: authHeaders },
    );
    assert.equal(patchUserRes.status, 200);

    const userByIdRes = await client.users[":id"].$get(
      { param: { id: "42" } },
      { headers: authHeaders },
    );
    assert.equal(userByIdRes.status, 200);
    assert.equal((await userByIdRes.json()).chessboardColor, "#112233");

    const validDeck = await findValidDeck();
    const badDeckRes = await client.decks.$post(
      {
        json: {
          name: "Bad",
          characters: [9999991, 9999992, 9999993],
          cards: validDeck.cards,
        },
      },
      { headers: authHeaders },
    );
    assert.equal(badDeckRes.status, 400);
    const badDeckBody = (await badDeckRes.json()) as unknown as ApiErrorBody;
    assert.equal(badDeckBody.code, "NotFoundError");

    const createDeckRes = await client.decks.$post(
      { json: { name: "Starter", ...validDeck } },
      { headers: authHeaders },
    );
    assert.equal(createDeckRes.status, 201);
    const createdDeck = await createDeckRes.json();
    assert.ok(createdDeck.code.length > 0);

    const filteredDecksRes = await client.decks.$get(
      {
        query: {
          profileId: runtime.profiles.defaultProfileId,
          take: "100",
        },
      },
      { headers: authHeaders },
    );
    assert.equal(filteredDecksRes.status, 200);
    const filteredDecks = await filteredDecksRes.json();
    assert.equal(filteredDecks.count, 1);
    assert.equal(filteredDecks.data[0]?.id, createdDeck.id);

    const patchDeckRes = await client.decks[":deckId"].$patch(
      {
        param: { deckId: String(createdDeck.id) },
        json: { name: "RenamedStarter" },
      },
      { headers: authHeaders },
    );
    assert.equal(patchDeckRes.status, 200);
    assert.equal((await patchDeckRes.json()).name, "RenamedStarter");

    const createSecondDeckRes = await client.decks.$post(
      { json: { name: "Temporary", ...validDeck } },
      { headers: authHeaders },
    );
    assert.equal(createSecondDeckRes.status, 201);
    const secondDeck = await createSecondDeckRes.json();
    const deleteDeckRes = await client.decks[":deckId"].$delete(
      { param: { deckId: String(secondDeck.id) } },
      { headers: authHeaders },
    );
    assert.equal(deleteDeckRes.status, 200);

    const createRoomRes = await client.rooms.$post(
      { json: { hostDeckId: createdDeck.id, allowGuest: true } },
      { headers: authHeaders },
    );
    assert.equal(createRoomRes.status, 201);
    const { room } = await createRoomRes.json();
    assert.equal(room.status, "waiting");

    const guestJoinRes = await client.rooms[":roomId"].players.$post({
      param: { roomId: String(room.id) },
      json: { name: "GuestTwo", deck: validDeck },
    });
    assert.equal(guestJoinRes.status, 201);
    const guestJoin = await guestJoinRes.json();
    assert.ok(guestJoin && "accessToken" in guestJoin);
  });

  it("blocks /auth/dev-login when isProduction is true", async () => {
    const runtime = await createRuntime(
      loadEnv({
        JWT_SECRET: "test-secret",
        PGLITE_DATA_DIR: "memory://",
        NODE_TEST_CONTEXT: "1",
      }),
    );
    await using stack = runtime.disposeStack;
    stack.use(runtime.rooms);

    const prodApi = createApiApp({
      ...runtime,
      env: { ...runtime.env, isProduction: true },
    });
    const res = await prodApi.request("/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: 1, name: "Blocked" }),
    });
    assert.equal(res.status, 404);
  });
});

describe("Profile presets & generated JSON Schemas", () => {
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

  it("keeps checked-in JSON Schemas in sync with ArkType definitions", async () => {
    const rendered = renderSchemas();
    for (const [filename, expected] of Object.entries(rendered)) {
      const actual = await readFile(path.resolve(SCHEMA_DIR, filename), "utf8");
      assert.equal(actual, expected, `${filename} is out of date`);
    }
  });
});
