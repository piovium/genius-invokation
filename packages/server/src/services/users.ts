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
import type { Database, DbService } from "./db";
import { NotFoundException } from "../errors";
import { eq } from "drizzle-orm";
import { users } from "../db/schema";
import axios from "axios";
import type { UpdateUserInfoDto } from "../dto";

export interface UserInfo {
  id: number;
  login: string;
  name?: string;
  avatarUrl: string;
  chessboardColor?: string | null;
}

interface UsersDeps {
  db: DbService;
}

export class UsersService implements AsyncDisposable {
  public readonly githubUserUrl: string;
  readonly #db: Database;
  private constructor(private readonly deps: UsersDeps) {
    this.#db = deps.db.db;
    this.githubUserUrl =
      process.env.GH_GET_USER_API_URL || "https://api.github.com/user";
  }

  static async create(deps: UsersDeps) {
    return new UsersService(deps);
  }

  async [Symbol.asyncDispose]() {}

  private logger = console;

  async findById(id: number): Promise<UserInfo | null> {
    const [user] = await this.#db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!user) {
      return null;
    }
    const userResponse = await axios.get(this.githubUserUrl, {
      headers: {
        Authorization: `Bearer ${user.ghToken}`,
        Accept: `application/vnd.github+json`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      validateStatus: () => true, // don't throw
    });
    if (userResponse.status !== 200) {
      this.logger.error("Get User detail failure");
      this.logger.error(userResponse.data);
      this.logger.error(`Bearer ${user.ghToken}`);
      return null;
    }
    return {
      id: user.id,
      login: userResponse.data.login,
      name: user.name || userResponse.data.name,
      avatarUrl: userResponse.data.avatar_url,
      chessboardColor: user.chessboardColor ?? null,
    };
  }

  async saveGitHubToken(id: number, ghToken: string) {
    await this.#db
      .insert(users)
      .values({ id, ghToken })
      .onConflictDoUpdate({ target: users.id, set: { ghToken } });
  }

  async updateUserInfo(id: number, dto: UpdateUserInfoDto) {
    if (Object.keys(dto).length === 0) {
      const [user] = await this.#db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, id));
      if (!user) {
        throw new NotFoundException("User not found");
      }
      return;
    }
    const { name, chessboardColor } = dto;
    const [user] = await this.#db
      .update(users)
      .set({ name, chessboardColor })
      .where(eq(users.id, id))
      .returning({ id: users.id });
    if (!user) {
      throw new NotFoundException("User not found");
    }
  }
}
