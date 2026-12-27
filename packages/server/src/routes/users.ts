// Copyright (C) 2024-2025 Guyutongxue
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

import { Hono } from "hono";
import { NotFoundException } from "../errors";
import { type } from "arktype";
import type { Services } from "../services/index";
import { UpdateUserInfoDto } from "../dto";
import { IntParam, sValidator } from "./validation";
import type { Session } from "./session";

export function createUsersRoutes(
  { users }: Pick<Services, "users">,
  session: Session,
) {
  return new Hono()
    .get("/me", async (c) => {
      const userId = await session.getUserId(c);
      if (userId === null) {
        return c.json(null);
      }
      const user = await users.findById(userId);
      if (!user) {
        throw new NotFoundException();
      }
      return c.json(user);
    })
    .use(session.requireUser)
    .patch("/me", sValidator("json", UpdateUserInfoDto), async (c) => {
      const userId = await session.getUserId(c);
      await users.updateUserInfo(userId!, c.req.valid("json"));
      return c.body(null, 200);
    })
    .get("/:id", sValidator("param", type({ id: IntParam })), async (c) => {
      const { id } = c.req.valid("param");
      const user = await users.findById(id);
      if (!user) {
        throw new NotFoundException();
      }
      return c.json(user);
    });
}
