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

import console from "node:console";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Auth } from "./auth.ts";
import type { Database } from "./db/client.ts";
import { users } from "./db/schema.ts";
import { httpError } from "./errors.ts";
import { intParam, unicodeLength, validate } from "./validation.ts";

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

const userIdParamSchema = z.object({ id: intParam });

export async function findUserById(
  db: Database,
  getUserApiUrl: string,
  id: number,
): Promise<UserInfo | null> {
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!user) {
    return null;
  }
  const response = await fetch(getUserApiUrl, {
    headers: {
      Authorization: `Bearer ${user.ghToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  const data = (await response.json().catch(() => null)) as {
    login?: string;
    name?: string;
    avatar_url?: string;
  } | null;
  if (response.status !== 200 || !data?.login || !data.avatar_url) {
    console.error("Get User detail failure", response.status, data);
    return null;
  }
  return {
    id: user.id,
    login: data.login,
    name: user.name || data.name,
    avatarUrl: data.avatar_url,
    chessboardColor: user.chessboardColor ?? null,
  };
}

export async function upsertUser(db: Database, id: number, ghToken: string) {
  await db
    .insert(users)
    .values({ id, ghToken })
    .onConflictDoUpdate({ target: users.id, set: { ghToken } });
}

export function createUsersRoutes(deps: {
  db: Database;
  getUserApiUrl: string;
  auth: Auth;
}) {
  return new Hono()
    .get("/me", async (c) => {
      const userId = await deps.auth.getUserId(c);
      if (userId === null) {
        return c.json(null);
      }
      const user = await findUserById(deps.db, deps.getUserApiUrl, userId);
      if (!user) {
        throw httpError(404);
      }
      return c.json(user);
    })
    .use(deps.auth.requireUser)
    .patch("/me", validate("json", updateUserInfoSchema), async (c) => {
      const input = c.req.valid("json");
      const userId = c.var.userId;
      if (
        typeof input.name === "undefined" &&
        typeof input.chessboardColor === "undefined"
      ) {
        const [existing] = await deps.db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, userId));
        if (!existing) {
          throw httpError(404, "User not found");
        }
        return c.body(null, 200);
      }
      const [updated] = await deps.db
        .update(users)
        .set(input)
        .where(eq(users.id, userId))
        .returning({ id: users.id });
      if (!updated) {
        throw httpError(404, "User not found");
      }
      return c.body(null, 200);
    })
    .get("/:id", validate("param", userIdParamSchema), async (c) => {
      const user = await findUserById(
        deps.db,
        deps.getUserApiUrl,
        c.req.valid("param").id,
      );
      if (!user) {
        throw httpError(404);
      }
      return c.json(user);
    });
}
