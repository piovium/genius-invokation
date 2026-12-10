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

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function createGitHubClient(config: GitHubOAuthConfig) {
  async function fetchRawUser(ghToken: string) {
    const response = await fetch(config.getUserApiUrl, {
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
    return { response, data: await readJsonSafely(response) };
  }

  return {
    async exchangeCode(code: string): Promise<GitHubExchangeResult> {
      const response = await fetch(config.codeExchangeUrl, {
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
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      });
      const rawToken = await readJsonSafely(response);
      const token = oauthTokenSchema(rawToken);
      if (!response.ok || token instanceof type.errors) {
        const failure = githubErrorSchema(rawToken);
        const info = failure instanceof type.errors ? undefined : failure;
        console.error("Code exchange failure", response.status, {
          error: info?.error,
          error_description: info?.error_description,
        });
        throw new DomainError(
          "unauthorized",
          `code exchange failure: ${info?.error_description ?? ""}`,
        );
      }

      const { response: userRes, data: rawUser } = await fetchRawUser(
        token.access_token,
      );
      const user = githubUserSchema(rawUser);
      if (!userRes.ok || user instanceof type.errors) {
        const failure = githubErrorSchema(rawUser);
        const info = failure instanceof type.errors ? undefined : failure;
        console.error("Get User detail failure", userRes.status, rawUser);
        throw new DomainError(
          "unauthorized",
          `get user detail failure: ${info?.message ?? ""}`,
        );
      }

      return { id: asUserId(user.id), ghToken: token.access_token };
    },

    async fetchUser(ghToken: string): Promise<GitHubUser | null> {
      let response: Response;
      let data: unknown;
      try {
        ({ response, data } = await fetchRawUser(ghToken));
      } catch (error) {
        console.error("GitHub API request failed:", error);
        throw new DomainError(
          "service_unavailable",
          "GitHub API is temporarily unavailable",
          { cause: error, code: "github_unavailable" },
        );
      }
      if (response.status >= 500 || response.status === 429) {
        console.error("GitHub API unavailable:", response.status, data);
        throw new DomainError(
          "service_unavailable",
          "GitHub API is temporarily unavailable",
          { code: "github_unavailable" },
        );
      }
      const user = githubUserSchema(data);
      if (response.status !== 200 || user instanceof type.errors) {
        console.error("Get User detail failure", response.status, data);
        return null;
      }
      return {
        id: asUserId(user.id),
        login: user.login ?? "",
        name: user.name ?? null,
        avatarUrl: user.avatar_url ?? "",
      };
    },
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;
