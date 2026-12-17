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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import { createEffect, createMemo, createSignal, For } from "solid-js";
import { PoolCard } from "./Card";
import type { AllCardsProps } from "./AllCards";
import {
  ELEMENT_TAG_IMG_NAME_MAP,
  NATION_TAG_IMG_NAME_MAP,
  WEAPON_TAG_IMG_NAME_MAP,
} from "./TagIcon";
import { FilterBar } from "./FilterBar";
import type { DeckDataCharacterInfo } from "@gi-tcg/assets-manager";
import { useDeckBuilderContext } from "./DeckBuilder";
import { removeCharacter } from "./deck";

export function AllCharacterCards(props: AllCardsProps) {
  const { t } = useDeckBuilderContext();
  const [elementTag, setElementTag] = createSignal<string | null>(null);
  const [weaponTag, setWeaponTag] = createSignal<string | null>(null);
  // 还是做成单选吧
  const [nationTag, setNationTag] = createSignal<string | null>(null);
  const shown = (ch: DeckDataCharacterInfo) => {
    const element = elementTag();
    const weapon = weaponTag();
    const nation = nationTag();
    const tags: string[] = [];
    if (element) {
      tags.push(element);
    }
    if (weapon) {
      tags.push(weapon);
    }
    if (nation) {
      tags.push(nation);
    }
    return (
      ch.version <= props.version && tags.every((t) => ch.tags.includes(t))
    );
  };

  const toggleElementTag = (tag: string | null) => {
    if (elementTag() === tag) {
      setElementTag(null);
    } else {
      setElementTag(tag);
    }
  };
  const toggleWeaponTag = (tag: string | null) => {
    if (weaponTag() === tag) {
      setWeaponTag(null);
    } else {
      setWeaponTag(tag);
    }
  };
  const toggleNationTag = (tag: string | null) => {
    if (nationTag() === tag) {
      setNationTag(null);
    } else {
      setNationTag(tag);
    }
  };

  const selected = (id: number) => {
    return props.deck.characters.includes(id);
  };
  const emptySlot = () =>
    ([...props.deck.characters] as (number | undefined)[]).indexOf(void 0);
  const fullCharacters = createMemo(() => {
    return [...props.deck.characters].filter(Boolean).length === 3;
  });

  const toggleCharacter = (id: number) => {
    const characters = props.deck.characters.map((id) => id);
    const index = characters.indexOf(id);
    if (index !== -1) {
      removeCharacter(props, index);
      return;
    }
    const slot = emptySlot();
    if (slot === -1) {
      return;
    }
    characters[slot] = id;
    props.onChangeDeck?.({ ...props.deck, characters });
  };

  // Automatically switch to action card tab
  createEffect(
    fullCharacters,
    (isFull) => {
      let timeout: number | undefined;
      if (isFull) {
        timeout = setTimeout(() => props.onSwitchTab?.(1), 100);
      }
      return () => clearTimeout(timeout);
    },
    {
      defer: true,
    },
  );
  return (
    <div class="h-full flex flex-col">
      <FilterBar
        filterSelections={[
          {
            name: t("elementType"),
            selected: elementTag,
            onSelect: (value) => toggleElementTag(value),
            option: Object.keys(ELEMENT_TAG_IMG_NAME_MAP),
          },
          {
            name: t("weaponType"),
            selected: weaponTag,
            onSelect: (value) => toggleWeaponTag(value),
            option: Object.keys(WEAPON_TAG_IMG_NAME_MAP),
          },
          {
            name: t("faction"),
            selected: nationTag,
            onSelect: (value) => toggleNationTag(value),
            option: Object.keys(NATION_TAG_IMG_NAME_MAP),
          },
        ]}
      />
      <ul class="flex-grow overflow-auto grid grid-cols-[repeat(auto-fill,minmax(60px,1fr))] gap-2 pb-2 @3xl:pb-0 [scrollbar-width:thin]">
        <For
          each={props.characters.values().toArray()}
          keyed={(item) => item.id}
        >
          {(ch) => (
            <li
              class="hidden data-[shown]-block relative cursor-pointer data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60 data-[disabled]:filter-none hover:brightness-110 transition-all"
              data-shown={shown(ch())}
              data-disabled={emptySlot() === -1 && !selected(ch().id)}
              onClick={() => toggleCharacter(ch().id)}
            >
              <PoolCard
                id={ch().id}
                type="character"
                selected={selected(ch().id)}
              />
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
