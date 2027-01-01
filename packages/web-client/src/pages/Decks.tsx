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

import { Button, buttonVariants } from "#solid-ui/components/ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
} from "#solid-ui/components/ui/pagination";
import { paths } from "../router";
import {
  action,
  affects,
  refresh,
  createMemo,
  createSignal,
  isPending,
  Loading,
  Errored,
  For,
  Show,
  type Accessor,
} from "solid-js";
import { Layout } from "../layouts/Layout";
import axios, { AxiosError } from "axios";
import { DeckBriefInfo } from "../components/DeckBriefInfo";
import type { Deck } from "@gi-tcg/typings";
import { useGuestDecks } from "../guest";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import { getErrorMessage } from "../utils";

export interface DeckInfo extends Deck {
  id: number;
  name: string;
  code: string;
  requiredVersion: number;
}

interface DecksResponse {
  count: number;
  data: DeckInfo[];
}

const PAGE_SIZE = 50;

export function useDecks(page?: Accessor<number>) {
  const { status } = useAuth();
  const [guestDecks] = useGuestDecks();
  return createMemo<DecksResponse>(() => {
    const pageNum = page?.() ?? 1;
    const { type } = status();
    const skip = (pageNum - 1) * PAGE_SIZE;
    if (type === "user") {
      return axios
        .get<DecksResponse>("decks", {
          params: { skip: skip || void 0, take: PAGE_SIZE },
        })
        .then(({ data }) => data);
    }
    const data = type === "guest" ? guestDecks() : [];
    return {
      count: data.length,
      data: data.slice(skip, skip + PAGE_SIZE),
    };
  });
}

export default function Decks() {
  const { t } = useI18n();
  const { status } = useAuth();

  const [page, setPage] = createSignal(1);
  const pageCount = () => Math.ceil(decks().count / PAGE_SIZE);

  const decks = useDecks(page);
  const [, { pinGuestDeck, removeGuestDecks, limited }] = useGuestDecks();

  const [selected, setSelected] = createSignal<Set<number> | null>(null);
  const pageIds = createMemo(
    () => new Set(decks().data.map((deck) => deck.id)),
  );
  const toggleSelection = (ids: Set<number>) => {
    const current = selected()!;
    setSelected(
      ids.isSubsetOf(current) ? current.difference(ids) : current.union(ids),
    );
  };

  const pinDeck = action(function* (deck: DeckInfo) {
    const { type } = status();
    try {
      if (type === "guest") {
        yield pinGuestDeck(deck.id);
      } else if (type === "user") {
        affects(decks);
        // Updating the deck bumps updatedAt and puts it first in the list.
        yield axios.patch(`decks/${deck.id}`, { name: deck.name });
        if (page() === 1) {
          yield refresh(decks);
        }
      }
      setPage(1);
    } catch (e) {
      if (e instanceof AxiosError) {
        alert(getErrorMessage(e) || t("pinFailed"));
      }
      console.error(e);
    }
  });

  const deleteDecks = action(function* (ids: ReadonlySet<number>) {
    const { type } = status();
    const lastPage = Math.max(
      1,
      Math.ceil((decks().count - ids.size) / PAGE_SIZE),
    );
    try {
      if (type === "guest") {
        yield removeGuestDecks(ids);
      } else if (type === "user") {
        affects(decks);
        yield axios.post("decks/batch-delete", { ids: [...ids] });
        if (page() <= lastPage) {
          yield refresh(decks);
        }
      }
      setPage(Math.min(page(), lastPage));
      setSelected(null);
    } catch (e) {
      alert(getErrorMessage(e));
      console.error(e);
    }
  });

  const deleteSelected = () => {
    const ids = selected()!;
    if (confirm(t("deleteDecksConfirm", { count: ids.size }))) {
      deleteDecks(ids);
    }
  };

  return (
    <Layout>
      <div class="container mx-auto h-full px-2 flex flex-col">
        <Errored
          fallback={(err) =>
            t("loadFailed", { message: getErrorMessage(err()) })
          }
        >
          <Loading on={status().type} fallback={t("loading")}>
            <div
              class="flex flex-wrap gap-2 justify-between items-center mb-4"
              inert={isPending(decks)}
            >
              <h2 class="text-xl md:text-2xl font-bold">
                {t("myDecks")} ({decks().count})
              </h2>
              <div class="flex flex-wrap gap-2">
                <Show when={pageCount() > 1}>
                  <Pagination class="w-auto" aria-label={t("myDecks")}>
                    <PaginationContent>
                      <PaginationItem>
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label={t("previousPage")}
                          disabled={page() === 1}
                          onClick={() => setPage(page() - 1)}
                        >
                          <i class="i-mdi-chevron-left" />
                        </Button>
                      </PaginationItem>
                      <PaginationItem aria-live="polite">
                        {page()} / {pageCount()}
                      </PaginationItem>
                      <PaginationItem>
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label={t("nextPage")}
                          disabled={page() >= pageCount()}
                          onClick={() => setPage(page() + 1)}
                        >
                          <i class="i-mdi-chevron-right" />
                        </Button>
                      </PaginationItem>
                    </PaginationContent>
                  </Pagination>
                </Show>
                <Show
                  when={selected()}
                  fallback={
                    <>
                      <Show when={decks().count > 0}>
                        <Button
                          variant="ghost"
                          onClick={() => setSelected(new Set())}
                        >
                          {t("selectDecks")}
                        </Button>
                      </Show>
                      <Show
                        when={!limited()}
                        fallback={
                          <span class="text-sm text-gray-600 self-center">
                            {t("guestDeckLimitReached")}
                          </span>
                        }
                      >
                        <a class={buttonVariants({ variant: "success" })} href={paths.decks("new")}>
                          <i class="i-mdi-plus" /> {t("add")}
                        </a>
                      </Show>
                    </>
                  }
                >
                  {(selection) => (
                    <>
                      <Button
                        variant="secondary"
                        onClick={() => toggleSelection(pageIds())}
                      >
                        {pageIds().isSubsetOf(selection())
                          ? t("clearPage")
                          : t("selectPage")}
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={!selection().size}
                        onClick={deleteSelected}
                      >
                        {t("deleteSelected", { count: selection().size })}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => setSelected(null)}
                      >
                        {t("cancel")}
                      </Button>
                    </>
                  )}
                </Show>
              </div>
            </div>
            <ul
              inert={isPending(decks)}
              class="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2 md:grid-cols-[repeat(auto-fill,minmax(240px,1fr))] md:gap-3 md:overflow-y-auto scrollbar-thin-hover"
            >
              <For
                each={decks().data}
                fallback={
                  <li class="p-4 text-gray-500">{t("noDecksAddHint")}</li>
                }
              >
                {(deckData) => (
                  <li>
                    <DeckBriefInfo
                      editable
                      onDelete={() => deleteDecks(new Set([deckData.id]))}
                      onPin={() => pinDeck(deckData)}
                      selected={selected()?.has(deckData.id)}
                      onSelect={
                        selected()
                          ? () => toggleSelection(new Set([deckData.id]))
                          : void 0
                      }
                      {...deckData}
                    />
                  </li>
                )}
              </For>
            </ul>
          </Loading>
        </Errored>
      </div>
    </Layout>
  );
}
