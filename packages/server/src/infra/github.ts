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
import { type } from "arktype";
import type { GitHubOAuthConfig } from "./env.ts";
import { DomainError } from "./errors.ts";
import { asUserId, type UserId } from "./ids.ts";

const GITHUB_TIMEOUT_MS = 10_000;

export interface GitHubUser {
  readonly id: UserId;
  readonly login: string;
  readonly name: string | null;
  readonly avatarUrl: string;
}

export interface GitHubExchangeResult {
  readonly id: UserId;
  readonly ghToken: string;
}

const oauthTokenSchema = type({
  access_token: "string > 0",
});

const githubErrorSchema = type({
  "error?": "unknown",
  "error_description?": "string",
  "message?": "string",
});

const githubUserSchema = type({
  id: "number.integer & number.safe",
  "login?": "string",
  "name?": "string | null",
  "avatar_url?": "string",
});

async function parseGitHubResponse<T>(
  response: Response,
  schema: (data: unknown) => T | InstanceType<typeof type.errors>,
) {
  let raw: unknown = null;
  try {
    raw = await response.json();
  } catch {
    raw = null;
  }
  const parsed = schema(raw);
  if (response.ok && !(parsed instanceof type.errors)) {
    return { ok: true as const, data: parsed };
  }
  const failure = githubErrorSchema(raw);
  return {
    ok: false as const,
    raw,
    errorInfo: failure instanceof type.errors ? undefined : failure,
  };
}

async function fetchGitHub(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
  } catch (error) {
    console.error("GitHub API request failed", error);
    throw new DomainError("service_unavailable", "GitHub API unavailable");
  }
}

export function createGitHubClient(config: GitHubOAuthConfig) {
  async function fetchRawUser(ghToken: string) {
    const response = await fetchGitHub(config.getUserApiUrl, {
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    const parsed = await parseGitHubResponse(response, githubUserSchema);
    return { response, parsed };
  }

  return {
    async exchangeCode(code: string): Promise<GitHubExchangeResult> {
      const tokenResponse = await fetchGitHub(config.codeExchangeUrl, {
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
      });
      const tokenResult = await parseGitHubResponse(
        tokenResponse,
        oauthTokenSchema,
      );
      if (!tokenResult.ok) {
        console.error("Code exchange failure", tokenResponse.status, {
          error: tokenResult.errorInfo?.error,
          error_description: tokenResult.errorInfo?.error_description,
        });
        throw new DomainError(
          "unauthorized",
          `code exchange failure: ${tokenResult.errorInfo?.error_description ?? ""}`,
        );
      }

      const { response: userRes, parsed: userResult } = await fetchRawUser(
        tokenResult.data.access_token,
      );
      if (!userResult.ok) {
        console.error(
          "Get User detail failure",
          userRes.status,
          userResult.raw,
        );
        throw new DomainError(
          "unauthorized",
          `get user detail failure: ${userResult.errorInfo?.message ?? ""}`,
        );
      }

      return {
        id: asUserId(userResult.data.id),
        ghToken: tokenResult.data.access_token,
      };
    },

    async fetchUser(ghToken: string): Promise<GitHubUser | null> {
      const { response, parsed } = await fetchRawUser(ghToken);
      if (response.status >= 500 || response.status === 429) {
        console.error(
          "GitHub API unavailable",
          response.status,
          parsed.ok ? parsed.data : parsed.raw,
        );
        throw new DomainError(
          "service_unavailable",
          "GitHub API is temporarily unavailable",
          { code: "github_unavailable" },
        );
      }
      if (response.status !== 200 || !parsed.ok) {
        console.error(
          "Get User detail failure",
          response.status,
          parsed.ok ? parsed.data : parsed.raw,
        );
        return null;
      }
      return {
        id: asUserId(parsed.data.id),
        login: parsed.data.login ?? "",
        name: parsed.data.name ?? null,
        avatarUrl: parsed.data.avatar_url ?? "",
      };
    },
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;
