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
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "#solid-ui/components/ui/dialog";
import { For } from "solid-js";
import { useI18n } from "../../i18n";
import type { DeckInfo } from "../../pages/Decks";
import { CharacterAvatar } from "../DeckBriefInfo";

export function DeckDialog(props: {
  loading: boolean;
  decks: DeckInfo[];
  selected?: DeckInfo;
  onSelect: (deck: DeckInfo) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog>
      <DialogTrigger
        disabled={props.loading || !props.decks.length}
        render={(part) => <Button {...part} size="sm" />}
      >
        {t("changeDeck")}
      </DialogTrigger>
      <DialogContent
        closeLabel={t("close")}
        initialFocus='[aria-pressed="true"]'
        class="room-dialog block max-w-none sm:max-w-none md:w-[36rem] p-0 overflow-hidden"
      >
        <div class="room-panel md:h-[min(48rem,calc(80dvh))]">
          <DialogHeader>
            <DialogTitle class="text-lg font-bold">
              {t("chooseDeck")}
            </DialogTitle>
          </DialogHeader>
          <div class="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2 md:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] overflow-y-auto overscroll-contain scrollbar-thin-hover p-1">
            <For each={props.decks} fallback={<p>{t("noDeckForProfile")}</p>}>
              {(deck) => (
                <DialogClose
                  action={() => props.onSelect(deck)}
                  aria-pressed={props.selected === deck ? "true" : "false"}
                  render={(part) => (
                    <Button
                      {...part}
                      variant="ghost"
                      class="deck-info-card h-auto min-w-0 flex-col rounded-xl p-2 aria-pressed:ring-2 aria-pressed:ring-primary"
                    />
                  )}
                >
                  <DeckCardContent deck={deck} />
                </DialogClose>
              )}
            </For>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DeckCardContent(props: {
  deck: Pick<DeckInfo, "name" | "characters">;
}) {
  return (
    <>
      <span class="flex w-full justify-center gap-1">
        <For each={props.deck.characters}>
          {(id) => (
            <CharacterAvatar
              id={id}
              class="size-auto w-[min(24%,3rem)] aspect-square"
            />
          )}
        </For>
      </span>
      <span class="max-w-full truncate">{props.deck.name}</span>
    </>
  );
}
