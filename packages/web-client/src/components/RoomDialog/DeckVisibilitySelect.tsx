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
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { Button } from "#solid-ui/components/ui/button";
import { ButtonGroup } from "#solid-ui/components/ui/button-group";
import { For } from "solid-js";
import { useI18n } from "../../i18n";
import type { HostDeckVisibility } from "../../utils";
import { RoomSettingHint } from "./RoomSettingHint";

export function DeckVisibilitySelect(props: {
  value: HostDeckVisibility;
  disabled?: boolean;
  onSelect?: (value: HostDeckVisibility) => void;
}) {
  const { t } = useI18n();
  const options = [
    { value: "visible", nameKey: "deckVisibilityVisible" },
    { value: "hideCards", nameKey: "deckVisibilityHideCards" },
    { value: "hideAll", nameKey: "deckVisibilityHideAll" },
  ] as const;

  return (
    <div class="flex flex-col items-start gap-2 mb-3">
      <div class="flex items-center gap-1">
        <h4 class="font-medium">{t("hostDeckVisibility")}</h4>
        <RoomSettingHint label={t("hostDeckVisibility")}>
          {t("hostDeckVisibilityHint")}
        </RoomSettingHint>
      </div>
      <ButtonGroup
        class="max-w-full flex-wrap"
        aria-label={t("hostDeckVisibility")}
      >
        <For each={options}>
          {(option) => (
            <Button
              type="button"
              variant={props.value === option.value ? "default" : "outline"}
              size="sm"
              class="px-2 lt-md:text-xs"
              aria-pressed={props.value === option.value ? "true" : "false"}
              disabled={props.disabled}
              onClick={() => props.onSelect?.(option.value)}
            >
              {t(option.nameKey)}
            </Button>
          )}
        </For>
      </ButtonGroup>
    </div>
  );
}
