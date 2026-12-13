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

import { sValidator } from "@hono/standard-validator";
import { createId as createCuid, isCuid } from "@paralleldrive/cuid2";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { ValidationTargets } from "hono";
import { z } from "zod";
import { httpError } from "./errors.ts";

export function validate<
  Target extends keyof ValidationTargets,
  Schema extends StandardSchemaV1,
>(target: Target, schema: Schema) {
  return sValidator(target, schema, (result) => {
    if (!result.success) {
      const message = result.error.map((issue) => issue.message).join("; ");
      throw httpError(400, message || "Validation failed");
    }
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

export type PaginationQuery = z.output<typeof paginationSchema>;

export interface PaginationResult<T> {
  count: number;
  data: T[];
}

export function createGuestId() {
  return `guest-${createCuid()}`;
}

export function isGuestId(id: unknown): id is string {
  if (typeof id !== "string") {
    return false;
  }
  const [tag, cuid] = id.split("-");
  return tag === "guest" && Boolean(cuid) && isCuid(cuid!);
}
