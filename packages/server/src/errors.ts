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
import { STATUS_CODES } from "node:http";
import { DrizzleQueryError } from "drizzle-orm";
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export function httpError(status: ContentfulStatusCode, message?: string) {
  return new HTTPException(status, { message });
}

export const handleError: ErrorHandler = (error, c) => {
  if (error instanceof DrizzleQueryError) {
    const cause = error.cause as { code?: string } | undefined;
    if (cause?.code === "23505") {
      return c.json({ error: "Record already exists" }, 409);
    }
  }
  if (error instanceof HTTPException) {
    return c.json(
      {
        error: error.message || STATUS_CODES[error.status] || "Error",
      },
      error.status,
    );
  }
  console.error(error);
  return c.json({ error: "Internal Server Error" }, 500);
};
