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
import type { Services } from "../services/index";

export function createProfilesRoutes({ profiles }: Pick<Services, "profiles">) {
  return new Hono()
    .get("/", (c) => c.json(profiles.list()))
    .get("/:id", (c) => {
      const {
        profile: { assets },
        summary,
      } = profiles.get(c.req.param("id"));
      return c.json({ ...summary, assets });
    });
}
