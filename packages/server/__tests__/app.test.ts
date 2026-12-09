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

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { runMigrations } from "../src/db/client.ts";
import { loadEnv } from "../src/env.ts";
import { createFrontendApp } from "../src/frontend.ts";
import { asUserId } from "../src/ids.ts";
import { loadReference } from "../src/profiles/reference.ts";
import { presetSchema } from "../src/profiles/schema.ts";
import { createRuntime } from "../src/runtime.ts";

describe("Hono v5 app", () => {
  it("handles API routing, 405 Method Not Allowed, 404 JSON, validation errors, CORS, and profile ETags", async () => {
    const pgliteDataDir = mkdtempSync(path.join(tmpdir(), "gi-server-test-"));
    const env = loadEnv({
      JWT_SECRET: "test-secret",
      PGLITE_DATA_DIR: pgliteDataDir,
    });
    await runMigrations({
      databaseUrl: null,
      isProduction: false,
      pgliteDataDir,
    });
    const runtime = await createRuntime(env);
    runtime.github = {
      exchangeCode: async () => ({ id: asUserId(1), ghToken: "token" }),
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
      const invalidJson = (await invalidDeck.json()) as { error?: unknown };
      expect(typeof invalidJson.error).toBe("string");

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

      const authCallback = await app.request(
        `${apiBase}/auth/github/callback?code=ok`,
      );
      expect(authCallback.status).toBe(200);
      expect(authCallback.headers.get("Content-Type") ?? "").toMatch(
        /^text\/html\b/,
      );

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
      expect(loaded.value.id).toContain("/");
    }
  });
});
