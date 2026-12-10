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

import { For, Match, Show, Switch, createMemo } from "solid-js";
import { useStateEditorContext } from "../context";
import {
  createSchemaDefault,
  isRecord,
  type EditableSchema,
} from "../state/schema";
import {
  Button,
  EmptyState,
  FormRow,
  NumberStepper,
  Switch as ToggleSwitch,
} from "../ui/Controls";
import { GroupedSection } from "../ui/Surface";

interface JsonSchemaEditorProps {
  schema: EditableSchema;
  value: unknown;
  label?: string;
  nested?: boolean;
  onChange: (value: unknown) => void;
}

type PropertySegment =
  | {
      readonly kind: "scalars";
      readonly entries: readonly (readonly [string, EditableSchema])[];
    }
  | {
      readonly kind: "complex";
      readonly key: string;
      readonly schema: EditableSchema;
    };

function replaceArrayItem<T>(source: readonly T[], index: number, value: T): T[] {
  const next = [...source];
  next[index] = value;
  return next;
}

function replaceTupleItem(
  source: readonly unknown[],
  items: readonly EditableSchema[],
  index: number,
  value: unknown,
): unknown[] {
  return items.map((itemSchema, i) => {
    if (i === index) {
      return value;
    }
    return i < source.length ? source[i] : createSchemaDefault(itemSchema);
  });
}

function groupObjectProperties(
  properties: ReadonlyMap<string, EditableSchema>,
): PropertySegment[] {
  const segments: PropertySegment[] = [];
  let pendingScalars: [string, EditableSchema][] = [];

  for (const [key, child] of properties.entries()) {
    if (child.kind === "number" || child.kind === "boolean") {
      pendingScalars.push([key, child]);
    } else {
      if (pendingScalars.length > 0) {
        segments.push({ kind: "scalars", entries: pendingScalars });
        pendingScalars = [];
      }
      segments.push({ kind: "complex", key, schema: child });
    }
  }
  if (pendingScalars.length > 0) {
    segments.push({ kind: "scalars", entries: pendingScalars });
  }
  return segments;
}

