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

import type { Translator } from "../i18n";
import type { ValidationIssue, ValidationIssueTarget } from "./types";

export type EditableSchema =
  | { readonly kind: "string" }
  | { readonly kind: "enum"; readonly values: readonly unknown[] }
  | {
      readonly kind: "integer";
      readonly minimum?: number;
      readonly maximum?: number;
    }
  | {
      readonly kind: "number";
      readonly minimum?: number;
      readonly maximum?: number;
    }
  | { readonly kind: "boolean" }
  | {
      readonly kind: "object";
      readonly properties: ReadonlyMap<string, EditableSchema>;
    }
  | { readonly kind: "tuple"; readonly items: readonly EditableSchema[] }
  | { readonly kind: "array"; readonly item: EditableSchema }
  | { readonly kind: "raw" };

/** Narrow unknown runtime values to non-array plain object records. */
export function isRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse a raw JSON Schema object into an {@link EditableSchema}. */
export function parseEditableSchema(raw: unknown): EditableSchema {
  if (!isRecord(raw)) {
    return { kind: "raw" };
  }
  if (Array.isArray(raw.enum) && raw.enum.length > 0) {
    return { kind: "enum", values: raw.enum };
  }
  const bounds = {
    ...(typeof raw.minimum === "number" ? { minimum: raw.minimum } : {}),
    ...(typeof raw.maximum === "number" ? { maximum: raw.maximum } : {}),
  };
  switch (raw.type) {
    case "string":
      return { kind: "string" };
    case "integer":
      return { kind: "integer", ...bounds };
    case "number":
      return { kind: "number", ...bounds };
    case "boolean":
      return { kind: "boolean" };
    case "object": {
      const properties = isRecord(raw.properties)
        ? new Map(
            Object.entries(raw.properties).map(([key, child]) => [
              key,
              parseEditableSchema(child),
            ]),
          )
        : new Map<string, EditableSchema>();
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
      return { kind: "raw" };
    }
    default:
      return { kind: "raw" };
  }
}

/** Construct a deterministic default JS value conforming to `schema`. */
export function createSchemaDefault(schema: EditableSchema): unknown {
  switch (schema.kind) {
    case "string":
      return "";
    case "enum":
      return schema.values[0] ?? null;
    case "integer":
    case "number":
      return typeof schema.minimum === "number" ? schema.minimum : 0;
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
    case "raw":
      return null;
  }
}

function formatExtensionLabel(
  extensionId: number,
  path: string,
  t: Translator,
) {
  const prefix = t("val.extPrefix", { id: extensionId });
  if (!path) {
    return prefix;
  }
  return path.startsWith("[") ? `${prefix}${path}` : `${prefix}.${path}`;
}

/** Validate a runtime extension state value against a parsed {@link EditableSchema}. */
export function validateEditableSchemaValue(
  schema: EditableSchema,
  value: unknown,
  extensionId: number,
  path: string,
  issues: ValidationIssue[],
  t: Translator,
  target?: ValidationIssueTarget,
): void {
  const label = formatExtensionLabel(extensionId, path, t);
  const globalSection = { kind: "global" } as const;
  const issueTarget = target ?? { kind: "extension", extensionId };

  switch (schema.kind) {
    case "string": {
      if (typeof value !== "string") {
        issues.push({
          message: t("val.extMustBeString", { label }),
          section: globalSection,
          target: issueTarget,
        });
      }
      return;
    }
    case "enum": {
      if (!schema.values.some((candidate) => Object.is(candidate, value))) {
        issues.push({
          message: t("val.extMustBeEnum", { label }),
          section: globalSection,
          target: issueTarget,
        });
      }
      return;
    }
    case "integer":
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        issues.push({
          message: t("val.extMustBeNumber", { label }),
          section: globalSection,
          target: issueTarget,
        });
        return;
      }
      if (schema.kind === "integer" && !Number.isInteger(value)) {
        issues.push({
          message: t("val.extMustBeInteger", { label }),
          section: globalSection,
          target: issueTarget,
        });
        return;
      }
      if (
        (typeof schema.minimum === "number" && value < schema.minimum) ||
        (typeof schema.maximum === "number" && value > schema.maximum)
      ) {
        issues.push({
          message: t("val.extOutOfRange", { label }),
          section: globalSection,
          target: issueTarget,
        });
      }
      return;
    }
    case "boolean": {
      if (typeof value !== "boolean") {
        issues.push({
          message: t("val.extMustBeBoolean", { label }),
          section: globalSection,
          target: issueTarget,
        });
      }
      return;
    }
    case "object": {
      if (!isRecord(value)) {
        issues.push({
          message: t("val.extMustBeObject", { label }),
          section: globalSection,
          target: issueTarget,
        });
        return;
      }
      Array.from(schema.properties.entries()).forEach(([key, childSchema]) => {
        validateEditableSchemaValue(
          childSchema,
          value[key],
          extensionId,
          path ? `${path}.${key}` : key,
          issues,
          t,
          issueTarget,
        );
      });
      return;
    }
    case "tuple": {
      if (!Array.isArray(value)) {
        issues.push({
          message: t("val.extMustBeArray", { label }),
          section: globalSection,
          target: issueTarget,
        });
        return;
      }
      if (value.length !== schema.items.length) {
        issues.push({
          message: t("val.extTupleLength", {
            label,
            expected: schema.items.length,
            actual: value.length,
          }),
          section: globalSection,
          target: issueTarget,
        });
      }
      schema.items.forEach((childSchema, index) => {
        validateEditableSchemaValue(
          childSchema,
          value[index],
          extensionId,
          `${path}[${index}]`,
          issues,
          t,
          issueTarget,
        );
      });
      return;
    }
    case "array": {
      if (!Array.isArray(value)) {
        issues.push({
          message: t("val.extMustBeArray", { label }),
          section: globalSection,
          target: issueTarget,
        });
        return;
      }
      value.forEach((child, index) => {
        validateEditableSchemaValue(
          schema.item,
          child,
          extensionId,
          `${path}[${index}]`,
          issues,
          t,
          issueTarget,
        );
      });
      return;
    }
    case "raw":
      return;
  }
}
