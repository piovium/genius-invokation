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
import { createId as createCuid, isCuid } from "@paralleldrive/cuid2";
import { DrizzleQueryError } from "drizzle-orm";
import type { Context, ErrorHandler, TypedResponse } from "hono";
import { createFactory } from "hono/factory";
import type { StandardSchema } from "hono/handler";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { JSONParsed } from "hono/utils/types";
import { type } from "arktype";

export type PlayerId = number | string;

export const createGuestId = () => `guest-${createCuid()}`;

export function isGuestId(id: unknown): id is string {
  return (
    typeof id === "string" && id.startsWith("guest-") && isCuid(id.slice(6))
  );
}

export type DomainErrorKind =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "service_unavailable"
  | "internal";

export class DomainError extends Error {
  readonly kind: DomainErrorKind;
  readonly code?: string;

  constructor(
    kind: DomainErrorKind,
    message?: string,
    options?: ErrorOptions & { readonly code?: string },
  ) {
    super(message, options);
    this.kind = kind;
    this.code = options?.code;
    this.name = new.target.name;
  }
}

/** Structured concurrency scope that tracks spawned background tasks and drains them on disposal. */
export class TaskScope implements AsyncDisposable {
  private readonly pending = new Set<Promise<void>>();

  spawn(label: string, work: () => Promise<void>): void {
    const task = Promise.try(work)
      .catch((error) => {
        console.error(`Background task "${label}" failed:`, error);
      })
      .finally(() => {
        this.pending.delete(task);
      });
    this.pending.add(task);
  }

  async drain(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.drain();
  }
}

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

const STATUS_BY_KIND = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  service_unavailable: 503,
  internal: 500,
} as const satisfies Record<DomainErrorKind, ContentfulStatusCode>;

function extractValidationIssues(cause: unknown): ApiValidationIssue[] | null {
  if (!cause || typeof cause !== "object" || !("issues" in cause)) {
    return null;
  }
  const slots = cause.issues as Array<{
    slot: string;
    issues: Array<{
      message: string;
      path?: ReadonlyArray<PropertyKey | { key: PropertyKey }>;
    }>;
  }>;
  if (!Array.isArray(slots) || slots.length === 0) {
    return null;
  }
  return slots.flatMap((slotEntry) =>
    slotEntry.issues.map((issue) => {
      const issuePath = issue.path
        ?.map((seg) => String(typeof seg === "object" ? seg.key : seg))
        .join(".");
      return issuePath
        ? { slot: slotEntry.slot, message: issue.message, path: issuePath }
        : { slot: slotEntry.slot, message: issue.message };
    }),
  );
}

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
  const parsed = Number(trimmed);
  if (!/^-?\d+$/.test(trimmed) || !Number.isSafeInteger(parsed)) {
    return ctx.error({ message: "Expected an integer" });
  }
  return parsed;
});

export const pgIdParam = intParam.to("1 <= number.integer <= 2147483647");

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
  | { readonly kind: "user"; readonly userId: number }
  | { readonly kind: "guest"; readonly guestId: string };

export interface AppVariables {
  principal: Principal | null;
}

export type AppEnv = { Variables: AppVariables };
export type UserEnv = { Variables: AppVariables & { userId: number } };
export type PlayerEnv = { Variables: AppVariables & { playerId: PlayerId } };
export const apiFactory = createFactory<AppEnv>();

export function parseInput<T>(
  schema: { (data: unknown): unknown; assert(data: unknown): T },
  payload: unknown,
): T {
  const result = schema(payload);
  if (result instanceof type.errors) {
    throw new DomainError(
      "bad_request",
      result.map((issue) => issue.message).join("; "),
    );
  }
  return result as T;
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
  return { "~standard": { validate: (value) => ({ value }) } };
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
