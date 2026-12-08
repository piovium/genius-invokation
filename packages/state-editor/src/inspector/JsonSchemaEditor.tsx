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

import { For, Match, Show, Switch } from "solid-js";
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
  onChange: (value: unknown) => void;
}

function replaceArrayItem<T>(source: readonly T[], index: number, value: T): T[] {
  const next = [...source];
  next[index] = value;
  return next;
}

export function JsonSchemaEditor(props: JsonSchemaEditorProps) {
  const { t } = useStateEditorContext();

  return (
    <Switch fallback={<EmptyState title={t("unsupportedSchema")} />}>
      <Match when={props.schema?.type === "object"}>
        <div class="space-y-3">
          <For
            each={Object.entries(
              (props.schema?.properties as Record<string, unknown>) ?? {},
            )}
          >
            {([key, childSchema]) => {
              const typed = childSchema as ExpressiveJSONSchema;
              const isScalar =
                typed?.type === "number" || typed?.type === "boolean";
              const updateProp = (nextValue: unknown) =>
                props.onChange({
                  ...((props.value as Record<string, unknown>) ?? {}),
                  [key]: nextValue,
                });
              return (
                <Show
                  when={isScalar}
                  fallback={
                    <GroupedSection title={key}>
                      <JsonSchemaEditor
                        schema={typed}
                        value={
                          (props.value as Record<string, unknown> | null)?.[key]
                        }
                        label={key}
                        onChange={updateProp}
                      />
                    </GroupedSection>
                  }
                >
                  <GroupedSection>
                    <JsonSchemaEditor
                      schema={typed}
                      value={
                        (props.value as Record<string, unknown> | null)?.[key]
                      }
                      label={key}
                      onChange={updateProp}
                    />
                  </GroupedSection>
                </Show>
              );
            }}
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
          <Show when={props.label}>
            <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
              {props.label}
            </div>
          </Show>
          <For each={props.schema.prefixItems as ExpressiveJSONSchema[]}>
            {(itemSchema, index) => (
              <GroupedSection title={`[${index()}]`}>
                <JsonSchemaEditor
                  schema={itemSchema}
                  value={(props.value as unknown[])?.[index()]}
                  label={`[${index()}]`}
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
              </GroupedSection>
            )}
          </For>
        </div>
      </Match>

      <Match when={props.schema?.type === "array"}>
        <div class="space-y-3">
          <div class="flex items-center justify-between gap-2">
            <Show when={props.label}>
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
              <GroupedSection
                title={`[${index()}]`}
                headerRight={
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
                }
              >
                <JsonSchemaEditor
                  schema={props.schema.items as ExpressiveJSONSchema}
                  value={item}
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
              </GroupedSection>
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
