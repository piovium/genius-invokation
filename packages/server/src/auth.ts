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
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { sign, verify } from "hono/jwt";
import type { JWTPayload } from "hono/utils/jwt/types";
import { type } from "arktype";
import type { Database } from "./db/client.ts";
import { users } from "./db/schema.ts";
import { httpError, isGuestId, unicodeLength, validate } from "./http.ts";

const JWT_ALG = "HS256";
const JWT_EXPIRATION_SECONDS = 42 * 24 * 60 * 60;
const GITHUB_CACHE_TTL_MS = 5 * 60 * 1000;
const GITHUB_CACHE_MAX = 512;

interface GitHubOptions {
  clientId?: string;
  clientSecret?: string;
  codeExchangeUrl: string;
  getUserApiUrl: string;
}

interface UserInfo {
  id: number;
  login: string;
  name?: string;
  avatarUrl: string;
  chessboardColor?: string | null;
}

interface GitHubUserResponse {
  id?: number;
  login?: string;
  name?: string;
  avatar_url?: string;
  message?: string;
}

const gitHubUserCache = new Map<
  string,
  { expiresAt: number; data: GitHubUserResponse }
>();

const githubCallbackSchema = type({ code: "string > 0" });
const userIdParamSchema = type({ id: "string.integer.parse" });
const updateUserInfoSchema = type({
  "+": "delete",
  "chessboardColor?": "/^#[0-9a-fA-F]{6}$/ | null",
  "name?": unicodeLength(1, 64),
}).narrow((v, ctx) => !Array.isArray(v) || ctx.mustBe("an object"));

const isUserJwtPayload = (
  payload: JWTPayload,
): payload is JWTPayload & { user: 1; sub: number } =>
  payload.user === 1 && typeof payload.sub === "number";

const isGuestJwtPayload = (
  payload: JWTPayload,
): payload is JWTPayload & { sub: string } => isGuestId(payload.sub);

const extractBearerToken = (c: Context) => {
  const header = c.req.header("Authorization");
  return header?.startsWith("Bearer ") ? header.slice(7) : null;
};

async function fetchGitHubUser(getUserApiUrl: string, token: string) {
  const cacheKey = `${getUserApiUrl}\n${token}`;
  const cached = gitHubUserCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    gitHubUserCache.delete(cacheKey);
    gitHubUserCache.set(cacheKey, cached);
    return { status: 200, ok: true, data: cached.data };
  }
  gitHubUserCache.delete(cacheKey);

  const response = await fetch(getUserApiUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  const data = (await response
    .json()
    .catch(() => null)) as GitHubUserResponse | null;
  if (response.status === 200 && data?.login && data.avatar_url) {
    if (gitHubUserCache.size >= GITHUB_CACHE_MAX) {
      const oldestKey = gitHubUserCache.keys().next().value;
      if (typeof oldestKey !== "undefined") {
        gitHubUserCache.delete(oldestKey);
      }
    }
    gitHubUserCache.set(cacheKey, {
      expiresAt: Date.now() + GITHUB_CACHE_TTL_MS,
      data: {
        id: data.id,
        login: data.login,
        name: data.name,
        avatar_url: data.avatar_url,
      },
    });
  }
  return { status: response.status, ok: response.ok, data };
}

