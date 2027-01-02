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
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "#solid-ui/components/ui/dialog";
import { Label } from "#solid-ui/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "#solid-ui/components/ui/native-select";
import { staticDecode } from "@gi-tcg/assets-manager";
import type { Deck } from "@gi-tcg/typings";
import axios from "axios";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  Show,
} from "solid-js";
import { useI18n } from "../../i18n";
import type { DeckInfo } from "../../pages/Decks";
import { getErrorMessage } from "../../utils";
import { DeckCardContent } from "./DeckDialog";

interface ActiveBot {
  id: number;
  name: string;
  description: string;
  assignable: boolean;
  config: {
    variants: { id: string; name: string }[];
    presetDecks: { id: string; name?: string; code: string }[];
    acceptCustomDeck: boolean;
  };
}

export interface BotSelection {
  name: string;
  // hack here: string 代表 preset id，number 代表用户的 custom deck id
  deck: DeckInfo<number | string>;
  requestBot: {
    id: number;
    variantId: string;
    deck:
      { kind: "preset"; presetId: string } | { kind: "custom"; code: string };
  };
}

interface BotDialogProps {
  profileId: string;
  decks: DeckInfo[];
  selected?: BotSelection;
  onSelect: (selection: BotSelection) => void;
}

export function BotDialog(props: BotDialogProps) {
  const { t } = useI18n();
  const [open, setOpen] = createSignal(false);
  return (
    <Dialog open={open()} onOpenChange={setOpen}>
      <DialogTrigger render={(part) => <Button {...part} size="sm" />}>
        {t("setBot")}
      </DialogTrigger>
      <DialogContent
        closeLabel={t("close")}
        initialFocus="content"
        class="room-dialog block max-w-none sm:max-w-none md:w-[36rem] p-0 overflow-hidden"
      >
        <div class="room-panel md:h-[min(48rem,calc(80dvh))]">
          <DialogHeader>
            <DialogTitle>{t("chooseBot")}</DialogTitle>
          </DialogHeader>
          <Show when={open()}>
            <Errored
              fallback={(err) =>
                t("loadFailed", { message: getErrorMessage(err()) })
              }
            >
              <Loading fallback={t("loading")}>
                <BotOptions {...props} />
              </Loading>
            </Errored>
          </Show>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function BotOptions(props: BotDialogProps) {
  const { t } = useI18n();
  const bots = createMemo(() =>
    axios
      .get<{ bots: ActiveBot[] }>("bots", {
        params: { scope: "active", profileId: props.profileId },
      })
      .then(({ data }) => data.bots),
  );
  const [id, setId] = createSignal<number>();
  const bot = createMemo(() =>
    bots().find(
      (b) => b.assignable && b.id === (id() ?? props.selected?.requestBot.id),
    ),
  );
  // 外层之前 selected 的值，仅当该 bot 依然可用时给出 
  const previous = createMemo(() =>
    props.selected?.requestBot.id === bot()?.id ? props.selected : void 0,
  );
  const [variant, setVariant] = createSignal<string>();
  const [choice, setChoice] = createSignal<string | number>();
  const variants = () => bot()?.config.variants ?? [];
  const strategy = () =>
    variants().find(
      (v) => v.id === (variant() ?? previous()?.requestBot.variantId),
    ) ?? variants()[0];
  const presets = createMemo<DeckInfo<string>[]>(
    () =>
      bot()?.config.presetDecks.map((p) => ({
        code: p.code,
        id: p.id,
        name: p.name || p.id,
        ...staticDecode(p.code),
      })) ?? [],
  );
  const custom = () => (bot()?.config.acceptCustomDeck ? props.decks : []);
  const selectedDeck = createMemo(() => {
    const deckId = choice() ?? previous()?.deck.id;
    return typeof deckId === "string"
      ? presets().find((p) => p.id === deckId)
      : custom().find((d) => d.id === deckId);
  });
  return (
    <>
      <div class="flex flex-wrap gap-2 overflow-y-auto max-h-32 shrink-0 pb-1 scrollbar-thin-hover">
        <For each={bots()} fallback={<p>{t("noActiveBots")}</p>}>
          {(item) => (
            <Button
              size="sm"
              class="max-w-full"
              variant={bot() === item ? "default" : "outline"}
              disabled={!item.assignable}
              aria-pressed={bot() === item ? "true" : "false"}
              onClick={() => {
                if (item === bot()) {
                  return;
                }
                setId(item.id);
                setChoice();
                setVariant();
              }}
            >
              <span class="truncate">{item.name}</span>
              {!item.assignable && t("botBusy")}
            </Button>
          )}
        </For>
      </div>
      <Show when={bot()}>
        {(current) => (
          <div class="flex flex-1 min-h-0 flex-col gap-3 text-sm">
            <p class="shrink-0 break-all px-1 empty:hidden">
              {current().description}
            </p>
            <Show when={variants().length > 1}>
              <div class="flex shrink-0 items-center gap-3 px-1">
                <Label for="bot-variant" class="shrink-0">
                  {t("botVariant")}
                </Label>
                <NativeSelect
                  id="bot-variant"
                  class="min-w-0 flex-1"
                  value={strategy()?.id}
                  onChange={(e) => setVariant(e.currentTarget.value)}
                >
                  <For each={variants()}>
                    {(v) => (
                      <NativeSelectOption value={v.id}>
                        {v.name}
                      </NativeSelectOption>
                    )}
                  </For>
                </NativeSelect>
              </div>
            </Show>
            <div class="flex flex-1 min-h-0 flex-col gap-3 overflow-y-scroll overscroll-contain scrollbar-thin-hover p-1">
              <For
                each={[
                  {
                    label: t("botPresets"),
                    decks: presets(),
                    show: !!presets().length,
                  },
                  {
                    label: presets().length ? t("botCustom") : t("myDecks"),
                    decks: custom(),
                    show: current().config.acceptCustomDeck,
                  },
                ].filter((group) => group.show)}
                fallback={<p>{t("noDeckForProfile")}</p>}
              >
                {(group) => (
                  <>
                    <h4 class="font-medium">{group.label}</h4>
                    <div class="grid grid-cols-2 gap-2">
                      <For
                        each={group.decks}
                        fallback={
                          <p class="col-span-full">{t("noDeckForProfile")}</p>
                        }
                      >
                        {(deck) => (
                          <Button
                            variant="ghost"
                            class="deck-info-card h-auto min-w-0 flex-col rounded-xl p-2 aria-pressed:ring-2 aria-pressed:ring-primary"
                            aria-pressed={
                              deck === selectedDeck() ? "true" : "false"
                            }
                            onClick={() => setChoice(deck.id)}
                          >
                            <DeckCardContent deck={deck} />
                          </Button>
                        )}
                      </For>
                    </div>
                  </>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>
      <DialogFooter class="mt-auto">
        <DialogClose
          render={(part) => <Button {...part} variant="secondary" />}
        >
          {t("cancel")}
        </DialogClose>
        <DialogClose
          disabled={!selectedDeck()}
          action={() => {
            const deck = selectedDeck()!;
            const current = bot()!;
            props.onSelect({
              name: current.name,
              deck,
              requestBot: {
                id: current.id,
                variantId: strategy()!.id,
                deck:
                  typeof deck.id === "string"
                    ? { kind: "preset", presetId: deck.id }
                    : { kind: "custom", code: deck.code },
              },
            });
          }}
          render={(part) => <Button {...part} />}
        >
          {t("confirm")}
        </DialogClose>
      </DialogFooter>
    </>
  );
}
