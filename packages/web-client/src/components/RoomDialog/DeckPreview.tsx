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
import { createSignal, For, Show } from "solid-js";
import { useI18n } from "../../i18n";
import type { HostDeckVisibility } from "../../utils";
import {
  CharacterAvatar,
  CharacterAvatarPlaceholder,
  DeckImage,
} from "../DeckBriefInfo";

interface DeckPreviewProps {
  deck: Deck & { name?: string };
  name?: string;
  visibility?: HostDeckVisibility;
}

export function DeckPreview(props: DeckPreviewProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = createSignal(
    window.matchMedia("(min-width: 48rem)").matches,
  );
  const hideCards = () =>
    props.visibility === "hideCards" || props.visibility === "hideAll";
  const characterClass =
    "size-auto w-[min(24%,3rem)] aspect-square rounded-full b-gray-500 b-2";
  const cardClass =
    "w-145% max-w-none aspect-ratio-7/12 rounded-[12%] b-gray-500 b-2 box-content";
  return (
    <div class="w-full">
      <button
        type="button"
        class="bg-gray-500/20 h-auto w-full flex flex-col p-2 rounded-sm"
        aria-label={t("actionCards")}
        aria-expanded={expanded() ? "true" : "false"}
        onClick={() => setExpanded(!expanded())}
      >
        <span class="mb-1 w-full">
          <Show
            when={!hideCards()}
            fallback={
              <span
                role="img"
                aria-label={t("hiddenDeckName")}
                class="inline-block align-middle h-4 w-2/3 rounded-sm bg-gray-400"
              />
            }
          >
            {props.name || props.deck.name || "\u00a0"}
          </Show>
        </span>
        <div class="flex w-full justify-center relative gap-1">
          <For
            each={
              props.visibility === "hideAll"
                ? [null, null, null]
                : props.deck.characters
            }
          >
            {(id) => (
              <Show
                when={id}
                fallback={
                  <CharacterAvatarPlaceholder class={characterClass} />
                }
              >
                {(id) => <CharacterAvatar id={id()} class={characterClass} />}
              </Show>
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
            <div class="relative grid grid-cols-15 gap-row-4px pt-1 pb-2px pl-2px pr-[calc(3%+4px)]">
              {/* The same grid sizes the hidden deck at every viewport width. */}
              <For
                each={
                  hideCards()
                    ? Array.from({ length: 30 }, () => null)
                    : props.deck.cards
                }
              >
                {(id) => (
                  <Show
                    when={id}
                    fallback={
                      <span
                        aria-hidden="true"
                        class={[cardClass, "invisible"]}
                      />
                    }
                  >
                    {(id) => <DeckImage id={id()} class={cardClass} />}
                  </Show>
                )}
              </For>
              <Show when={hideCards()}>
                <span
                  role="img"
                  aria-label={t("hiddenActionCards")}
                  class="absolute inset-0 rounded-sm bg-gray-400"
                />
              </Show>
            </div>
          </div>
        </div>
      </button>
    </div>
  );
}
