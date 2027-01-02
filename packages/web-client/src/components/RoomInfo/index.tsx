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

import { Avatar, AvatarImage } from "#solid-ui/components/ui/avatar";
import { Button } from "#solid-ui/components/ui/button";
import { createMemo, For, Show } from "solid-js";
import { useAuth } from "../../auth";
import { useI18n } from "../../i18n";
import { paths } from "../../router";
import { getPlayerAvatarUrl, roomIdToCode, type PlayerInfo } from "../../utils";
import type { RoomDialogProps } from "../RoomDialog";
import Versus from "./Versus.svg";
import "./style.css";
import { CharacterAvatar, CharacterAvatarPlaceholder } from "../DeckBriefInfo";

export interface RoomInfo extends NonNullable<
  RoomDialogProps["joiningRoomInfo"]
> {
  watchable: boolean;
  players: PlayerInfo[];
}

export interface RoomInfoProps extends RoomInfo {
  onJoin?: (roomInfo: RoomInfo) => void;
}

export function RoomInfo(props: RoomInfoProps) {
  const { t } = useI18n();
  const { status } = useAuth();
  const insideRoom = () => props.players.some((p) => p.id === status().id);
  const disabled = createMemo(() => !insideRoom() && !props.watchable);
  const code = () => roomIdToCode(props.id);
  const characterClass = "h-12 w-12 mr--1 last:mr-0 room-character";
  const url = (player: PlayerInfo) => {
    if (insideRoom()) {
      return paths.rooms(code(), { player: status().id, action: 1 });
    }
    if (props.watchable) {
      return paths.rooms(code(), { player: player.id });
    }
  };

  return (
    <div class="room-info relative w-full h-32 overflow-hidden rounded-xl">
      <Show when={props.players.length === 1}>
        <Show
          when={!insideRoom() && props.status === "waiting" && props.onJoin}
          fallback={
            <div class="room-side room-left" aria-disabled="true">
              <span class="room-team italic">{t("waitingForOpponent")}</span>
            </div>
          }
        >
          <Button
            type="button"
            variant="ghost"
            class="room-side room-left h-full justify-start p-0"
            aria-label={t("joinRoomPlain")}
            onClick={() => props.onJoin?.(props)}
          >
            <i class="ml-15% room-join-icon i-mdi-plus block h-16 w-16 text-gray-500" />
          </Button>
        </Show>
      </Show>
      <For each={props.players}>
        {(player, index) => (
          <a
            class={[
              "room-side",
              props.players.length === 1 || index() === 1
                ? "room-right"
                : "room-left",
            ]}
            href={url(player)}
            aria-disabled={disabled() ? "true" : undefined}
            title={disabled() ? t("spectateUnavailable") : player.name}
          >
            <div class="room-player absolute flex items-center gap-2 font-semibold">
              <Avatar class="room-avatar bg-background">
                <AvatarImage src={getPlayerAvatarUrl(player)} alt="" />
              </Avatar>
              <span class="truncate">{player.name}</span>
            </div>
            <div class="room-team">
              <For
                each={
                  (props.status === "waiting" ||
                    props.status === "waitingForBot") &&
                  props.config.hostDeckVisibility === "hideAll"
                    ? [null, null, null]
                    : player.deck.characters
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
            </div>
          </a>
        )}
      </For>
      <img
        class="pointer-events-none absolute inset-0 m-auto w-16"
        src={Versus}
        alt="VS"
      />
      <div class="pointer-events-none absolute top-2 right-2 max-w-43% rounded-full bg-white/85 px-3 py-1 text-center text-slate-800">
        <div class="truncate text-sm leading-4 font-bold">
          {props.config.profile.name}
        </div>
      </div>
      <div class="pointer-events-none absolute bottom-2 left-2 max-w-43% rounded-full bg-white/85 px-3 py-1 text-center text-slate-800">
        <div class="text-xs leading-3.5 tabular-nums">
          {t("room", { code: code() })}
        </div>
      </div>
    </div>
  );
}
