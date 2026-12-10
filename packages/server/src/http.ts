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
import type { ErrorHandler } from "hono";
import { createFactory } from "hono/factory";
import { DrizzleQueryError } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { type } from "arktype";
import { DomainError, type DomainErrorKind } from "./errors.ts";
import {
  asDeckId,
  asGameId,
  asRoomId,
  asUserId,
  type GuestId,
  type PlayerId,
  type UserId,
} from "./ids.ts";

const STATUS_BY_KIND = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  service_unavailable: 503,
  internal: 500,
} as const satisfies Record<DomainErrorKind, ContentfulStatusCode>;

export const handleError: ErrorHandler = (error, c) => {
  if (error instanceof DomainError) {
    const status = STATUS_BY_KIND[error.kind];
    return c.json(
      { error: error.message || STATUS_CODES[status] || "Error" },
      status,
    );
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

export const intParam = type.string.pipe((value, ctx) => {
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return ctx.error({ message: "Expected an integer" });
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) {
    return ctx.error({ message: "Expected an integer" });
  }
  return parsed;
});

const pgInt4Id = intParam.to("1 <= number.integer <= 2147483647");

export const userIdParam = pgInt4Id.pipe(asUserId);
export const deckIdParam = pgInt4Id.pipe(asDeckId);
export const gameIdParam = pgInt4Id.pipe(asGameId);
export const roomIdParam = pgInt4Id.pipe(asRoomId);

export function unicodeLength(min: number, max: number) {
  return type.string.narrow((value, ctx) => {
    const length = [...value].length;
    if (length < min || length > max) {
      return ctx.reject({
        message: `Expected a string of ${min}–${max} characters`,
      });
    }
    return true;
  });
}

export const paginationQuery = type({
  "skip?": intParam.to("0 <= number.integer <= 2147483647"),
  "take?": intParam.to("1 <= number.integer <= 30"),
});
export type PaginationQuery = typeof paginationQuery.infer;

export type Principal =
  | { readonly kind: "user"; readonly userId: UserId }
  | { readonly kind: "guest"; readonly guestId: GuestId };

export interface AppVariables {
  principal: Principal | null;
}

export type AppEnv = {
  Variables: AppVariables;
};

export const apiFactory = createFactory<AppEnv>();

export type UserEnv = {
  Variables: AppVariables & {
    userId: UserId;
  };
};

export type PlayerEnv = {
  Variables: AppVariables & {
    playerId: PlayerId;
  };
};

export function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) {
    return false;
  }
  const trimmed = header.trim();
  if (trimmed === "*") {
    return true;
  }
  return trimmed.split(",").some((candidate) => {
    const tag = candidate.trim();
    return tag === etag || tag === `W/${etag}`;
  });
}

export function parseInput<T>(
  schema: (data: unknown) => T | InstanceType<typeof type.errors>,
  payload: unknown,
): T {
  const result = schema(payload);
  if (result instanceof type.errors) {
    throw new DomainError(
      "bad_request",
      result.map((issue) => issue.message).join("; "),
    );
  }
  return result;
}

// Wrap ArkType schemas as function validators: Hono's Standard Schema path calls
// `issues.map(...)`, which preserves the ArkErrors subclass and crashes in toJSON().
export function validate<T>(
  schema: (data: unknown) => T | InstanceType<typeof type.errors>,
) {
  return (value: unknown): T => parseInput(schema, value);
}
