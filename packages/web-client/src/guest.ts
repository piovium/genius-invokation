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

import { Accessor, createMemo, createSignal, createStore } from "solid-js";
import { makePersisted } from "@solid-primitives/storage";
import type { DeckInfo } from "./pages/Decks";
import type { Deck } from "@gi-tcg/typings";
import axios from "axios";
import pLimit from "p-limit";
import { useI18n } from "./i18n";

export interface GuestInfo {
  type: "guest";
  name: string;
  id: string | null;
  chessboardColor: string | null;
  avatarUrl: string | null;
}

export interface DeckWithName extends Deck {
  name: string;
}

export type GuestDeck = readonly [
  Accessor<DeckInfo[]>,
  {
    addGuestDeck: (deck: DeckWithName) => Promise<DeckInfo>;
    updateGuestDeck: (
      id: number,
      deck: Partial<DeckWithName>,
    ) => Promise<DeckInfo>;
    removeGuestDecks: (ids: ReadonlySet<number>) => Promise<void>;
    pinGuestDeck: (id: number) => Promise<void>;
  },
];

const [guestInfo, setGuestInfo] = makePersisted(
  createSignal<GuestInfo | null>(null),
  { storage: localStorage },
);

export const useGuestInfo = () => [guestInfo, setGuestInfo] as const;

const [guestDeck, setGuestDeck] = makePersisted(createStore<DeckInfo[]>([]), {
  storage: localStorage,
});

export function useGuestDeckLimit() {
  const { t } = useI18n();
  const limit = 100;
  return () =>
    guestInfo() && guestDeck.length >= limit
      ? t("guestDeckLimit", { limit })
      : null;
}

type VersionResponse = Omit<DeckInfo, "id">;

export const useGuestDecks = (): GuestDeck => {
  const limitMessage = useGuestDeckLimit();
  const addGuestDeck = async (deck: DeckWithName) => {
    const message = limitMessage();
    if (message) {
      throw new Error(message);
    }
    const id = Date.now();
    const { data } = await axios.post<VersionResponse>("decks/version", deck);
    const deckInfo: DeckInfo = { ...data, id };
    setGuestDeck((decks) => [...decks, deckInfo]);
    return deckInfo;
  };

  const updateGuestDeck = async (
    id: number,
    newDeck: Partial<DeckWithName>,
  ) => {
    const index = guestDeck.findIndex((deck) => deck.id === id);
    if (index === -1) {
      throw new Error("Deck not found");
    }
    const oldDeck = guestDeck[index];
    const { data } = await axios.post<VersionResponse>("decks/version", {
      ...oldDeck,
      ...newDeck,
    });
    const result: DeckInfo = { ...data, id };
    setGuestDeck((decks) => {
      decks.splice(index, 1);
      decks.push(result);
    });
    return result;
  };

  const removeGuestDecks = (ids: ReadonlySet<number>) => {
    setGuestDeck((decks) => decks.filter((deck) => !ids.has(deck.id)));
  };

  const limit = pLimit(1);
  const decks = createMemo(() => guestDeck.toReversed());

  return [
    decks,
    {
      addGuestDeck: (deck) => limit(addGuestDeck, deck),
      updateGuestDeck: (id, newDeck) => limit(updateGuestDeck, id, newDeck),
      removeGuestDecks: (ids) => limit(removeGuestDecks, ids),
      pinGuestDeck: async (id) => {
        await limit(updateGuestDeck, id, {});
      },
    },
  ];
};
