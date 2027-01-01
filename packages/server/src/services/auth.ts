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
import type { UsersService } from "./users.ts";
import { ForbiddenException, UnauthorizedException } from "../errors.ts";
import { matchesPlayerId } from "../player.ts";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { jwt, sign, verify } from "hono/jwt";
import axios from "axios";

const JWT_ALG = "HS256";
const JWT_VERIFICATION = { iat: false };

const CODE_EXCHANGE_URL =
  process.env.GH_CODE_EXCHANGE_URL ||
  `https://github.com/login/oauth/access_token`;

interface AuthDeps {
  users: UsersService;
}

export class AuthService implements AsyncDisposable {
  private readonly jwtMiddleware;
  #jwtSecret: string;

  private readonly deps: AuthDeps;

  private constructor(deps: AuthDeps) {
    this.deps = deps;
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error("JWT_SECRET environment variable is not set.");
    }
    this.#jwtSecret = jwtSecret;
    this.jwtMiddleware = jwt({
      secret: jwtSecret,
      alg: JWT_ALG,
      verification: JWT_VERIFICATION,
    });
  }

  static async create(deps: AuthDeps) {
    return new AuthService(deps);
  }

  async [Symbol.asyncDispose]() {}

  private logger = console;

  static readonly requireUser = createMiddleware<{
    Variables: { userId: number };
  }>((c, next) => {
    const { auth } = c.var;
    return auth.jwtMiddleware(c, async () => {
      const userId = await auth.getUserId(c);
      if (userId === null) {
        throw new ForbiddenException();
      }
      c.set("userId", userId);
      await next();
    });
  });

  async getUserId(c: Context) {
    const id = await this.getPlayerId(c);
    return typeof id === "number" ? id : null;
  }

  async getPlayerId(c: Context, roomId?: number) {
    const payload = c.get("jwtPayload") ?? (await this.verifyBearer(c));
    if (payload?.user === 1 && typeof payload.sub === "number") {
      return payload.sub;
    }
    if (matchesPlayerId(payload?.sub, "guest")) {
      return payload.sub;
    }
    if (typeof roomId === "number" && matchesPlayerId(payload?.sub, "bot")) {
      if (payload.roomId !== roomId) {
        throw new UnauthorizedException("Bot token belongs to another room");
      }
      return payload.sub;
    }
    return null;
  }

  private async verifyBearer(c: Context) {
    const header = c.req.header("Authorization");
    if (!header?.startsWith("Bearer ")) {
      return null;
    }
    return verify(header.slice(7), this.#jwtSecret, {
      alg: JWT_ALG,
      ...JWT_VERIFICATION,
    }).catch(() => null);
  }

  private sign(
    payload:
      | { user: number; sub: number | string }
      | { sub: `bot-${string}`; roomId: number },
    lifetime = 42 * 24 * 60 * 60,
  ) {
    const iat = Math.floor(Date.now() / 1000);
    return sign(
      { ...payload, iat, exp: iat + lifetime },
      this.#jwtSecret,
      JWT_ALG,
    );
  }

  private async getGitHubId(code: string) {
    const response = await axios.post(
      CODE_EXCHANGE_URL,
      {
        client_id: process.env.GH_CLIENT_ID,
        client_secret: process.env.GH_CLIENT_SECRET,
        code,
      },
      {
        headers: {
          Accept: "application/json",
        },
        validateStatus: () => true, // don't throw
      },
    );
    if (response.status >= 400 || !response.data?.access_token) {
      this.logger.error("Code exchange failure");
      this.logger.error(code);
      this.logger.error(response.data);
      throw new UnauthorizedException(
        `code exchange failure: ${response.data?.error_description}`,
      );
    }
    const accessToken = response.data.access_token;
    const userResponse = await axios.get(this.deps.users.githubUserUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: `application/vnd.github+json`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      validateStatus: () => true, // don't throw
    });
    if (userResponse.status >= 400) {
      this.logger.error("Get User detail failure");
      this.logger.error(userResponse.data);
      throw new UnauthorizedException(
        `get user detail failure: ${userResponse.data?.message}`,
      );
    }
    return {
      id: userResponse.data.id,
      ghToken: accessToken,
    };
  }

  async login(code: string) {
    const { id, ghToken } = await this.getGitHubId(code);
    await this.deps.users.saveGitHubToken(id, ghToken);
    const payload = { user: 1, sub: id };
    return {
      accessToken: await this.sign(payload),
    };
  }

  async signBotPlayer(playerId: `bot-${string}`, roomId: number) {
    return this.sign({ sub: playerId, roomId }, 6 * 60 * 60);
  }

  async signGuest(playerId: `guest-${string}`) {
    const payload = { user: 0, sub: playerId };
    return await this.sign(payload);
  }
}
