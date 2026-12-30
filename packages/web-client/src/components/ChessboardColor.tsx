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
import { Input } from "#solid-ui/components/ui/input";
import { createSignal, For, Show, untrack } from "solid-js";
import { useAuth } from "../auth";
import { AxiosError } from "axios";
import { useI18n } from "../i18n";
import { getErrorMessage } from "../utils";

export const CHESSBOARD_COLORS = [
  "#c0cac3",
  "#537a76",
  "#7f7473",
  "#66588a",
  "#667a4a",
  "#456a90",
  "#783f29",
];

export function ChessboardColor() {
  const { t } = useI18n();
  const { status, updateInfo } = useAuth();
  const [dirty, setDirty] = createSignal<boolean>(false);
  const [color, setColor] = createSignal<string | null>(
    untrack(status).chessboardColor,
  );
  const [loading, setLoading] = createSignal<boolean>(false);
  const saveColor = async () => {
    try {
      setLoading(true);
      await updateInfo({ chessboardColor: color() });
      setDirty(false);
    } catch (e) {
      if (e instanceof AxiosError) {
        alert(getErrorMessage(e));
      }
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div class="flex items-center gap-2 flex-wrap">
      <For each={CHESSBOARD_COLORS}>
        {(presetColor) => (
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={presetColor}
            aria-pressed={color() === presetColor ? "true" : "false"}
            class="rounded-full aria-pressed:ring-2 aria-pressed:ring-ring"
            style={{ "background-color": presetColor }}
            onClick={() => {
              setDirty(true);
              setColor(presetColor);
            }}
          />
        )}
      </For>
      <Input
        type="color"
        class="size-8 p-0"
        aria-label={t("chessboardColor")}
        value={color() ?? "#ffffff"}
        onValueChange={(value) => {
          setDirty(true);
          setColor(value);
        }}
      />
      <Show when={dirty() && color() !== null}>
        <Button disabled={loading()} onClick={saveColor}>
          {t("save")}
        </Button>
        <Button
          variant="outline"
          disabled={loading()}
          onClick={() => {
            setColor(status().chessboardColor);
            setDirty(false);
          }}
        >
          {t("cancel")}
        </Button>
      </Show>
    </div>
  );
}
