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
import type { GitHubClient, GitHubUser } from "./github";
import {
  AppError,
  type AppEnv,
  intParam,
  unicodeLength,
  validationHook,
} from "./http";

const GITHUB_USER_CACHE_TTL_MS = 5 * 60 * 1000;

export interface UserInfo {
  id: number;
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

const userIdParam = z.object({ id: intParam });

export function createUsersModule(deps: {
  db: Database;
  github: GitHubClient;
  auth: AuthMiddleware;
}) {
  const { db, github, auth } = deps;
  const ghUserCache = new Map<
    number,
    { readonly user: GitHubUser; readonly expiresAt: number }
  >();

  async function resolveGitHubUser(
    id: number,
    ghToken: string,
  ): Promise<GitHubUser | null> {
    const cached = ghUserCache.get(id);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.user;
    }
    const fetched = await github.fetchUser(ghToken);
    if (!fetched) {
      ghUserCache.delete(id);
      return null;
    }
    ghUserCache.set(id, {
      user: fetched,
      expiresAt: Date.now() + GITHUB_USER_CACHE_TTL_MS,
    });
    return fetched;
  }

  async function findById(id: number): Promise<UserInfo | null> {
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
      id: row.id,
      login: ghUser.login,
      name: row.name || ghUser.name || undefined,
      avatarUrl: ghUser.avatarUrl,
      chessboardColor: row.chessboardColor ?? null,
    };
  }

  async function upsertUser(id: number, ghToken: string): Promise<void> {
    ghUserCache.delete(id);
    await db
      .insert(users)
      .values({ id, ghToken })
      .onConflictDoUpdate({ target: users.id, set: { ghToken } });
  }

  async function updateUserInfo(
    id: number,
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
        throw new AppError(404, "User not found");
      }
      return;
    }
    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, id))
      .returning({ id: users.id });
    if (!updated) {
      throw new AppError(404, "User not found");
    }
  }

  const routes = new Hono<AppEnv>()
    .get("/me", async (c) => {
      if (c.var.principal?.kind !== "user") {
        return c.json(null);
      }
      const user = await findById(c.var.principal.userId);
      if (!user) {
        throw new AppError(404);
      }
      return c.json(user);
    })
    .use(auth.requireUser)
    .patch(
      "/me",
      sValidator("json", updateUserInfoSchema, validationHook),
      async (c) => {
        await updateUserInfo(c.var.userId, c.req.valid("json"));
        return c.body(null, 200);
      },
    )
    .get("/:id", sValidator("param", userIdParam, validationHook), async (c) => {
      const { id } = c.req.valid("param");
      const user = await findById(id);
      if (!user) {
        throw new AppError(404);
      }
      return c.json(user);
    });

  return { findById, upsertUser, updateUserInfo, routes };
}

export type UsersModule = ReturnType<typeof createUsersModule>;
