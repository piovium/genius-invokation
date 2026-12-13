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
import { DrizzleQueryError } from "drizzle-orm";
import type { ErrorHandler, ValidationTargets } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { validator } from "hono/validator";
import { z } from "zod";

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

export function validate<
  Target extends keyof ValidationTargets,
  Schema extends z.ZodType,
>(target: Target, schema: Schema) {
  return validator(target, (value): z.output<Schema> => {
    const result = schema.safeParse(value);
    if (!result.success) {
      const message = result.error.issues
        .map((issue) => issue.message)
        .join("; ");
      throw httpError(400, message || "Validation failed");
    }
    return result.data;
  });
}

export function parseSchema<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw httpError(400, z.prettifyError(result.error));
  }
  return result.data;
}

export const intParam = z
  .string()
  .regex(/^-?\d+$/, "Expected an integer")
  .transform(Number)
  .refine(Number.isSafeInteger, "Expected an integer");

const queryInteger = z
  .string()
  .refine((value) => value.trim() !== "", "Expected an integer")
  .transform(Number)
  .refine(Number.isSafeInteger, "Expected an integer");

// Match Unicode code-point length rather than UTF-16 code units.
export function unicodeLength(min: number, max: number) {
  return z.string().refine((value) => {
    const length = [...value].length;
    return length >= min && length <= max;
  }, `Expected a string of ${min}–${max} characters`);
}

export const paginationSchema = z.object({
  skip: queryInteger.pipe(z.number().gt(0)).optional(),
  take: queryInteger.pipe(z.number().gt(0).lte(30)).optional(),
});

const GUEST_ID_REGEX = /^guest-[a-z0-9]{16,36}$/;

export function createGuestId() {
  return `guest-${randomBytes(12).toString("hex")}`;
}

export function isGuestId(id: unknown): id is string {
  return typeof id === "string" && GUEST_ID_REGEX.test(id);
}
