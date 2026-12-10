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

import {
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from "solid-js";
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
  SelectField,
  Switch as ToggleSwitch,
} from "../ui/Controls";
import { TrashIcon } from "../ui/Icons";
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

function isScalarSchema(schema: EditableSchema): boolean {
  return (
    schema.kind === "string" ||
    schema.kind === "enum" ||
    schema.kind === "integer" ||
    schema.kind === "number" ||
    schema.kind === "boolean"
  );
}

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
  const pending: [string, EditableSchema][] = [];
  properties.forEach((child, key) => {
    if (isScalarSchema(child)) {
      pending.push([key, child]);
      return;
    }
    if (pending.length > 0) {
      segments.push({ kind: "scalars", entries: pending.splice(0) });
    }
    segments.push({ kind: "complex", key, schema: child });
  });
  if (pending.length > 0) {
    segments.push({ kind: "scalars", entries: pending });
  }
  return segments;
}

export function RawJsonValueEditor(props: {
  value: unknown;
  label?: string;
  onChange: (value: unknown) => void;
}) {
  const { t } = useStateEditorContext();
  let textareaRef!: HTMLTextAreaElement;
  const formatJson = (val: unknown) => JSON.stringify(val ?? null, null, 2);
  const [text, setText] = createSignal(untrack(() => formatJson(props.value)));
  const [parseError, setParseError] = createSignal<string | null>(null);

  createEffect(
    () => formatJson(props.value),
    (nextText) => {
      const isFocused =
        typeof document !== "undefined" &&
        document.activeElement === textareaRef;
      if (!isFocused) {
        setText(nextText);
        setParseError(null);
      }
    },
  );

  const handleInput = (raw: string) => {
    setText(raw);
    try {
      const parsed: unknown = JSON.parse(raw);
      setParseError(null);
      props.onChange(parsed);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleBlur = () => {
    if (parseError() !== null) {
      setText(formatJson(props.value));
      setParseError(null);
    }
  };

  return (
    <div class="space-y-1.5">
      <Show when={props.label}>
        <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
          {props.label}
        </div>
      </Show>
      <textarea
        ref={textareaRef}
        value={text()}
        onInput={(event) => handleInput(event.currentTarget.value)}
        onBlur={handleBlur}
        placeholder={t("rawJson")}
        class="w-full min-h-[120px] rounded-[7px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] px-2.5 py-2 text-[12px] font-mono text-[var(--gi-editor-text)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition resize-y gi-editor-scroll"
      />
      <Show when={parseError()}>
        {(err) => (
          <div class="text-[11px] text-[var(--gi-editor-danger-text)]">
            {err()}
          </div>
        )}
      </Show>
    </div>
  );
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
    Array.from(props.schema.properties.entries()).forEach(
      ([propKey, childSchema]) => {
        if (propKey === key) {
          next[propKey] = nextValue;
        } else if (!(propKey in next)) {
          next[propKey] = createSchemaDefault(childSchema);
        }
      },
    );
    props.onChange(next);
  };

  return (
    <Switch
      fallback={
        <RawJsonValueEditor
          value={props.value}
          label={props.label}
          onChange={props.onChange}
        />
      }
    >
      <Match when={propertySegments()}>
        {(segments) => (
          <Show
            when={segments().length > 0}
            fallback={<EmptyState title={t("noEditableVars")} />}
          >
            <div class="space-y-3">
              <For each={segments()} keyed={false}>
                {(segment) => {
                  const scalarSegment = () => {
                    const s = segment();
                    return s.kind === "scalars" ? s : false;
                  };
                  const complexSegment = () => {
                    const s = segment();
                    return s.kind === "complex" ? s : false;
                  };
                  return (
                    <>
                      <Show when={scalarSegment()}>
                        {(scalars) => {
                          const renderRows = () => (
                            <For
                              each={scalars().entries}
                              keyed={([key]) => key}
                            >
                              {(entry) => (
                                <JsonSchemaEditor
                                  schema={entry()[1]}
                                  value={objectRecord()[entry()[0]]}
                                  label={entry()[0]}
                                  nested
                                  onChange={(nextValue) =>
                                    updateProperty(entry()[0], nextValue)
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
                      <Show when={complexSegment()}>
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
                  );
                }}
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
                    <button
                      type="button"
                      aria-label={t("remove")}
                      title={t("remove")}
                      onClick={() =>
                        props.onChange(
                          arrayValues().filter(
                            (_, itemIndex) => itemIndex !== index,
                          ),
                        )
                      }
                      class="w-6 h-6 rounded-[6px] flex items-center justify-center text-[var(--gi-editor-text-tertiary)] hover:bg-[var(--gi-editor-danger-soft)] hover:text-[var(--gi-editor-danger-text)] transition-colors cursor-pointer"
                    >
                      <TrashIcon class="w-3.5 h-3.5" />
                    </button>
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

      <Match when={props.schema.kind === "string"}>
        <FormRow label={props.label ?? t("stringFallback")}>
          <input
            type="text"
            aria-label={props.label ?? t("stringFallback")}
            value={typeof props.value === "string" ? props.value : ""}
            onInput={(event) => props.onChange(event.currentTarget.value)}
            class="h-[28px] w-44 max-w-full rounded-[6px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] px-2.5 text-[13px] text-[var(--gi-editor-text)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition"
          />
        </FormRow>
      </Match>

      <Match when={props.schema.kind === "enum" ? props.schema : false}>
        {(enumSchema) => {
          const matchedIndex = () =>
            enumSchema().values.findIndex((val) => Object.is(val, props.value));
          const options = createMemo(() => {
            const baseOptions = enumSchema().values.map((val, idx) => ({
              value: idx,
              label: typeof val === "string" ? val : JSON.stringify(val),
              disabled: false,
            }));
            if (matchedIndex() === -1) {
              return [
                {
                  value: -1,
                  label: t("enumInvalidOption", { value: String(props.value) }),
                  disabled: true,
                },
                ...baseOptions,
              ];
            }
            return baseOptions;
          });
          return (
            <FormRow label={props.label ?? t("enumFallback")}>
              <SelectField
                ariaLabel={props.label ?? t("enumFallback")}
                value={matchedIndex()}
                options={options()}
                onChange={(idx) => {
                  if (idx >= 0 && idx < enumSchema().values.length) {
                    props.onChange(enumSchema().values[idx]);
                  }
                }}
              />
            </FormRow>
          );
        }}
      </Match>

      <Match when={props.schema.kind === "integer" ? props.schema : false}>
        {(intSchema) => (
          <FormRow label={props.label ?? t("numberFallback")}>
            <NumberStepper
              ariaLabel={props.label ?? t("numberFallback")}
              value={
                typeof props.value === "number" && Number.isFinite(props.value)
                  ? props.value
                  : undefined
              }
              mode="integer"
              min={intSchema().minimum}
              max={intSchema().maximum}
              onChange={(value) => props.onChange(value)}
            />
          </FormRow>
        )}
      </Match>

      <Match when={props.schema.kind === "number" ? props.schema : false}>
        {(numSchema) => (
          <FormRow label={props.label ?? t("numberFallback")}>
            <NumberStepper
              ariaLabel={props.label ?? t("numberFallback")}
              value={
                typeof props.value === "number" && Number.isFinite(props.value)
                  ? props.value
                  : undefined
              }
              mode="number"
              min={numSchema().minimum}
              max={numSchema().maximum}
              onChange={(value) => props.onChange(value)}
            />
          </FormRow>
        )}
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
