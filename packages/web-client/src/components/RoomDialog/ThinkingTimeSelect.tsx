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

import { Button } from "#solid-ui/components/ui/button";
import { ButtonGroup } from "#solid-ui/components/ui/button-group";
import { Input } from "#solid-ui/components/ui/input";
import { Label } from "#solid-ui/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#solid-ui/components/ui/table";
import "long-press-event";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { useI18n } from "../../i18n";
import { RoomSettingHint } from "./RoomSettingHint";
import { ThinkingTimeHintDetails } from "./ThinkingTimeHintDetails";
import {
  TIME_CONFIGS,
  TIME_FIELDS,
  type TimeConfig,
  type TimeSettings,
} from "./timeConfig";

interface ThinkingTimeSelectProps {
  timing: TimeSettings;
  disabled: boolean;
  onSelect: (config: TimeConfig) => void;
}

export function ThinkingTimeSelect(props: ThinkingTimeSelectProps) {
  const { t } = useI18n();
  const [custom, setCustom] = createSignal(false);
  const editing = () => !props.disabled && custom();
  const matchingTimeConfig = createMemo(() => {
    if (editing()) {
      return;
    }
    return TIME_CONFIGS.find((config) =>
      TIME_FIELDS.every((field) => config[field] === props.timing[field]),
    );
  });

  let self!: HTMLElement;
  const longPressListener = () => {
    if (!props.disabled) {
      setCustom(true);
    }
  };

  onSettled(() => {
    const target = self;
    target?.addEventListener("long-press", longPressListener);
    return () => {
      target?.removeEventListener("long-press", longPressListener);
    };
  });

  return (
    <>
      <div class="flex items-center gap-1">
        <h4
          class="select-none font-medium"
          data-long-press-delay="400"
          onContextMenu={(e) => e.preventDefault()}
          ref={(el) => (self = el)}
        >
          {t("thinkingTime")}
        </h4>
        <Show when={matchingTimeConfig()}>
          <RoomSettingHint label={t("thinkingTime")}>
            <ThinkingTimeHintDetails selected={matchingTimeConfig()} />
          </RoomSettingHint>
        </Show>
      </div>
      <Show when={editing()}>
        <Button variant="outline" size="sm" onClick={() => setCustom(false)}>
          {t("usePresets")}
        </Button>
        <For each={TIME_FIELDS}>
          {(field) => (
            <>
              <Label for={field} class="font-normal">
                {t(field)}
              </Label>
              <div class="flex items-center gap-2 text-muted-foreground">
                <Input
                  id={field}
                  name={field}
                  class="h-8 w-24"
                  type="number"
                  min={
                    field === "rerollTime" || field === "actionTime" ? 25 : 0
                  }
                  max={300}
                  required
                  defaultValue={String(props.timing[field])}
                />
                s
              </div>
            </>
          )}
        </For>
      </Show>
      <Show when={matchingTimeConfig()}>
        <ButtonGroup
          class="max-w-full flex-wrap"
          aria-label={t("thinkingTime")}
        >
          <For each={TIME_CONFIGS}>
            {(config) => (
              <Button
                variant={
                  config === matchingTimeConfig() ? "default" : "outline"
                }
                size="sm"
                class="px-2 lt-md:text-xs"
                aria-pressed={
                  config === matchingTimeConfig() ? "true" : "false"
                }
                disabled={props.disabled}
                onClick={() => props.onSelect(config)}
              >
                {t(config.nameKey)}
              </Button>
            )}
          </For>
        </ButtonGroup>
      </Show>
      <Show when={props.disabled && !matchingTimeConfig()}>
        <div class="w-full lt-sm:col-span-full">
          <Table aria-label={t("thinkingTime")} class="text-xs tabular-nums">
            <TableHeader>
              <TableRow>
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
              <TableRow>
                <For each={TIME_FIELDS}>
                  {(field) => <TableCell>{props.timing[field]}s</TableCell>}
                </For>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </Show>
    </>
  );
}
