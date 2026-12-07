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

import { createId as createCuid, isCuid } from "@paralleldrive/cuid2";
import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { sign, verify } from "hono/jwt";
import { z } from "zod";
import type { ServerEnv } from "./env";
import type { GitHubClient } from "./github";
import {
  AppError,
  type AppEnv,
  type AuthResolution,
  type PlayerEnv,
  type Principal,
  type UserEnv,
  validationHook,
} from "./http";

const TOKEN_TTL_SECONDS = 42 * 24 * 60 * 60;
const JWT_ALG = "HS256" as const;

export function createGuestId(): string {
  return `guest-${createCuid()}`;
}

export function isGuestId(id: unknown): id is string {
  if (typeof id !== "string") {
    return false;
  }
  const [tag, cuid] = id.split("-");
  return tag === "guest" && typeof cuid === "string" && cuid.length > 0 && isCuid(cuid);
}

function signToken(
  payload: { user: 0 | 1; sub: number | string },
  secret: string,
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return sign(
    { ...payload, iat, exp: iat + TOKEN_TTL_SECONDS },
    secret,
    JWT_ALG,
  );
}

export function signUserToken(userId: number, secret: string): Promise<string> {
  return signToken({ user: 1, sub: userId }, secret);
}

export function signGuestToken(
  guestId: string,
  secret: string,
): Promise<string> {
  return signToken({ user: 0, sub: guestId }, secret);
}

export async function verifyToken(
  token: string,
  secret: string,
): Promise<Principal | null> {
  try {
    const payload = await verify(token, secret, { alg: JWT_ALG, iat: false });
    if (
      "user" in payload &&
      payload.user === 1 &&
      "sub" in payload &&
      typeof payload.sub === "number"
    ) {
      return { kind: "user", userId: payload.sub };
    }
    if ("sub" in payload && isGuestId(payload.sub)) {
      return { kind: "guest", guestId: payload.sub };
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveBearer(
  header: string | undefined,
  secret: string,
): Promise<AuthResolution> {
  if (!header || !header.startsWith("Bearer ")) {
    return { status: "none" };
  }
  const principal = await verifyToken(header.slice(7), secret);
  if (!principal) {
    return { status: "invalid" };
  }
  return { status: "authenticated", principal };
}

export function createAuthMiddleware(jwtSecret: string) {
  const resolveAuth = createMiddleware<AppEnv>(async (c, next) => {
    const auth = await resolveBearer(c.req.header("Authorization"), jwtSecret);
    c.set("auth", auth);
    c.set("principal", auth.status === "authenticated" ? auth.principal : null);
    await next();
  });

  const requireUser = createMiddleware<UserEnv>(async (c, next) => {
    const auth =
      c.var.auth ??
      (await resolveBearer(c.req.header("Authorization"), jwtSecret));
    if (auth.status !== "authenticated") {
      throw new AppError(401, "Unauthorized");
    }
    if (auth.principal.kind !== "user") {
      throw new AppError(403, "Forbidden");
    }
    c.set("userId", auth.principal.userId);
    await next();
  });

  const requirePlayer = createMiddleware<PlayerEnv>(async (c, next) => {
    const auth =
      c.var.auth ??
      (await resolveBearer(c.req.header("Authorization"), jwtSecret));
    if (auth.status !== "authenticated") {
      throw new AppError(401, "Unauthorized");
    }
    c.set(
      "playerId",
      auth.principal.kind === "user"
        ? auth.principal.userId
        : auth.principal.guestId,
    );
    await next();
  });

  return { resolveAuth, requireUser, requirePlayer };
}

export type AuthMiddleware = ReturnType<typeof createAuthMiddleware>;

const githubCallbackQuery = z.object({
  code: z.string().min(1),
});

export function createAuthRoutes(deps: {
  env: ServerEnv;
  github: GitHubClient;
  upsertUser: (id: number, ghToken: string) => Promise<void>;
}) {
  const { env, github, upsertUser } = deps;

  return new Hono<AppEnv>().get(
    "/github/callback",
    sValidator("query", githubCallbackQuery, validationHook),
    async (c) => {
      const { code } = c.req.valid("query");
      const { id, ghToken } = await github.exchangeCode(code);
      await upsertUser(id, ghToken);
      const accessToken = await signUserToken(id, env.jwtSecret);
      const originExpr = env.isProduction ? "window.location.origin" : '"*"';
      return c.html(
        `<!DOCTYPE html>
<title>Login Success</title>
<p>Redirecting back...</p>
<script>
  window.addEventListener("error", (event) => {
    document.body.innerHTML += \`\${event.type}: \${event.message}\\n\`;
  });
  window.opener.postMessage(
    { type: "login", token: ${JSON.stringify(accessToken)} },
    ${originExpr}
  );
  window.close();
</script>`,
      );
    },
  );
}
