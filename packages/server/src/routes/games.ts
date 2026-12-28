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

import { Hono } from "hono";
import { type } from "arktype";
import { PaginationDto } from "../dto.ts";
import { IntParam, sValidator } from "./validation.ts";
import { AuthService } from "../services/auth.ts";

export const gamesRoutes = new Hono()
  .use(AuthService.requireUser)
  .get("/", sValidator("query", PaginationDto), async (c) => {
    return c.json(await c.var.games.getAllGames(c.req.valid("query")));
  })
  .get("/mine", sValidator("query", PaginationDto), async (c) => {
    const { games, userId } = c.var;
    return c.json(await games.gamesHasUser(userId, c.req.valid("query")));
  })
  .get(
    "/:gameId",
    sValidator("param", type({ gameId: IntParam })),
    async (c) => {
      return c.json(await c.var.games.getGame(c.req.valid("param").gameId));
    },
  );
