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
import { randomBytes, timingSafeEqual } from "node:crypto";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { defineMiddleware } from "hono/handler";
import { sign, verify } from "hono/jwt";
import { type } from "arktype";
import type { GitHubOAuthConfig, ServerEnv } from "./env.ts";
import {
  apiFactory,
  type AppEnv,
  DomainError,
  isGuestId,
  type PlayerEnv,
  type Principal,
  unicodeLength,
  type UserEnv,
  validate,
} from "./http.ts";

const TOKEN_TTL_SECONDS = 42 * 24 * 60 * 60;
const JWT_ALG = "HS256" as const;
const GITHUB_TIMEOUT_MS = 10_000;
const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const OAUTH_STATE_COOKIE = "gh_oauth_state";
const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const OAUTH_CALLBACK_PATH = `${WEB_CLIENT_BASE_PATH}api/auth/github/callback`;

export interface GitHubUser {
  readonly id: number;
  readonly login: string;
  readonly name: string | null;
  readonly avatarUrl: string;
}

export interface GitHubClient {
  exchangeCode(
    code: string,
  ): Promise<{ readonly id: number; readonly ghToken: string }>;
  fetchUser(ghToken: string): Promise<GitHubUser | null>;
}

async function fetchGitHubJson(url: string, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
  } catch (error) {
    console.error("GitHub API request failed", error);
    throw new DomainError("service_unavailable", "GitHub API unavailable");
  }
  const body = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  return { response, body };
}

export function createGitHubClient(config: GitHubOAuthConfig): GitHubClient {
  async function fetchRawUser(ghToken: string) {
    return fetchGitHubJson(config.getUserApiUrl, {
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
  }

  return {
    async exchangeCode(code) {
      const { response: tokenRes, body: tokenBody } = await fetchGitHubJson(
        config.codeExchangeUrl,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            code,
          }),
        },
      );
      if (
        !tokenRes.ok ||
        typeof tokenBody?.access_token !== "string" ||
        !tokenBody.access_token
      ) {
        console.error("Code exchange failure", tokenRes.status, tokenBody);
        throw new DomainError(
          "unauthorized",
          `code exchange failure: ${typeof tokenBody?.error_description === "string" ? tokenBody.error_description : ""}`,
        );
      }

      const ghToken = tokenBody.access_token;
      const { response: userRes, body: userBody } = await fetchRawUser(ghToken);
      if (!userRes.ok || typeof userBody?.id !== "number") {
        console.error("Get User detail failure", userRes.status, userBody);
        throw new DomainError(
          "unauthorized",
          `get user detail failure: ${typeof userBody?.message === "string" ? userBody.message : ""}`,
        );
      }
      return { id: userBody.id, ghToken };
    },

    async fetchUser(ghToken) {
      const { response, body } = await fetchRawUser(ghToken);
      if (response.status >= 500 || response.status === 429) {
        console.error("GitHub API unavailable", response.status, body);
        throw new DomainError(
          "service_unavailable",
          "GitHub API is temporarily unavailable",
          { code: "github_unavailable" },
        );
      }
      if (response.status !== 200 || typeof body?.id !== "number") {
        console.error("Get User detail failure", response.status, body);
        return null;
      }
      return {
        id: body.id,
        login: typeof body.login === "string" ? body.login : "",
        name: typeof body.name === "string" ? body.name : null,
        avatarUrl: typeof body.avatar_url === "string" ? body.avatar_url : "",
      };
    },
  };
}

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

export const signUserToken = (userId: number, secret: string) =>
  signToken({ user: 1, sub: userId }, secret);

export const signGuestToken = (guestId: string, secret: string) =>
  signToken({ user: 0, sub: guestId }, secret);

