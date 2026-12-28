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

import { type } from "arktype";
import { sValidator as standardValidator } from "@hono/standard-validator";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { ValidationTargets } from "hono";
import { BadRequestException } from "../errors.ts";

export const IntParam = type(/^-?\d+$/)
  .pipe(Number)
  .to("number.integer");

export function sValidator<
  Target extends keyof ValidationTargets,
  Schema extends StandardSchemaV1,
>(target: Target, schema: Schema) {
  return standardValidator(target, schema, (result) => {
    if (!result.success) {
      throw validationError(result.error);
    }
  });
}

export async function validate<T>(
  schema: StandardSchemaV1<unknown, T>,
  value: unknown,
) {
  const result = await schema["~standard"].validate(value);
  if (result.issues) {
    throw validationError(result.issues);
  }
  return result.value;
}

function validationError(issues: readonly StandardSchemaV1.Issue[]) {
  return new BadRequestException(issues.map((issue) => issue.message).join("\n"));
}
