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

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "#solid-ui/components/ui/avatar";
import { Button } from "#solid-ui/components/ui/button";
import { Checkbox } from "#solid-ui/components/ui/checkbox";
import { paths } from "../router";
import {
  type Component,
  createMemo,
  Errored,
  For,
  Loading,
  Show,
} from "solid-js";
import { DeckInfo } from "../pages/Decks";
import { copyShareCode } from "../utils";
import { useI18n } from "../i18n";
import { dynamic, type JSX, type ComponentProps } from "@solidjs/web";

export interface DeckInfoProps extends DeckInfo {
  editable?: boolean;
  onDelete?: () => void;
  onPin?: () => void;
  onSelect?: () => void;
  selected?: boolean;
}

type DeckImageInnerProps = Pick<
  ComponentProps<"img">,
  "src" | "alt" | "title"
> & {
  class?: string;
};

export function DeckImage(props: {
  id: number;
  icon?: boolean;
  class?: JSX.ClassValue;
  component?: Component<DeckImageInnerProps> | "img";
}) {
  const { assetsManager } = useI18n();
  const name = () => assetsManager().getNameSync(props.id);
  const url = createMemo(() =>
    assetsManager().getImageUrl(props.id, {
      type: props.icon ? "icon" : "unspecified",
      thumbnail: true,
    }),
  );
  const placeholder = () => <span class={props.class} />;
  const Component = dynamic(() => props.component ?? "img");
  return (
    <Errored fallback={placeholder()}>
      <Loading on={props.id} fallback={placeholder()}>
        <Component
          class={props.class}
          src={url()}
          alt={name()}
          title={name()}
        />
      </Loading>
    </Errored>
  );
}

export function CharacterAvatar(props: { id: number; class?: string }) {
  const { assetsManager } = useI18n();
  return (
    <Avatar class={props.class}>
      <DeckImage component={AvatarImage} id={props.id} icon />
      <AvatarFallback>
        {assetsManager().getNameSync(props.id)?.slice(0, 1)}
      </AvatarFallback>
    </Avatar>
  );
}

export function CharacterAvatarPlaceholder(props: { class?: string }) {
  const { t } = useI18n();
  return (
    <span
      role="img"
      aria-label={t("hiddenCharacter")}
      class={["inline-flex shrink-0 rounded-full bg-gray-400", props.class]}
    />
  );
}

export function DeckBriefInfo(props: DeckInfoProps) {
  const { t } = useI18n();
  const deleteDeck = () => {
    if (confirm(t("deleteDeckConfirm", { name: props.name }))) {
      props.onDelete?.();
    }
  };

  return (
    <div
      class="relative w-full deck-info-card flex flex-col p-1 md:p-2 rounded-xl select-none data-[selected]:ring-2 data-[selected]:ring-inset data-[selected]:ring-primary"
      data-selected={props.selected || void 0}
    >
      <div class="px-2 py-1 flex gap-1 justify-between items-center">
        <h5 class="font-bold text-blue-900 truncate">
          <Show when={!props.onSelect} fallback={props.name}>
            <a
              class="after:absolute after:inset-0 after:content-['']"
              href={paths.decks(props.id, { name: props.name })}
            >
              {props.name}
            </a>
          </Show>
        </h5>
        <Show
          when={props.onSelect}
          fallback={
            <div class="relative flex shrink-0">
              <Button
                variant="ghost"
                size="icon-xs"
                title={t("copyShareCode")}
                onClick={() => copyShareCode(props.code, t)}
              >
                <i class="i-mdi-file-export-outline" />
              </Button>
              <Show when={props.editable}>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  title={t("pinDeck")}
                  onClick={() => props.onPin?.()}
                >
                  <i class="i-mdi-sort-descending" />
                </Button>
                <Button
                  variant="destructive"
                  size="icon-xs"
                  title={t("deleteDeck")}
                  onClick={deleteDeck}
                >
                  <i class="i-mdi-delete-outline" />
                </Button>
              </Show>
            </div>
          }
        >
          <Checkbox
            class="static after:absolute after:inset-0 after:content-['']"
            aria-label={props.name}
            checked={props.selected}
            onCheckedChange={() => props.onSelect?.()}
          />
        </Show>
      </div>
      <div class="pointer-events-none p-1 md:p-2 flex flex-row items-center justify-around">
        <For each={props.characters}>
          {(id) => <CharacterAvatar id={id} class="size-10 md:size-14" />}
        </For>
      </div>
    </div>
  );
}
