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
import type { ExpressiveJSONSchema } from "ya-json-schema-types";
import { useStateEditorContext } from "../context";
import { createSchemaDefault } from "../state/factory";
import {
  Button,
  EmptyState,
  FormRow,
  NumberStepper,
  Switch as ToggleSwitch,
} from "../ui/Controls";
import { GroupedSection } from "../ui/Surface";

interface JsonSchemaEditorProps {
  schema: ExpressiveJSONSchema;
  value: unknown;
  label?: string;
  nested?: boolean;
  onChange: (value: unknown) => void;
}

type PropertySegment =
  | {
      readonly kind: "scalars";
      readonly entries: readonly (readonly [string, ExpressiveJSONSchema])[];
    }
  | {
      readonly kind: "complex";
      readonly key: string;
      readonly schema: ExpressiveJSONSchema;
    };

function replaceArrayItem<T>(source: readonly T[], index: number, value: T): T[] {
  const next = [...source];
  next[index] = value;
  return next;
}

function groupObjectProperties(
  properties: Record<string, unknown>,
): PropertySegment[] {
  const segments: PropertySegment[] = [];
  let pendingScalars: [string, ExpressiveJSONSchema][] = [];

  for (const [key, rawSchema] of Object.entries(properties)) {
    const typed = rawSchema as ExpressiveJSONSchema;
    if (typed?.type === "number" || typed?.type === "boolean") {
      pendingScalars.push([key, typed]);
    } else {
      if (pendingScalars.length > 0) {
        segments.push({ kind: "scalars", entries: pendingScalars });
        pendingScalars = [];
      }
      segments.push({ kind: "complex", key, schema: typed });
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
    props.schema?.type === "object"
      ? groupObjectProperties(
          (props.schema?.properties as Record<string, unknown>) ?? {},
        )
      : [],
  );

  const updateProperty = (key: string, nextValue: unknown) => {
    props.onChange({
      ...((props.value as Record<string, unknown>) ?? {}),
      [key]: nextValue,
    });
  };

  return (
    <Switch fallback={<EmptyState title={t("unsupportedSchema")} />}>
      <Match when={props.schema?.type === "object"}>
        <div class="space-y-3">
          <For each={propertySegments()}>
            {(segment) => (
              <Show
                when={segment.kind === "scalars"}
                fallback={(() => {
                  const complex = segment as Extract<
                    PropertySegment,
                    { kind: "complex" }
                  >;
                  return (
                    <Show
                      when={props.nested}
                      fallback={
                        <GroupedSection title={complex.key} surface="subtle">
                          <JsonSchemaEditor
                            schema={complex.schema}
                            value={
                              (props.value as Record<string, unknown> | null)?.[
                                complex.key
                              ]
                            }
                            label={complex.key}
                            nested
                            onChange={(nextValue) =>
                              updateProperty(complex.key, nextValue)
                            }
                          />
                        </GroupedSection>
                      }
                    >
                      <div class="space-y-2 border-t border-[var(--gi-editor-separator)] pt-2 first:border-t-0 first:pt-0">
                        <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
                          {complex.key}
                        </div>
                        <div class="border-l-2 border-[var(--gi-editor-separator)] pl-3">
                          <JsonSchemaEditor
                            schema={complex.schema}
                            value={
                              (props.value as Record<string, unknown> | null)?.[
                                complex.key
                              ]
                            }
                            label={complex.key}
                            nested
                            onChange={(nextValue) =>
                              updateProperty(complex.key, nextValue)
                            }
                          />
                        </div>
                      </div>
                    </Show>
                  );
                })()}
              >
                {(() => {
                  const scalars = segment as Extract<
                    PropertySegment,
                    { kind: "scalars" }
                  >;
                  const renderRows = () => (
                    <For each={scalars.entries}>
                      {([key, childSchema]) => (
                        <JsonSchemaEditor
                          schema={childSchema}
                          value={
                            (props.value as Record<string, unknown> | null)?.[
                              key
                            ]
                          }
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
                })()}
              </Show>
            )}
          </For>
        </div>
      </Match>

      <Match
        when={
          props.schema?.type === "array" &&
          Array.isArray(props.schema?.prefixItems)
        }
      >
        <div class="space-y-3">
          <Show when={props.label && !props.nested}>
            <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
              {props.label}
            </div>
          </Show>
          <For each={props.schema.prefixItems as ExpressiveJSONSchema[]}>
            {(itemSchema, index) => (
              <div class="space-y-1.5 border-t border-[var(--gi-editor-separator)] pt-2 first:border-t-0 first:pt-0">
                <div class="text-[11px] font-semibold text-[var(--gi-editor-text-tertiary)] gi-tabular">
                  [{index()}]
                </div>
                <JsonSchemaEditor
                  schema={itemSchema}
                  value={(props.value as unknown[])?.[index()]}
                  label={`[${index()}]`}
                  nested
                  onChange={(nextValue) =>
                    props.onChange(
                      replaceArrayItem(
                        Array.isArray(props.value) ? props.value : [],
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
      </Match>

      <Match when={props.schema?.type === "array"}>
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
              disabled={!props.schema?.items}
              onClick={() => {
                const current = Array.isArray(props.value) ? props.value : [];
                props.onChange([
                  ...current,
                  createSchemaDefault(
                    props.schema.items as ExpressiveJSONSchema,
                  ),
                ]);
              }}
            >
              {t("addItem")}
            </Button>
          </div>

          <For each={Array.isArray(props.value) ? props.value : []}>
            {(item, index) => (
              <div class="space-y-1.5 border-t border-[var(--gi-editor-separator)] pt-2.5 first:border-t-0 first:pt-0">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-semibold text-[var(--gi-editor-text-tertiary)] gi-tabular">
                    [{index()}]
                  </span>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() =>
                      props.onChange(
                        (Array.isArray(props.value) ? props.value : []).filter(
                          (_, itemIndex) => itemIndex !== index(),
                        ),
                      )
                    }
                  >
                    {t("remove")}
                  </Button>
                </div>
                <JsonSchemaEditor
                  schema={props.schema.items as ExpressiveJSONSchema}
                  value={item}
                  nested
                  onChange={(nextValue) =>
                    props.onChange(
                      replaceArrayItem(
                        Array.isArray(props.value) ? props.value : [],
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
      </Match>

      <Match when={props.schema?.type === "number"}>
        <FormRow label={props.label ?? t("numberFallback")}>
          <NumberStepper
            ariaLabel={props.label ?? t("numberFallback")}
            value={typeof props.value === "number" ? props.value : 0}
            mode="number"
            onChange={(value) => props.onChange(value)}
          />
        </FormRow>
      </Match>

      <Match when={props.schema?.type === "boolean"}>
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
