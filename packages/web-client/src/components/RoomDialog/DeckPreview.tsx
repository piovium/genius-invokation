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

import type { Deck } from "@gi-tcg/typings";
import { createSignal, For } from "solid-js";
import { useI18n } from "../../i18n";
import { CharacterAvatar, DeckImage } from "../DeckBriefInfo";

interface DeckPreviewProps {
  deck: Deck & { name?: string };
  name?: string;
}

export function DeckPreview(props: DeckPreviewProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = createSignal(
    window.matchMedia("(min-width: 48rem)").matches,
  );
  return (
    <div class="w-full">
      <button
        class="bg-gray-500/20 h-auto w-full flex flex-col p-2 rounded-sm"
        aria-label={t("actionCards")}
        aria-expanded={expanded() ? "true" : "false"}
        onClick={() => setExpanded(!expanded())}
      >
        <span class="mb-1">{props.name || props.deck.name || "\u00a0"}</span>
        <div class="flex w-full justify-center relative gap-1">
          <For each={props.deck.characters}>
            {(id) => (
              <CharacterAvatar
                id={id}
                class="size-auto w-[min(24%,3rem)] aspect-square rounded-full b-gray-500 b-2"
              />
            )}
          </For>
          <i
            class={[
              "i-mdi-chevron-down absolute right-0 top-1/2 translate-y--1/2 w-5 h-5 shrink-0 motion-safe:transition-transform motion-safe:duration-200",
              { "rotate-180": expanded() },
            ]}
          />
        </div>
        <div
          class="grid grid-rows-[1fr] aria-hidden:grid-rows-[0fr] aria-hidden:opacity-0 motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-200"
          aria-hidden={expanded() ? "false" : "true"}
        >
          <div class="overflow-hidden">
            <div class="grid grid-cols-15 gap-row-4px pt-1 pb-2px pl-2px pr-[calc(3%+4px)]">
              <For each={props.deck.cards}>
                {(id) => (
                  <DeckImage
                    id={id}
                    class="w-145% max-w-none aspect-ratio-7/12 rounded-[12%] b-gray-500 b-2 box-content"
                  />
                )}
              </For>
            </div>
          </div>
        </div>
      </button>
    </div>
  );
}
