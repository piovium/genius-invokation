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
import { z } from "zod";
import type { AuthMiddleware } from "./auth";
import type { Database } from "./db/client";
import { users } from "./db/schema";
import { DomainError } from "./errors";
import type { GitHubClient, GitHubUser } from "./github";
import {
  type AppEnv,
  unicodeLength,
  userIdParam,
  validationHook,
} from "./http";
import { asUserId, type UserId } from "./ids";

const GITHUB_USER_CACHE_TTL_MS = 5 * 60 * 1000;
const GITHUB_USER_CACHE_MAX_ENTRIES = 2048;

class BoundedTtlCache<K, V> {
  private readonly entries = new Map<
    K,
    { readonly value: V; readonly expiresAt: number }
  >();

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: number,
  ) {}

  get(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt <= performance.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // 刷新插入顺序以近似 LRU 淘汰
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V) {
    this.entries.delete(key);
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) {
        break;
      }
      this.entries.delete(oldest.value);
    }
    this.entries.set(key, {
      value,
      expiresAt: performance.now() + this.ttlMs,
    });
  }

  delete(key: K) {
    this.entries.delete(key);
  }
}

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
export type UpdateUserInfo = z.infer<typeof updateUserInfoSchema>;

const userParamSchema = z.object({ id: userIdParam });

export function createUsersService(deps: {
  db: Database;
  github: GitHubClient;
}) {
  const { db, github } = deps;
  const ghUserCache = new BoundedTtlCache<UserId, GitHubUser>(
    GITHUB_USER_CACHE_MAX_ENTRIES,
    GITHUB_USER_CACHE_TTL_MS,
  );

  async function resolveGitHubUser(
    id: UserId,
    ghToken: string,
  ): Promise<GitHubUser | null> {
    const cached = ghUserCache.get(id);
    if (cached) {
      return cached;
    }
    const fetched = await github.fetchUser(ghToken);
    if (!fetched) {
      ghUserCache.delete(id);
      return null;
    }
    ghUserCache.set(id, fetched);
    return fetched;
  }

  async function findById(id: UserId): Promise<UserInfo | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!row || !row.ghToken) {
      return null;
    }
    const ghUser = await resolveGitHubUser(id, row.ghToken);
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

  async function upsertUser(id: UserId, ghToken: string): Promise<void> {
    ghUserCache.delete(id);
    await db
      .insert(users)
      .values({ id, ghToken })
      .onConflictDoUpdate({ target: users.id, set: { ghToken } });
  }

  async function updateUserInfo(
    id: UserId,
    patch: UpdateUserInfo,
  ): Promise<void> {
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
