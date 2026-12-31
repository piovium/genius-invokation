// Copyright (C) 2024-2025 Guyutongxue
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

import { For, Show } from "solid-js";
import { useI18n } from "../../i18n";
import { TIME_CONFIGS, TIME_FIELDS, type TimeConfig } from "./timeConfig";

export function ThinkingTimeHintDetails(props: { selected?: TimeConfig }) {
  const { t } = useI18n();

  return (
    <>
      <table class="w-full table-fixed border-collapse text-center tabular-nums">
        <caption class="mb-2 text-left font-medium">
          {t("timeConfigComparison")}
        </caption>
        <thead>
          <tr>
            <th scope="col" class="w-1/3 px-1 py-1.5 text-left font-medium">
              {t("timeConfigPreset")}
            </th>
            <For each={TIME_FIELDS}>
              {(field) => (
                <th
                  scope="col"
                  class="whitespace-pre-line px-1 py-1.5 font-medium leading-tight"
                >
                  {t(field)}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={TIME_CONFIGS}>
            {(config) => (
              <tr
                aria-current={config === props.selected ? "true" : undefined}
                class={[
                  "border-t border-border/60",
                  { "bg-primary/10": config === props.selected },
                ]}
              >
                <th scope="row" class="px-1 py-1.5 text-left font-medium">
                  <span class="block">{t(config.nameKey)}</span>
                  <Show when={config.estimationTime}>
                    <span class="block font-normal text-muted-foreground">
                      {t("estimatedEachRound", {
                        minutes: config.estimationTime,
                      })}
                    </span>
                  </Show>
                </th>
                <For each={TIME_FIELDS}>
                  {(field) => <td class="px-1 py-1.5">{config[field]}</td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <p class="mt-2 text-muted-foreground">{t("timeConfigHintFooter")}</p>
    </>
  );
}
