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

import { createServer } from "node:net";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { hc } from "hono/client";
import { describe, expect, it } from "vitest";
import { renderSchemas, SCHEMA_DIR } from "../scripts/generate-schemas.ts";
import {
  type ApiApp,
  createApiApp,
  createApp,
  createFrontendApp,
  createRuntime,
} from "../src/app.ts";
import { signUserToken } from "../src/auth.ts";
import type { ApiErrorBody } from "../src/contract.ts";
import { runMigrations } from "../src/db.ts";
import { loadEnv } from "../src/env.ts";
import { loadReference, ProfileRegistry } from "../src/profiles/index.ts";
import { presetSchema } from "../src/profiles/schema.ts";

const sampleCards = [
  312101, 312101, 312201, 312201, 312301, 312301, 312401, 312401, 312501,
  312501, 312601, 312601, 312701, 312701, 312102, 312102, 312202, 312202,
  312302, 312302, 312402, 312402, 312502, 312502, 312602, 312602, 312702,
  312702, 312001, 312001,
];

describe("Hono v5 app", () => {
  it("handles API routing, 405 Method Not Allowed, 404 JSON, validation errors, CORS, and profile ETags", async () => {
    const closedSocket = createServer();
    closedSocket.listen(0, "127.0.0.1");
    await once(closedSocket, "listening");
    const closedPort = (closedSocket.address() as { port: number }).port;
    closedSocket.close();
    await once(closedSocket, "close");

    const pgliteDataDir = mkdtempSync(path.join(tmpdir(), "gi-server-test-"));
    const env = loadEnv({
      JWT_SECRET: "test-secret",
      PGLITE_DATA_DIR: pgliteDataDir,
      GH_CLIENT_ID: "test-client-id",
      GH_GET_USER_API_URL: `http://127.0.0.1:${closedPort}/user`,
    });
    await runMigrations({
      databaseUrl: null,
      isProduction: false,
      pgliteDataDir,
    });
    const runtime = await createRuntime(env);
    runtime.github = {
      exchangeCode: async () => ({ id: 1, ghToken: "token" }),
      fetchUser: async () => null,
    };

    try {
      const app = createApp(
        runtime,
        await createFrontendApp(env.isProduction),
      );
      const apiBase = `${WEB_CLIENT_BASE_PATH}api`;

      const hello = await app.request(`${apiBase}/hello`);
      expect(hello.status).toBe(200);
      expect(await hello.text()).toBe("Hello World!");

      const healthz = await app.request(`${apiBase}/healthz`);
      expect(healthz.status).toBe(200);

      const teapot = await app.request(`${apiBase}/teapot`);
      expect(teapot.status).toBe(418);
      expect(await teapot.json()).toEqual({ error: "I'm a teapot~" });

      const methodNotAllowed = await app.request(`${apiBase}/hello`, {
        method: "POST",
      });
      expect(methodNotAllowed.status).toBe(405);
      expect(methodNotAllowed.headers.get("Allow")).toBe("GET, HEAD");
      expect(await methodNotAllowed.json()).toEqual({
        error: "Method Not Allowed",
      });

      const missing = await app.request(`${apiBase}/no-such-endpoint`);
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: "Not Found" });

      const invalidDeck = await app.request(`${apiBase}/decks/version`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "x", characters: [], cards: [] }),
      });
      expect(invalidDeck.status).toBe(400);
      const invalidJson = (await invalidDeck.json()) as ApiErrorBody;
      expect(typeof invalidJson.error).toBe("string");
      expect(invalidJson.code).toBe("validation_error");
      expect(Array.isArray(invalidJson.issues)).toBe(true);
      expect(invalidJson.issues!.length).toBeGreaterThan(0);

      const malformedJson = await app.request(`${apiBase}/decks/version`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{broken",
      });
      expect(malformedJson.status).toBe(400);
      expect(await malformedJson.json()).toEqual({
        error: "Malformed JSON in request body",
      });

      const usersMe = await app.request(`${apiBase}/users/me`);
      expect(usersMe.status).toBe(200);
      expect(await usersMe.json()).toBeNull();

      const currentRoom = await app.request(`${apiBase}/rooms/current`);
      expect(currentRoom.status).toBe(200);
      expect(await currentRoom.json()).toBeNull();

      const usersMePost = await app.request(`${apiBase}/users/me`, {
        method: "POST",
      });
      expect(usersMePost.status).toBe(405);
      expect(usersMePost.headers.get("Allow")).toBe("GET, HEAD, PATCH");

      const gamesUnauth = await app.request(`${apiBase}/games`);
      expect(gamesUnauth.status).toBe(401);

      const gamesPost = await app.request(`${apiBase}/games`, {
        method: "POST",
      });
      expect(gamesPost.status).toBe(405);
      expect(gamesPost.headers.get("Allow")).toBe("GET, HEAD");

      const authMissingCode = await app.request(
        `${apiBase}/auth/github/callback`,
      );
      expect(authMissingCode.status).toBe(400);

      const authLogin = await app.request(
        `${apiBase}/auth/github/login?origin=http://localhost:5173`,
      );
      expect(authLogin.status).toBe(302);
      const authorizeLocation = new URL(authLogin.headers.get("Location")!);
      expect(authorizeLocation.origin).toBe("https://github.com");
      expect(authorizeLocation.searchParams.get("client_id")).toBe(
        "test-client-id",
      );
      const oauthState = authorizeLocation.searchParams.get("state");
      expect(oauthState).toBeTruthy();
      const setCookieHeader = authLogin.headers.get("Set-Cookie") ?? "";
      const stateCookie = setCookieHeader.split(";")[0]!;
      expect(stateCookie).toMatch(/^gh_oauth_state=/);
      expect(setCookieHeader).toContain("HttpOnly");
      expect(setCookieHeader).toContain("SameSite=Lax");

      const authMissingState = await app.request(
        `${apiBase}/auth/github/callback?code=ok`,
        { headers: { Cookie: stateCookie } },
      );
      expect(authMissingState.status).toBe(400);

      const authMissingCookie = await app.request(
        `${apiBase}/auth/github/callback?code=ok&state=${oauthState}`,
      );
      expect(authMissingCookie.status).toBe(401);

      const authWrongState = await app.request(
        `${apiBase}/auth/github/callback?code=ok&state=wrong-state`,
        { headers: { Cookie: stateCookie } },
      );
      expect(authWrongState.status).toBe(401);

      const authCallback = await app.request(
        `${apiBase}/auth/github/callback?code=ok&state=${oauthState}`,
        { headers: { Cookie: stateCookie } },
      );
      expect(authCallback.status).toBe(200);
      expect(authCallback.headers.get("Content-Type") ?? "").toMatch(
        /^text\/html\b/,
      );
      const callbackHtml = await authCallback.text();
      expect(callbackHtml).toContain("if (window.opener)");
      expect(callbackHtml).toContain('"http://localhost:5173"');
      expect(callbackHtml).not.toContain('"*"');

      const userToken = await signUserToken(1, env.jwtSecret);
      const overflowUser = await app.request(`${apiBase}/users/3000000000`, {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      expect(overflowUser.status).toBe(400);

      const emptyDeckPatch = await app.request(`${apiBase}/decks/1`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${userToken}`,
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      expect(emptyDeckPatch.status).toBe(400);

      const upstreamUnavailable = await app.request(`${apiBase}/users/1`, {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      expect(upstreamUnavailable.status).toBe(503);

      const watchableRoom = await runtime.rooms.createRoomFromGuest({
        name: "SpectatedHost",
        deck: { characters: [1208, 2504, 1511], cards: sampleCards },
        watchable: true,
        allowGuest: false,
      });
      const privateGuestRoom = await runtime.rooms.createRoomFromGuest({
        name: "PrivateHost",
        deck: { characters: [1208, 2504, 1511], cards: sampleCards },
        watchable: false,
        allowGuest: false,
      });
      expect(
        (await app.request(`${apiBase}/rooms/${watchableRoom.room.id}`)).status,
      ).toBe(200);
      expect(
        (await app.request(`${apiBase}/rooms/${privateGuestRoom.room.id}`))
          .status,
      ).toBe(401);

      const sseRes = await app.request(
        `${apiBase}/rooms/${watchableRoom.room.id}/players/${watchableRoom.playerId}/notification`,
      );
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get("Cache-Control")).toBe(
        "no-cache, no-transform",
      );
      await sseRes.body?.cancel();

      const preflight = await app.request(`${apiBase}/hello`, {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:5173",
          "Access-Control-Request-Method": "GET",
        },
      });
      expect(preflight.status).toBe(204);

      const profilesRes = await app.request(`${apiBase}/profiles`);
      expect(profilesRes.status).toBe(200);
      const etag = profilesRes.headers.get("ETag");
      expect(etag).toBeTruthy();
      expect(profilesRes.headers.get("Cache-Control")).toBe(
        "public, max-age=300",
      );
      const profilesNotModified = await app.request(`${apiBase}/profiles`, {
        headers: { "If-None-Match": etag! },
      });
      expect(profilesNotModified.status).toBe(304);
    } finally {
      await runtime.disposeStack.disposeAsync();
      rmSync(pgliteDataDir, { recursive: true, force: true });
    }
  }, 20_000);

  it("supports typed hc<ApiApp>() end-to-end flows with in-memory PGlite", async () => {
    const runtime = await createRuntime(
      loadEnv({
        JWT_SECRET: "test-secret",
        PGLITE_DATA_DIR: "memory://",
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
    expect(loginRes.status).toBe(200);
    const { accessToken, userId } = await loginRes.json();
    expect(userId).toBe(42);
    const authHeaders = { Authorization: `Bearer ${accessToken}` };

    const meRes = await client.users.me.$get(undefined, {
      headers: authHeaders,
    });
    expect(meRes.status).toBe(200);
    const me = await meRes.json();
    expect(me?.id).toBe(42);
    expect(me?.name).toBe("Tester");

    const patchUserRes = await client.users.me.$patch(
      { json: { chessboardColor: "#112233", name: "UpdatedTester" } },
      { headers: authHeaders },
    );
    expect(patchUserRes.status).toBe(200);

    const userByIdRes = await client.users[":id"].$get(
      { param: { id: "42" } },
      { headers: authHeaders },
    );
    expect(userByIdRes.status).toBe(200);
    expect((await userByIdRes.json()).chessboardColor).toBe("#112233");

    const validDeck = {
      characters: [1208, 2504, 1511],
      cards: sampleCards,
    };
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
    expect(badDeckRes.status).toBe(400);
    const badDeckBody = (await badDeckRes.json()) as unknown as ApiErrorBody;
    expect(badDeckBody.code).toBe("NotFoundError");

    const createDeckRes = await client.decks.$post(
      { json: { name: "Starter", ...validDeck } },
      { headers: authHeaders },
    );
    expect(createDeckRes.status).toBe(201);
    const createdDeck = await createDeckRes.json();
    expect(createdDeck.code.length).toBeGreaterThan(0);

    const filteredDecksRes = await client.decks.$get(
      {
        query: {
          profileId: runtime.profiles.defaultProfileId,
          take: "100",
        },
      },
      { headers: authHeaders },
    );
    expect(filteredDecksRes.status).toBe(200);
    const filteredDecks = await filteredDecksRes.json();
    expect(filteredDecks.count).toBe(1);
    expect(filteredDecks.data[0]?.id).toBe(createdDeck.id);

    const patchDeckRes = await client.decks[":deckId"].$patch(
      {
        param: { deckId: String(createdDeck.id) },
        json: { name: "RenamedStarter" },
      },
      { headers: authHeaders },
    );
    expect(patchDeckRes.status).toBe(200);
    expect((await patchDeckRes.json()).name).toBe("RenamedStarter");

    const createSecondDeckRes = await client.decks.$post(
      { json: { name: "Temporary", ...validDeck } },
      { headers: authHeaders },
    );
    expect(createSecondDeckRes.status).toBe(201);
    const secondDeck = await createSecondDeckRes.json();
    const deleteDeckRes = await client.decks[":deckId"].$delete(
      { param: { deckId: String(secondDeck.id) } },
      { headers: authHeaders },
    );
    expect(deleteDeckRes.status).toBe(200);

    const createRoomRes = await client.rooms.$post(
      { json: { hostDeckId: createdDeck.id, allowGuest: true } },
      { headers: authHeaders },
    );
    expect(createRoomRes.status).toBe(201);
    const { room } = await createRoomRes.json();
    expect(room.status).toBe("waiting");

    const guestJoinRes = await client.rooms[":roomId"].players.$post({
      param: { roomId: String(room.id) },
      json: { name: "GuestTwo", deck: validDeck },
    });
    expect(guestJoinRes.status).toBe(201);
    const guestJoin = await guestJoinRes.json();
    expect(guestJoin && "accessToken" in guestJoin).toBe(true);
  }, 20_000);

  it("gates /healthz on HEALTHZ_HOST when active rooms remain", async () => {
    const runtime = await createRuntime(
      loadEnv({
        JWT_SECRET: "test-secret",
        PGLITE_DATA_DIR: "memory://",
        HEALTHZ_HOST: "healthcheck.railway.app",
      }),
    );
    await using stack = runtime.disposeStack;
    stack.use(runtime.rooms);

    const api = createApiApp({
      ...runtime,
      coordinator: {
        ...runtime.coordinator,
        probeHealthz: async () => ({ ok: false, activeRooms: 2 }),
      },
    });

    const otherHost = await api.request("/healthz", {
      headers: { Host: "example.com" },
    });
    expect(otherHost.status).toBe(200);

    const probeHost = await api.request("/healthz", {
      headers: { Host: "healthcheck.railway.app" },
    });
    expect(probeHost.status).toBe(503);
  }, 20_000);

  it("serves production static assets, index, and SPA fallback without EISDIR errors", async () => {
    const publicDir = mkdtempSync(path.join(tmpdir(), "gi-public-test-"));
    try {
      await mkdir(path.join(publicDir, "assets"), { recursive: true });
      await writeFile(
        path.join(publicDir, "index.html"),
        "<!doctype html><html><head><!-- server:head --></head><body><!-- server:body --></body></html>",
      );
      await writeFile(
        path.join(publicDir, "assets/app.js"),
        "console.log('ok');",
      );

      const frontendApp = await createFrontendApp(true, publicDir);

      const rootRes = await frontendApp.request(WEB_CLIENT_BASE_PATH);
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers.get("Content-Type") ?? "").toMatch(/^text\/html\b/);
      expect(rootRes.headers.get("Cache-Control")).toBe(
        "public, no-cache, must-revalidate",
      );

      const assetsDirRes = await frontendApp.request(
        `${WEB_CLIENT_BASE_PATH}assets/`,
      );
      expect(assetsDirRes.status).toBe(200);
      expect(assetsDirRes.headers.get("Cache-Control")).toBe(
        "public, no-cache, must-revalidate",
      );

      const assetRes = await frontendApp.request(
        `${WEB_CLIENT_BASE_PATH}assets/app.js`,
      );
      expect(assetRes.status).toBe(200);
      expect(assetRes.headers.get("Cache-Control")).toBe(
        "public, max-age=31536000, immutable",
      );

      const spaRes = await frontendApp.request(
        `${WEB_CLIENT_BASE_PATH}room/123`,
      );
      expect(spaRes.status).toBe(200);
      expect(spaRes.headers.get("Cache-Control")).toBe(
        "public, no-cache, must-revalidate",
      );
    } finally {
      rmSync(publicDir, { recursive: true, force: true });
    }
  });

  it("blocks /auth/dev-login when isProduction is true", async () => {
    const runtime = await createRuntime(
      loadEnv({
        JWT_SECRET: "test-secret",
        PGLITE_DATA_DIR: "memory://",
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
    expect(res.status).toBe(404);
  }, 20_000);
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
      expect(loaded.value.id).toContain("/");
    }

    const registry = await ProfileRegistry.load();
    expect(registry.get("piovium/lianyu-live").profile.id).toBe(
      "piovium/lianyu-live",
    );
    expect(registry.get("piovium/lianyu-s1").profile.id).toBe(
      "piovium/lianyu-s1",
    );
    expect(registry.get("piovium/moyu-s7").profile.id).toBe("piovium/moyu-s7");
  });

  it("keeps checked-in JSON Schemas in sync with ArkType definitions", async () => {
    const rendered = renderSchemas();
    for (const [filename, expected] of Object.entries(rendered)) {
      const actual = await readFile(path.resolve(SCHEMA_DIR, filename), "utf8");
      expect(actual).toBe(expected);
    }
  });
});
