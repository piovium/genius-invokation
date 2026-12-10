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

import { For, Show } from "solid-js";
import { useStateEditorContext } from "../context";
import { EmptyState, FormRow, NumberStepper } from "../ui/Controls";

export function VariableGrid(props: {
  entries: readonly [string, number | undefined][];
  disabled?: boolean;
  readOnlyKeys?: readonly string[];
  emptyText?: string;
  onChange: (key: string, value: number) => void;
}) {
  const { t } = useStateEditorContext();
  const readOnly = () => new Set(props.readOnlyKeys ?? []);

  return (
    <Show
      when={props.entries.length > 0}
      fallback={<EmptyState title={props.emptyText ?? t("noEditableVars")} />}
    >
      <div>
        <For each={props.entries} keyed={([key]) => key}>
          {(entry) => {
            const key = () => entry()[0];
            return (
              <FormRow label={key()}>
                <NumberStepper
                  ariaLabel={key()}
                  value={entry()[1]}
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
  );
}
