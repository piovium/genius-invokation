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
import type { Context, ErrorHandler, TypedResponse } from "hono";
import { createFactory } from "hono/factory";
import type { StandardSchema } from "hono/handler";
import { DrizzleQueryError } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { JSONParsed } from "hono/utils/types";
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

export interface ApiValidationIssue {
  readonly slot: string;
  readonly message: string;
  readonly path?: string;
}

export interface ApiErrorBody {
  readonly error: string;
  readonly code?: string;
  readonly issues?: ApiValidationIssue[];
}

interface RawValidationIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>;
}

interface RawValidationSlot {
  readonly slot: string;
  readonly issues: ReadonlyArray<RawValidationIssue>;
}

interface RawValidationCause {
  readonly issues?: ReadonlyArray<RawValidationSlot>;
}

function formatIssuePath(
  path: RawValidationIssue["path"],
): string | undefined {
  if (!path || path.length === 0) {
    return undefined;
  }
  return path
    .map((segment) =>
      String(typeof segment === "object" ? segment.key : segment),
    )
    .join(".");
}

function extractValidationIssues(
  cause: unknown,
): ApiValidationIssue[] | null {
  if (!cause || typeof cause !== "object" || !("issues" in cause)) {
    return null;
  }
  const rawSlots = (cause as RawValidationCause).issues;
  if (!Array.isArray(rawSlots) || rawSlots.length === 0) {
    return null;
  }
  return (rawSlots as ReadonlyArray<RawValidationSlot>).flatMap((slotEntry) =>
    slotEntry.issues.map((issue) => {
      const path = formatIssuePath(issue.path);
      return path
        ? { slot: slotEntry.slot, message: issue.message, path }
        : { slot: slotEntry.slot, message: issue.message };
    }),
  );
}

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
      {
        error: error.message || STATUS_CODES[status] || "Error",
        ...(error.code ? { code: error.code } : {}),
      } satisfies ApiErrorBody,
      status,
    );
  }
  if (error instanceof DrizzleQueryError) {
    const cause = error.cause as { code?: string } | undefined;
    if (cause?.code === "23505") {
      return c.json(
        { error: "Record already exists" } satisfies ApiErrorBody,
        409,
      );
    }
  }
  if (error instanceof HTTPException) {
    const issues = extractValidationIssues(error.cause);
    if (issues) {
      return c.json(
        {
          error:
            issues.map((issue) => issue.message).join("; ") ||
            "Validation failed",
          code: "validation_error",
          issues,
        } satisfies ApiErrorBody,
        400,
      );
    }
    return c.json(
      {
        error: error.message || STATUS_CODES[error.status] || "Error",
      } satisfies ApiErrorBody,
      error.status,
    );
  }
  console.error(`Unhandled error on ${c.req.method} ${c.req.path}:`, error);
  return c.json({ error: "Internal Server Error" } satisfies ApiErrorBody, 500);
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

// Convert ArkErrors into a plain array so Hono's `issues.map(...)` does not trigger
// ArkErrors.toJSON() bugs while preserving separate In/Out types for Hono RPC clients.
export function validate<In, Out>(
  schema: StandardSchema<In, Out>,
): StandardSchema<In, Out> {
  return {
    "~standard": {
      validate(value) {
        const result = schema["~standard"].validate(value);
        if (result instanceof Promise) {
          return result.then((resolved) =>
            resolved.issues ? { issues: [...resolved.issues] } : resolved,
          );
        }
        return result.issues ? { issues: [...result.issues] } : result;
      },
    },
  };
}

export function typedJsonInput<In>(): StandardSchema<In, unknown> {
  return {
    "~standard": {
      validate: (value) => ({ value }),
    },
  };
}

export function rawJsonResponse<T, S extends ContentfulStatusCode = 200>(
  c: Context,
  json: string,
  status?: S,
): Response & TypedResponse<JSONParsed<T>, S, "json"> {
  c.header("Content-Type", "application/json; charset=UTF-8");
  return c.body(json, status) as unknown as Response &
    TypedResponse<JSONParsed<T>, S, "json">;
}