export function JsonSchemaEditor(props: JsonSchemaEditorProps) {
  const { t } = useStateEditorContext();

  const propertySegments = createMemo(() =>
    props.schema.kind === "object"
      ? groupObjectProperties(props.schema.properties)
      : null,
  );

  const objectRecord = () => (isRecord(props.value) ? props.value : {});
  const arrayValues = () => (Array.isArray(props.value) ? props.value : []);

  const updateProperty = (key: string, nextValue: unknown) => {
    const existing = objectRecord();
    if (props.schema.kind !== "object") {
      props.onChange({
        ...existing,
        [key]: nextValue,
      });
      return;
    }
    const next: Record<string, unknown> = { ...existing };
    for (const [propKey, childSchema] of props.schema.properties.entries()) {
      if (propKey === key) {
        next[propKey] = nextValue;
      } else if (!(propKey in next)) {
        next[propKey] = createSchemaDefault(childSchema);
      }
    }
    props.onChange(next);
  };

  return (
    <Switch fallback={<EmptyState title={t("unsupportedSchema")} />}>
      <Match when={propertySegments()}>
        {(segments) => (
          <Show
            when={segments().length > 0}
            fallback={<EmptyState title={t("noEditableVars")} />}
          >
            <div class="space-y-3">
              <For each={segments()}>
                {(segment) => (
                  <>
                    <Show
                      when={segment.kind === "scalars" ? segment : false}
                    >
                      {(scalars) => {
                        const renderRows = () => (
                          <For each={scalars().entries}>
                            {([key, childSchema]) => (
                              <JsonSchemaEditor
                                schema={childSchema}
                                value={objectRecord()[key]}
                                label={key}
                                nested
                                onChange={(nextValue) =>
                                  updateProperty(key, nextValue)
                                }
                              />
                            )}
                          </For>
                        );
                        return (
                          <Show
                            when={props.nested}
                            fallback={
                              <GroupedSection surface="subtle">
                                {renderRows()}
                              </GroupedSection>
                            }
                          >
                            <div>{renderRows()}</div>
                          </Show>
                        );
                      }}
                    </Show>
                    <Show when={segment.kind === "complex" ? segment : false}>
                      {(complex) => (
                        <Show
                          when={props.nested}
                          fallback={
                            <GroupedSection
                              title={complex().key}
                              surface="subtle"
                            >
                              <JsonSchemaEditor
                                schema={complex().schema}
                                value={objectRecord()[complex().key]}
                                label={complex().key}
                                nested
                                onChange={(nextValue) =>
                                  updateProperty(complex().key, nextValue)
                                }
                              />
                            </GroupedSection>
                          }
                        >
                          <div class="space-y-2 border-t border-[var(--gi-editor-separator)] pt-2 first:border-t-0 first:pt-0">
                            <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
                              {complex().key}
                            </div>
                            <div class="border-l-2 border-[var(--gi-editor-separator)] pl-3">
                              <JsonSchemaEditor
                                schema={complex().schema}
                                value={objectRecord()[complex().key]}
                                label={complex().key}
                                nested
                                onChange={(nextValue) =>
                                  updateProperty(complex().key, nextValue)
                                }
                              />
                            </div>
                          </div>
                        </Show>
                      )}
                    </Show>
                  </>
                )}
              </For>
            </div>
          </Show>
        )}
      </Match>

      <Match when={props.schema.kind === "tuple" ? props.schema : false}>
        {(tuple) => (
          <div class="space-y-3">
            <Show when={props.label && !props.nested}>
              <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
                {props.label}
              </div>
            </Show>
            <For each={tuple().items}>
              {(itemSchema, index) => (
                <div class="space-y-1.5 border-t border-[var(--gi-editor-separator)] pt-2 first:border-t-0 first:pt-0">
                  <div class="text-[11px] font-semibold text-[var(--gi-editor-text-tertiary)] gi-tabular">
                    [{index()}]
                  </div>
                  <JsonSchemaEditor
                    schema={itemSchema}
                    value={arrayValues()[index()]}
                    label={`[${index()}]`}
                    nested
                    onChange={(nextValue) =>
                      props.onChange(
                        replaceTupleItem(
                          arrayValues(),
                          tuple().items,
                          index(),
                          nextValue,
                        ),
                      )
                    }
                  />
                </div>
              )}
            </For>
          </div>
        )}
      </Match>

      <Match when={props.schema.kind === "array" ? props.schema : false}>
        {(arraySchema) => (
          <div class="space-y-3">
            <div class="flex items-center justify-between gap-2">
              <Show when={props.label && !props.nested}>
                <span class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
                  {props.label}
                </span>
              </Show>
              <Button
                size="sm"
                variant="accentSoft"
                onClick={() =>
                  props.onChange([
                    ...arrayValues(),
                    createSchemaDefault(arraySchema().item),
                  ])
                }
              >
                {t("addItem")}
              </Button>
            </div>

            <For each={arrayValues()} keyed={false}>
              {(item, index) => (
                <div class="space-y-1.5 border-t border-[var(--gi-editor-separator)] pt-2.5 first:border-t-0 first:pt-0">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] font-semibold text-[var(--gi-editor-text-tertiary)] gi-tabular">
                      [{index}]
                    </span>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        props.onChange(
                          arrayValues().filter(
                            (_, itemIndex) => itemIndex !== index,
                          ),
                        )
                      }
                    >
                      {t("remove")}
                    </Button>
                  </div>
                  <JsonSchemaEditor
                    schema={arraySchema().item}
                    value={item()}
                    nested
                    onChange={(nextValue) =>
                      props.onChange(
                        replaceArrayItem(arrayValues(), index, nextValue),
                      )
                    }
                  />
                </div>
              )}
            </For>
          </div>
        )}
      </Match>

      <Match when={props.schema.kind === "number"}>
        <FormRow label={props.label ?? t("numberFallback")}>
          <NumberStepper
            ariaLabel={props.label ?? t("numberFallback")}
            value={
              typeof props.value === "number" && Number.isFinite(props.value)
                ? props.value
                : undefined
            }
            mode="number"
            onChange={(value) => props.onChange(value)}
          />
        </FormRow>
      </Match>

      <Match when={props.schema.kind === "boolean"}>
        <FormRow label={props.label ?? t("booleanFallback")}>
          <ToggleSwitch
            ariaLabel={props.label ?? t("booleanFallback")}
            checked={Boolean(props.value)}
            onChange={(value) => props.onChange(value)}
          />
        </FormRow>
      </Match>
    </Switch>
  );
}
