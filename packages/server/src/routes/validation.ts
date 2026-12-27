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

import { type, type ArkErrors } from "arktype";
import { sValidator as standardValidator } from "@hono/standard-validator";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { ValidationTargets } from "hono";
import { BadRequestException } from "../errors";

export const IntParam = type(/^-?\d+$/)
  .pipe(Number)
  .to("number.integer");

export function sValidator<
  Target extends keyof ValidationTargets,
  Schema extends StandardSchemaV1,
>(target: Target, schema: Schema) {
  return standardValidator(target, schema, (result) => {
    if (!result.success) {
      throw new BadRequestException(
        result.error.map((issue) => issue.message).join("\n"),
      );
    }
  });
}

export function validate<T>(
  schema: (value: unknown) => T | ArkErrors,
  value: unknown,
): T {
  const result = schema(value);
  if (result instanceof type.errors) {
    throw new BadRequestException(result.summary);
  }
  return result;
}
