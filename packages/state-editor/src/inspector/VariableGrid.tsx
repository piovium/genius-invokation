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

import { For, Show, createMemo } from "solid-js";
import { useStateEditorContext } from "../context";
import { Button, EmptyState, FormRow, NumberStepper } from "../ui/Controls";

interface VariableConfigBound {
  readonly initialValue: number;
  readonly lowerBound: number;
  readonly upperBound: number;
}

export function VariableGrid(props: {
  entries: readonly [string, number | undefined][];
  varConfigs?: Readonly<Record<string, VariableConfigBound>>;
  disabled?: boolean;
  readOnlyKeys?: readonly string[];
  emptyText?: string;
  onChange: (key: string, value: number) => void;
  onRestoreDefaults?: (defaults: Readonly<Record<string, number>>) => void;
}) {
  const { t } = useStateEditorContext();
  const readOnly = () => new Set(props.readOnlyKeys ?? []);

  const missingDefaults = createMemo(() => {
    if (!props.varConfigs) {
      return [] as readonly (readonly [string, VariableConfigBound])[];
    }
    const existingKeys = new Set(props.entries.map(([key]) => key));
    return Object.entries(props.varConfigs).filter(
      ([key]) => !existingKeys.has(key),
    );
  });

  const handleRestoreDefaults = () => {
    const missing = missingDefaults();
    if (missing.length === 0) {
      return;
    }
    if (props.onRestoreDefaults) {
      props.onRestoreDefaults(
        Object.fromEntries(
          missing.map(([key, config]) => [key, config.initialValue]),
        ),
      );
      return;
    }
    missing.forEach(([key, config]) => {
      props.onChange(key, config.initialValue);
    });
  };

  return (
    <div class="space-y-2">
      <Show
        when={props.entries.length > 0}
        fallback={<EmptyState title={props.emptyText ?? t("noEditableVars")} />}
      >
        <div>
          <For each={props.entries} keyed={([key]) => key}>
            {(entry) => {
              const key = () => entry()[0];
              const config = () => props.varConfigs?.[key()];
              const min = () => {
                const bound = config()?.lowerBound;
                return typeof bound === "number" && Number.isFinite(bound)
                  ? bound
                  : undefined;
              };
              const max = () => {
                const bound = config()?.upperBound;
                return typeof bound === "number" && Number.isFinite(bound)
                  ? bound
                  : undefined;
              };
              return (
                <FormRow label={key()}>
                  <NumberStepper
                    ariaLabel={key()}
                    value={entry()[1]}
                    min={min()}
                    max={max()}
                    disabled={props.disabled}
                    readOnly={readOnly().has(key())}
                    onChange={(nextValue) => props.onChange(key(), nextValue)}
                  />
                </FormRow>
              );
            }}
          </For>
        </div>
      </Show>

      <Show when={missingDefaults().length > 0}>
        <div class="pt-1">
          <Button
            size="sm"
            variant="subtle"
            disabled={props.disabled}
            onClick={handleRestoreDefaults}
          >
            + Restore default vars ({missingDefaults().length})
          </Button>
        </div>
      </Show>
    </div>
  );
}
