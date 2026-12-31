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
  const customColor = () => {
    const value = color();
    return value && !CHESSBOARD_COLORS.includes(value) ? value : void 0;
  };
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
      <div
        class="relative size-8 rounded-full p-1 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 data-[selected]:ring-2 data-[selected]:ring-ring"
        data-selected={!!customColor() || void 0}
        style={{
          background:
            "conic-gradient(red, yellow, lime, aqua, blue, fuchsia, red)",
        }}
      >
        <span
          aria-hidden="true"
          class="flex size-full items-center justify-center rounded-full bg-background"
          style={{ "background-color": customColor() }}
        >
          <Show when={!customColor()}>
            <i class="i-mdi-eyedropper" />
          </Show>
        </span>
        <Input
          type="color"
          class="absolute inset-0 size-full cursor-pointer rounded-full p-0 opacity-0"
          aria-label={t("chessboardColor")}
          value={color() ?? "#ffffff"}
          onValueChange={(value) => {
            setDirty(true);
            setColor(value);
          }}
        />
      </div>
      <Show when={dirty() && color() !== null}>
        <Button variant="success" disabled={loading()} onClick={saveColor}>
          {t("save")}
        </Button>
        <Button
          variant="secondary"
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
