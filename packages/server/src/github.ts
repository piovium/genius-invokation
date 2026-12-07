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
import type { GitHubOAuthConfig } from "./env.ts";
import { DomainError } from "./errors.ts";
import { asUserId, type UserId } from "./ids.ts";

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

async function readJsonSafely(
  response: Response,
): Promise<Record<string, unknown> | null> {
  try {
    const data = await response.json();
    return data && typeof data === "object"
      ? (data as Record<string, unknown>)
      : null;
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
    });
    const data = await readJsonSafely(response);
    return { response, data };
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
      });
      const data = await readJsonSafely(response);
      const accessToken =
        typeof data?.access_token === "string" ? data.access_token : null;
      if (!response.ok || !accessToken) {
        console.error("Code exchange failure", response.status, {
          error: data?.error,
          error_description: data?.error_description,
        });
        throw new DomainError(
          "unauthorized",
          `code exchange failure: ${String(data?.error_description ?? "")}`,
        );
      }

      const { response: userRes, data: userData } =
        await fetchRawUser(accessToken);
      if (!userRes.ok || typeof userData?.id !== "number") {
        console.error("Get User detail failure", userRes.status, userData);
        throw new DomainError(
          "unauthorized",
          `get user detail failure: ${String(userData?.message ?? "")}`,
        );
      }

      return { id: asUserId(userData.id), ghToken: accessToken };
    },

    async fetchUser(ghToken: string): Promise<GitHubUser | null> {
      const { response, data } = await fetchRawUser(ghToken);
      if (response.status !== 200 || !data || typeof data.id !== "number") {
        console.error("Get User detail failure", response.status, data);
        return null;
      }
      return {
        id: asUserId(data.id),
        login: String(data.login ?? ""),
        name: typeof data.name === "string" ? data.name : null,
        avatarUrl: String(data.avatar_url ?? ""),
      };
    },
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;
