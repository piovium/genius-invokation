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
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { sign, verify } from "hono/jwt";
import type { JWTPayload } from "hono/utils/jwt/types";
import { z } from "zod";
import type { ServerConfig } from "./config.ts";
import type { Database } from "./db/client.ts";
import { httpError } from "./errors.ts";
import { upsertUser } from "./users.ts";
import { isGuestId, validate } from "./validation.ts";

const JWT_ALG = "HS256";
const JWT_EXPIRATION_SECONDS = 42 * 24 * 60 * 60;

const githubCallbackSchema = z.object({
  code: z.string().min(1),
});

function isUserJwtPayload(
  payload: JWTPayload,
): payload is JWTPayload & { user: 1; sub: number } {
  return (
    "user" in payload &&
    payload.user === 1 &&
    "sub" in payload &&
    typeof payload.sub === "number"
  );
}

function isGuestJwtPayload(
  payload: JWTPayload,
): payload is JWTPayload & { sub: string } {
  return "sub" in payload && isGuestId(payload.sub);
}

function extractBearerToken(c: Context): string | null {
  const header = c.req.header("Authorization");
  if (!header || !header.startsWith("Bearer ")) {
    return null;
  }
  return header.slice(7);
}

export function createAuth(config: ServerConfig) {
  const signPayload = (payload: { user: number; sub: number | string }) => {
    const iat = Math.floor(Date.now() / 1000);
    return sign(
      { ...payload, iat, exp: iat + JWT_EXPIRATION_SECONDS },
      config.jwtSecret,
      JWT_ALG,
    );
  };

  const getJwtPayload = async (c: Context): Promise<JWTPayload | null> => {
    const token = extractBearerToken(c);
    if (!token) {
      return null;
    }
    return verify(token, config.jwtSecret, {
      alg: JWT_ALG,
      iat: false,
    }).catch(() => null);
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

  return {
    requireUser,
    signUser: (userId: number) => signPayload({ user: 1, sub: userId }),
    signGuest: (playerId: string) => signPayload({ user: 0, sub: playerId }),
    async getUserId(c: Context): Promise<number | null> {
      const payload = await getJwtPayload(c);
      return payload && isUserJwtPayload(payload) ? payload.sub : null;
    },
    async getUserOrGuestId(c: Context): Promise<number | string | null> {
      const payload = await getJwtPayload(c);
      return payload &&
        (isUserJwtPayload(payload) || isGuestJwtPayload(payload))
        ? payload.sub
        : null;
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;

export function createAuthRoutes(deps: {
  db: Database;
  config: ServerConfig;
  auth: Auth;
}) {
  return new Hono().get(
    "/github/callback",
    validate("query", githubCallbackSchema),
    async (c) => {
      const { id, ghToken } = await exchangeGitHubCode(
        deps.config,
        c.req.valid("query").code,
      );
      await upsertUser(deps.db, id, ghToken);
      const accessToken = await deps.auth.signUser(id);
      const originStr = deps.config.isProduction
        ? "window.location.origin"
        : '"*"';
      return c.html(
        `<!DOCTYPE html>
<title>Login Success</title>
<p>Redirecting back...</p>
<script>
  window.addEventListener("error", (event) => {
    document.body.innerHTML += \`\${event.type}: \${event.message}\\n\`;
  });
  window.opener.postMessage(
    { type: "login", token: "${accessToken}" },
    ${originStr}
  );
  window.close();
</script>`,
      );
    },
  );
}

async function exchangeGitHubCode(config: ServerConfig, code: string) {
  const tokenRes = await fetch(config.github.codeExchangeUrl, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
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

  const accessToken = tokenData.access_token;
  const userRes = await fetch(config.github.getUserApiUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  const userData = (await userRes.json().catch(() => null)) as {
    id?: number;
    message?: string;
  } | null;
  if (!userRes.ok || typeof userData?.id !== "number") {
    console.error("Get User detail failure", userData);
    throw httpError(401, `get user detail failure: ${userData?.message}`);
  }
  return { id: userData.id, ghToken: accessToken };
}
