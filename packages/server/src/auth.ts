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
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { sign, verify } from "hono/jwt";
import { type } from "arktype";
import type { ServerEnv } from "./env.ts";
import { DomainError } from "./errors.ts";
import type { GitHubClient } from "./github.ts";
import {
  type AppEnv,
  type PlayerEnv,
  type Principal,
  type UserEnv,
  validationHook,
} from "./http.ts";
import { asUserId, isGuestId, type GuestId, type UserId } from "./ids.ts";

const TOKEN_TTL_SECONDS = 42 * 24 * 60 * 60;
const JWT_ALG = "HS256" as const;

function signToken(
  payload: { user: 0 | 1; sub: number | string },
  secret: string,
) {
  const iat = Math.floor(Date.now() / 1000);
  return sign(
    { ...payload, iat, exp: iat + TOKEN_TTL_SECONDS },
    secret,
    JWT_ALG,
  );
}

export function signUserToken(userId: UserId, secret: string) {
  return signToken({ user: 1, sub: userId }, secret);
}

export function signGuestToken(guestId: GuestId, secret: string) {
  return signToken({ user: 0, sub: guestId }, secret);
}

const jwtPayloadSchema = type({
  user: "1",
  sub: "number.integer & number.safe",
})
  .pipe(({ sub }): Principal => ({ kind: "user", userId: asUserId(sub) }))
  .or(
    type({
      "user?": "0",
      sub: type.unknown.narrow(isGuestId),
    }).pipe(({ sub }): Principal => ({ kind: "guest", guestId: sub })),
  );

export async function verifyToken(
  token: string,
  secret: string,
): Promise<Principal | null> {
  try {
    const payload = await verify(token, secret, { alg: JWT_ALG, iat: false });
    const parsed = jwtPayloadSchema(payload);
    return parsed instanceof type.errors ? null : parsed;
  } catch {
    return null;
  }
}

async function resolveBearer(
  header: string | undefined,
  secret: string,
): Promise<Principal | null> {
  if (!header || !header.startsWith("Bearer ")) {
    return null;
  }
  return verifyToken(header.slice(7), secret);
}

export function createAuthMiddleware(jwtSecret: string) {
  const getPrincipal = <E extends AppEnv>(c: Context<E>) =>
    typeof c.var.principal === "undefined"
      ? resolveBearer(c.req.header("Authorization"), jwtSecret)
      : c.var.principal;

  const resolveAuth = createMiddleware<AppEnv>(async (c, next) => {
    c.set(
      "principal",
      await resolveBearer(c.req.header("Authorization"), jwtSecret),
    );
    await next();
  });

  const requireUser = createMiddleware<UserEnv>(async (c, next) => {
    const principal = await getPrincipal(c);
    if (!principal) {
      throw new DomainError("unauthorized", "Unauthorized");
    }
    if (principal.kind !== "user") {
      throw new DomainError("forbidden", "Forbidden");
    }
    c.set("userId", principal.userId);
    await next();
  });

  const requirePlayer = createMiddleware<PlayerEnv>(async (c, next) => {
    const principal = await getPrincipal(c);
    if (!principal) {
      throw new DomainError("unauthorized", "Unauthorized");
    }
    c.set(
      "playerId",
      principal.kind === "user" ? principal.userId : principal.guestId,
    );
    await next();
  });

  return { resolveAuth, requireUser, requirePlayer };
}

export type AuthMiddleware = ReturnType<typeof createAuthMiddleware>;

const githubCallbackQuery = type({
  code: "string >= 1",
});

export function createAuthRoutes(deps: {
  env: ServerEnv;
  github: GitHubClient;
  upsertUser: (id: UserId, ghToken: string) => Promise<void>;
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
