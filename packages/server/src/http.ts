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
import type { StandardSchemaV1 } from "@standard-schema/spec";
import { DrizzleQueryError } from "drizzle-orm";
import type { Context, ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { DeckVerificationError } from "./decks/verify";

export class AppError extends HTTPException {
  constructor(status: ContentfulStatusCode, message?: string) {
    super(status, { message });
  }
}

export const handleError: ErrorHandler = (error, c) => {
  if (error instanceof DeckVerificationError) {
    return c.json({ error: error.message }, 400);
  }
  if (error instanceof DrizzleQueryError) {
    const cause = error.cause as { code?: string } | undefined;
    if (cause?.code === "23505") {
      return c.json({ error: "Record already exists" }, 409);
    }
  }
  if (error instanceof HTTPException) {
    return c.json(
      { error: error.message || STATUS_CODES[error.status] || "Error" },
      error.status,
    );
  }
  console.error(error);
  return c.json({ error: "Internal Server Error" }, 500);
};

export function validationHook(
  result:
    | { success: true; data: unknown }
    | { success: false; error: readonly StandardSchemaV1.Issue[] },
  c: Context,
) {
  if (!result.success) {
    return c.json(
      { error: result.error.map((issue) => issue.message).join("; ") },
      400,
    );
  }
}

export const intParam = z
  .string()
  .regex(/^-?\d+$/, "Expected an integer")
  .transform(Number)
  .pipe(z.number().int().safe());

export const queryInt = z
  .string()
  .trim()
  .min(1, "Expected an integer")
  .regex(/^-?\d+$/, "Expected an integer")
  .transform(Number)
  .pipe(z.number().int().safe());

export function unicodeLength(min: number, max: number) {
  return z.string().refine(
    (value) => {
      const length = [...value].length;
      return length >= min && length <= max;
    },
    { message: `Expected a string of ${min}–${max} characters` },
  );
}

export const paginationQuery = z.object({
  skip: queryInt.pipe(z.number().int().nonnegative()).optional(),
  take: queryInt.pipe(z.number().int().min(1).max(30)).optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;

export interface PaginationResult<T> {
  count: number;
  data: T[];
}

export type Principal =
  | { readonly kind: "user"; readonly userId: number }
  | { readonly kind: "guest"; readonly guestId: string };

export type AuthResolution =
  | { readonly status: "none" }
  | { readonly status: "invalid" }
  | { readonly status: "authenticated"; readonly principal: Principal };

export type AppEnv = {
  Variables: {
    auth: AuthResolution;
    principal: Principal | null;
  };
};

export type UserEnv = {
  Variables: AppEnv["Variables"] & {
    userId: number;
  };
};

export type PlayerEnv = {
  Variables: AppEnv["Variables"] & {
    playerId: number | string;
  };
};

export function parseJsonBody<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new AppError(
      400,
      result.error.issues.map((issue) => issue.message).join("; "),
    );
  }
  return result.data;
}