export function createAuth(jwtSecret: string) {
  const signPayload = (payload: { user: number; sub: number | string }) => {
    const iat = Math.floor(Date.now() / 1000);
    return sign(
      { ...payload, iat, exp: iat + JWT_EXPIRATION_SECONDS },
      jwtSecret,
      JWT_ALG,
    );
  };

  const getJwtPayload = async (c: Context): Promise<JWTPayload | null> => {
    const token = extractBearerToken(c);
    if (!token) {
      return null;
    }
    return verify(token, jwtSecret, { alg: JWT_ALG, iat: false }).catch(
      () => null,
    );
  };

  const getPlayerId = async (c: Context): Promise<number | string | null> => {
    const payload = await getJwtPayload(c);
    return payload && (isUserJwtPayload(payload) || isGuestJwtPayload(payload))
      ? payload.sub
      : null;
  };

  const requireUser = createMiddleware<{ Variables: { userId: number } }>(
    async (c, next) => {
      const payload = await getJwtPayload(c);
      if (!payload) {
        throw httpError(401);
      }
      if (!isUserJwtPayload(payload)) {
        throw httpError(403);
      }
      c.set("userId", payload.sub);
      await next();
    },
  );

  const requirePlayer = createMiddleware<{
    Variables: { playerId: number | string };
  }>(async (c, next) => {
    const playerId = await getPlayerId(c);
    if (playerId === null) {
      throw httpError(401);
    }
    c.set("playerId", playerId);
    await next();
  });

  return {
    requireUser,
    requirePlayer,
    signUser: (userId: number) => signPayload({ user: 1, sub: userId }),
    signGuest: (playerId: string) => signPayload({ user: 0, sub: playerId }),
    async getUserId(c: Context): Promise<number | null> {
      const payload = await getJwtPayload(c);
      return payload && isUserJwtPayload(payload) ? payload.sub : null;
    },
    getPlayerId,
  };
}

export type Auth = ReturnType<typeof createAuth>;

export async function findUserById(
  db: Database,
  getUserApiUrl: string,
  id: number,
): Promise<UserInfo | null> {
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!user || !user.ghToken) {
    return null;
  }
  const { status, data } = await fetchGitHubUser(getUserApiUrl, user.ghToken);
  if (status !== 200 || !data?.login || !data.avatar_url) {
    console.error("Get User detail failure", status, data);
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

export function createAuthRoutes(deps: {
  db: Database;
  github: GitHubOptions;
  isProduction: boolean;
  auth: Auth;
}) {
  return new Hono().get(
    "/github/callback",
    validate("query", githubCallbackSchema),
    async (c) => {
      const { code } = c.req.valid("query");
      const tokenRes = await fetch(deps.github.codeExchangeUrl, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: deps.github.clientId,
          client_secret: deps.github.clientSecret,
          code,
        }),
      });
      const tokenData = (await tokenRes.json().catch(() => null)) as {
        access_token?: string;
        error_description?: string;
      } | null;
      if (!tokenRes.ok || !tokenData?.access_token) {
        console.error("Code exchange failure", code, tokenData);
        throw httpError(
          401,
          `code exchange failure: ${tokenData?.error_description}`,
        );
      }

      const ghToken = tokenData.access_token;
      const { ok, data: userData } = await fetchGitHubUser(
        deps.github.getUserApiUrl,
        ghToken,
      );
      if (!ok || typeof userData?.id !== "number") {
        console.error("Get User detail failure", userData);
        throw httpError(401, `get user detail failure: ${userData?.message}`);
      }

      await deps.db
        .insert(users)
        .values({ id: userData.id, ghToken })
        .onConflictDoUpdate({ target: users.id, set: { ghToken } });

      const accessToken = await deps.auth.signUser(userData.id);
      const originStr = deps.isProduction ? "window.location.origin" : '"*"';
      return c.html(
        `<!DOCTYPE html>
<title>Login Success</title>
<p>Redirecting back...</p>
<script>
  window.addEventListener("error", (event) => {
    document.body.innerHTML += \`\${event.type}: \${event.message}\\n\`;
  });
  window.opener.postMessage(
    ${JSON.stringify({ type: "login", token: accessToken })},
    ${originStr}
  );
  window.close();
</script>`,
      );
    },
  );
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
      const [user] =
        typeof input.name === "undefined" &&
        typeof input.chessboardColor === "undefined"
          ? await deps.db
              .select({ id: users.id })
              .from(users)
              .where(eq(users.id, userId))
          : await deps.db
              .update(users)
              .set(input)
              .where(eq(users.id, userId))
              .returning({ id: users.id });
      if (!user) {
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
