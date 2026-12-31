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

import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#solid-ui/components/ui/table";
import { For, Show } from "solid-js";
import { useI18n } from "../../i18n";
import { TIME_CONFIGS, TIME_FIELDS, type TimeConfig } from "./timeConfig";

export function ThinkingTimeHintDetails(props: { selected?: TimeConfig }) {
  const { t } = useI18n();

  return (
    <>
      <Table class="caption-top text-xs tabular-nums">
        <TableCaption class="mt-0 mb-2">
          {t("timeConfigComparison")}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{t("timeConfigPreset")}</TableHead>
            <For each={TIME_FIELDS}>
              {(field) => (
                <TableHead scope="col" class="whitespace-normal">
                  {t(field)}
                </TableHead>
              )}
            </For>
          </TableRow>
        </TableHeader>
        <TableBody>
          <For each={TIME_CONFIGS}>
            {(config) => (
              <TableRow
                aria-current={config === props.selected ? "true" : undefined}
                data-state={config === props.selected ? "selected" : undefined}
              >
                <TableHead scope="row">
                  <span class="block">{t(config.nameKey)}</span>
                  <Show when={config.estimationTime}>
                    <span class="block font-normal text-muted-foreground">
                      {t("estimatedEachRound", {
                        minutes: config.estimationTime,
                      })}
                    </span>
                  </Show>
                </TableHead>
                <For each={TIME_FIELDS}>
                  {(field) => <TableCell>{config[field]}</TableCell>}
                </For>
              </TableRow>
            )}
          </For>
        </TableBody>
      </Table>
      <p class="mt-2 text-muted-foreground">{t("timeConfigHintFooter")}</p>
    </>
  );
}