export async function verifyToken(
  token: string,
  secret: string,
): Promise<Principal | null> {
  try {
    const payload = await verify(token, secret, { alg: JWT_ALG, iat: false });
    if (
      payload.user === 1 &&
      typeof payload.sub === "number" &&
      Number.isSafeInteger(payload.sub)
    ) {
      return { kind: "user", userId: payload.sub };
    }
    if (
      (payload.user === 0 || typeof payload.user === "undefined") &&
      isGuestId(payload.sub)
    ) {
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

  const resolveAuth = defineMiddleware<AppEnv>(async (c, next) => {
    c.set(
      "principal",
      await resolveBearer(c.req.header("Authorization"), jwtSecret),
    );
    await next();
  });

  const requireUser = defineMiddleware<UserEnv>(async (c, next) => {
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

  const requirePlayer = defineMiddleware<PlayerEnv>(async (c, next) => {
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

const githubCallbackQuery = type({ code: "string >= 1", state: "string >= 1" });
const devLoginSchema = type({
  id: "number.integer & number.safe & number > 0",
  "name?": unicodeLength(1, 64),
});

function resolveDevOpenerOrigin(
  raw: string | undefined,
  isProduction: boolean,
): string | null {
  if (isProduction || !raw || !URL.canParse(raw)) {
    return null;
  }
  const url = new URL(raw);
  return (url.protocol === "http:" || url.protocol === "https:") &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
    ? url.origin
    : null;
}

function statesEqual(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  return a.byteLength === b.byteLength && timingSafeEqual(a, b);
}

export function createAuthRoutes(deps: {
  env: ServerEnv;
  github: GitHubClient;
  users: {
    upsertUser: (id: number, ghToken: string, name?: string) => Promise<void>;
  };
}) {
  const { env, github, users } = deps;

  return apiFactory
    .createApp()
    .get("/github/login", (c) => {
      if (!env.github.clientId) {
        throw new DomainError(
          "service_unavailable",
          "GitHub OAuth is not configured",
        );
      }
      const state = randomBytes(24).toString("base64url");
      const openerOrigin = resolveDevOpenerOrigin(
        c.req.query("origin"),
        env.isProduction,
      );
      const reqUrl = new URL(c.req.url);
      const proto = (
        c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() ||
        reqUrl.protocol.replace(/:$/, "")
      ).toLowerCase();
      const host =
        c.req.header("x-forwarded-host")?.split(",")[0]?.trim() ||
        c.req.header("host") ||
        reqUrl.host;

      setCookie(
        c,
        OAUTH_STATE_COOKIE,
        openerOrigin ? `${state}|${openerOrigin}` : state,
        {
          path: OAUTH_CALLBACK_PATH,
          httpOnly: true,
          sameSite: "Lax",
          secure: proto === "https" || env.isProduction,
          maxAge: OAUTH_STATE_TTL_SECONDS,
        },
      );
      c.header("Cache-Control", "no-store");

      const authorizeUrl = new URL(GITHUB_AUTHORIZE_URL);
      authorizeUrl.searchParams.set("client_id", env.github.clientId);
      authorizeUrl.searchParams.set(
        "redirect_uri",
        `${proto}://${host}${OAUTH_CALLBACK_PATH}`,
      );
      authorizeUrl.searchParams.set("state", state);
      return c.redirect(authorizeUrl.toString(), 302);
    })
    .get(
      "/github/callback",
      apiFactory.defineHandler({ query: validate(githubCallbackQuery) })(
        async (c, { query: { code, state } }) => {
          c.header("Cache-Control", "no-store");
          const rawCookie = getCookie(c, OAUTH_STATE_COOKIE);
          deleteCookie(c, OAUTH_STATE_COOKIE, { path: OAUTH_CALLBACK_PATH });
          const sepIndex = rawCookie ? rawCookie.indexOf("|") : -1;
          const expectedState =
            rawCookie && sepIndex !== -1
              ? rawCookie.slice(0, sepIndex)
              : rawCookie;
          const storedOrigin =
            rawCookie && sepIndex !== -1
              ? rawCookie.slice(sepIndex + 1)
              : undefined;
          if (!expectedState || !statesEqual(expectedState, state)) {
            throw new DomainError("unauthorized", "Invalid OAuth state");
          }

          const { id, ghToken } = await github.exchangeCode(code);
          await users.upsertUser(id, ghToken);
          const accessToken = await signUserToken(id, env.jwtSecret);
          const allowedOrigin = resolveDevOpenerOrigin(
            storedOrigin,
            env.isProduction,
          );
          const originExpr = allowedOrigin
            ? JSON.stringify(allowedOrigin)
            : "window.location.origin";
          return `<!DOCTYPE html>
<title>Login Success</title>
<p>Redirecting back...</p>
<script>
  window.addEventListener("error", (event) => {
    document.body.innerHTML += \`\${event.type}: \${event.message}\\n\`;
  });
  if (window.opener) {
    window.opener.postMessage(
      { type: "login", token: ${JSON.stringify(accessToken)} },
      ${originExpr}
    );
    window.close();
  } else {
    document.body.textContent = "Login completed. Please close this tab and return to the app.";
  }
</script>`;
        },
      ),
    )
    .post(
      "/dev-login",
      apiFactory.defineHandler({ json: validate(devLoginSchema) })(
        async (_c, { json }) => {
          if (env.isProduction) {
            throw new DomainError("not_found");
          }
          await users.upsertUser(json.id, "dev", json.name);
          return {
            accessToken: await signUserToken(json.id, env.jwtSecret),
            userId: json.id,
          };
        },
      ),
    );
}
