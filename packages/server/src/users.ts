// Copyright (C) 2024-2025 Guyutongxue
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

import { sValidator } from "@hono/standard-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { LRUCache } from "lru-cache";
import { z } from "zod";
import type { AuthMiddleware } from "./auth.ts";
import type { Database } from "./db/client.ts";
import { users } from "./db/schema.ts";
import { DomainError } from "./errors.ts";
import type { GitHubClient, GitHubUser } from "./github.ts";
import {
  type AppEnv,
  unicodeLength,
  userIdParam,
  validationHook,
} from "./http.ts";
import { asUserId, type UserId } from "./ids.ts";

const GITHUB_USER_CACHE_TTL_MS = 5 * 60 * 1000;
const GITHUB_USER_CACHE_MAX_ENTRIES = 2048;

export interface UserInfo {
  id: UserId;
  login: string;
  name?: string;
  avatarUrl: string;
  chessboardColor?: string | null;
}

const updateUserInfoSchema = z.object({
  chessboardColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .optional(),
  name: unicodeLength(1, 64).optional(),
});

const userParamSchema = z.object({ id: userIdParam });

export function createUsersService(deps: {
  db: Database;
  github: GitHubClient;
}) {
  const { db, github } = deps;
  const ghUserCache = new LRUCache<UserId, GitHubUser, string>({
    max: GITHUB_USER_CACHE_MAX_ENTRIES,
    ttl: GITHUB_USER_CACHE_TTL_MS,
    fetchMethod: async (_id, _stale, { context }) =>
      (await github.fetchUser(context)) ?? undefined,
  });

  async function findById(id: UserId): Promise<UserInfo | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!row || !row.ghToken) {
      return null;
    }
    const ghUser = await ghUserCache.fetch(id, { context: row.ghToken });
    if (!ghUser) {
      return null;
    }
    return {
      id: asUserId(row.id),
      login: ghUser.login,
      name: row.name || ghUser.name || undefined,
      avatarUrl: ghUser.avatarUrl,
      chessboardColor: row.chessboardColor ?? null,
    };
  }

  async function upsertUser(id: UserId, ghToken: string) {
    ghUserCache.delete(id);
    await db
      .insert(users)
      .values({ id, ghToken })
      .onConflictDoUpdate({ target: users.id, set: { ghToken } });
  }

  async function updateUserInfo(
    id: UserId,
    patch: z.infer<typeof updateUserInfoSchema>,
  ) {
    if (
      typeof patch.name === "undefined" &&
      typeof patch.chessboardColor === "undefined"
    ) {
      const [existing] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, id));
      if (!existing) {
        throw new DomainError("not_found", "User not found");
      }
      return;
    }
    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, id))
      .returning({ id: users.id });
    if (!updated) {
      throw new DomainError("not_found", "User not found");
    }
  }

  return { findById, upsertUser, updateUserInfo };
}

export type UsersService = ReturnType<typeof createUsersService>;

export function createUsersRoutes(deps: {
  users: UsersService;
  auth: AuthMiddleware;
}) {
  const { users: usersService, auth } = deps;

  return new Hono<AppEnv>()
    .get("/me", async (c) => {
      if (c.var.principal?.kind !== "user") {
        return c.json(null);
      }
      const user = await usersService.findById(c.var.principal.userId);
      if (!user) {
        throw new DomainError("not_found");
      }
      return c.json(user);
    })
    .use(auth.requireUser)
    .patch(
      "/me",
      sValidator("json", updateUserInfoSchema, validationHook),
      async (c) => {
        await usersService.updateUserInfo(c.var.userId, c.req.valid("json"));
        return c.body(null, 200);
      },
    )
    .get("/:id", sValidator("param", userParamSchema, validationHook), async (c) => {
      const { id } = c.req.valid("param");
      const user = await usersService.findById(id);
      if (!user) {
        throw new DomainError("not_found");
      }
      return c.json(user);
    });
}
