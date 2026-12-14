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
import { randomBytes } from "node:crypto";
import { STATUS_CODES } from "node:http";
import { type } from "arktype";
import { DrizzleQueryError } from "drizzle-orm";
import type { Context, ErrorHandler, ValidationTargets } from "hono";
import { accepts } from "hono/accepts";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { validator } from "hono/validator";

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

export function parseSchema<Schema extends type.Any>(
  schema: Schema,
  value: unknown,
): Schema["infer"] {
  const out: Schema["infer"] | type.errors = schema(value);
  if (out instanceof type.errors) {
    throw httpError(400, out.summary);
  }
  return out;
}

export function validate<
  Target extends keyof ValidationTargets,
  Schema extends type.Any,
>(target: Target, schema: Schema) {
  return validator(target, (value): Schema["infer"] =>
    parseSchema(schema, value),
  );
}

// Match Unicode code-point length rather than UTF-16 code units.
export function unicodeLength(min: number, max: number) {
  return type("string").narrow((value, ctx) => {
    const length = [...value].length;
    return (
      (length >= min && length <= max) ||
      ctx.mustBe(`a string of ${min}–${max} characters`)
    );
  });
}

export const paginationSchema = type({
  "skip?": type("string.integer.parse").to("number > 0"),
  "take?": type("string.integer.parse").to("0 < number <= 30"),
});

export function createGuestId() {
  return `guest-${randomBytes(12).toString("hex")}`;
}

export const isGuestId = type("/^guest-[a-z0-9]{16,36}$/").allows;

export function acceptsGzip(c: Context) {
  return (
    accepts(c, {
      header: "Accept-Encoding",
      supports: ["gzip", "identity"],
      default: "identity",
    }) === "gzip"
  );
}
