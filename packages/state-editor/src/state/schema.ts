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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import type { ValidationIssue } from "./types";

/**
 * Closed algebraic representation of the JSON Schema subset supported by
 * extension state initialization, validation, and visual editing.
 */
export type EditableSchema =
  | { readonly kind: "number" }
  | { readonly kind: "boolean" }
  | {
      readonly kind: "object";
      readonly properties: ReadonlyMap<string, EditableSchema>;
    }
  | { readonly kind: "tuple"; readonly items: readonly EditableSchema[] }
  | { readonly kind: "array"; readonly item: EditableSchema }
  | { readonly kind: "unsupported" };

/** Narrow unknown runtime values to non-array plain object records. */
export function isRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parse a raw JSON Schema / ExpressiveJSONSchema object at the boundary into a
 * closed {@link EditableSchema} AST.
 */
export function parseEditableSchema(raw: unknown): EditableSchema {
  if (!isRecord(raw)) {
    return { kind: "unsupported" };
  }
  switch (raw.type) {
    case "number":
    case "integer":
      return { kind: "number" };
    case "boolean":
      return { kind: "boolean" };
    case "object": {
      const properties = new Map<string, EditableSchema>();
      if (isRecord(raw.properties)) {
        for (const [key, child] of Object.entries(raw.properties)) {
          properties.set(key, parseEditableSchema(child));
        }
      }
      return { kind: "object", properties };
    }
    case "array": {
      if (Array.isArray(raw.prefixItems)) {
        return {
          kind: "tuple",
          items: raw.prefixItems.map(parseEditableSchema),
        };
      }
      if ("items" in raw) {
        return { kind: "array", item: parseEditableSchema(raw.items) };
      }
      return { kind: "unsupported" };
    }
    default:
      return { kind: "unsupported" };
  }
}

/** Construct a deterministic default JS value conforming to `schema`. */
export function createSchemaDefault(schema: EditableSchema): unknown {
  switch (schema.kind) {
    case "number":
      return 0;
    case "boolean":
      return false;
    case "object":
      return Object.fromEntries(
        Array.from(schema.properties.entries(), ([key, child]) => [
          key,
          createSchemaDefault(child),
        ]),
      );
    case "tuple":
      return schema.items.map(createSchemaDefault);
    case "array":
      return [];
    case "unsupported":
      return null;
    default: {
      const unreachable: never = schema;
      return unreachable;
    }
  }
}

function pushExtensionTypeIssue(
  issues: ValidationIssue[],
  extensionId: number,
  path: string,
  expected: "object" | "array" | "number" | "boolean",
): void {
  issues.push({
    message: {
      kind: "extensionType",
      extensionId,
      path,
      expected,
    },
    section: { kind: "global" },
  });
}

/** Validate a runtime extension state value against a parsed {@link EditableSchema}. */
export function validateEditableSchemaValue(
  schema: EditableSchema,
  value: unknown,
  extensionId: number,
  path: string,
  issues: ValidationIssue[],
): void {
  switch (schema.kind) {
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        pushExtensionTypeIssue(issues, extensionId, path, "number");
      }
      return;
    }
    case "boolean": {
      if (typeof value !== "boolean") {
        pushExtensionTypeIssue(issues, extensionId, path, "boolean");
      }
      return;
    }
    case "object": {
      if (!isRecord(value)) {
        pushExtensionTypeIssue(issues, extensionId, path, "object");
        return;
      }
      for (const [key, childSchema] of schema.properties.entries()) {
        validateEditableSchemaValue(
          childSchema,
          value[key],
          extensionId,
          path ? `${path}.${key}` : key,
          issues,
        );
      }
      return;
    }
    case "tuple": {
      if (!Array.isArray(value)) {
        pushExtensionTypeIssue(issues, extensionId, path, "array");
        return;
      }
      if (value.length !== schema.items.length) {
        issues.push({
          message: {
            kind: "extensionTupleLength",
            extensionId,
            path,
            expected: schema.items.length,
            actual: value.length,
          },
          section: { kind: "global" },
        });
      }
      schema.items.forEach((childSchema, index) => {
        validateEditableSchemaValue(
          childSchema,
          value[index],
          extensionId,
          `${path}[${index}]`,
          issues,
        );
      });
      return;
    }
    case "array": {
      if (!Array.isArray(value)) {
        pushExtensionTypeIssue(issues, extensionId, path, "array");
        return;
      }
      value.forEach((child, index) => {
        validateEditableSchemaValue(
          schema.item,
          child,
          extensionId,
          `${path}[${index}]`,
          issues,
        );
      });
      return;
    }
    case "unsupported":
      return;
    default: {
      const unreachable: never = schema;
      return unreachable;
    }
  }
}
