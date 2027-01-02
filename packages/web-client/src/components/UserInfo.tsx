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
import { Button, buttonVariants } from "#solid-ui/components/ui/button";
import { Dialog, DialogTrigger } from "#solid-ui/components/ui/dialog";
import { Separator } from "#solid-ui/components/ui/separator";
import { paths } from "../router";
import { createMemo, Loading, Errored, For, Show } from "solid-js";
import axios from "axios";
import { BotManager } from "./BotManager";
import { GameInfo, type GameInfoProps } from "./GameInfo";
import { ChessboardColor } from "./ChessboardColor";
import { useI18n } from "../i18n";
import { AvatarSelector } from "./AvatarSelector";
import { useAuth } from "../auth";
import { TextFieldEdit } from "./TextFieldEdit";
import { getErrorMessage } from "../utils";

export interface UserInfoProps {
  type: "user" | "guest";
  idText: string;
  name: string;
  avatarUrl?: string;
  editable?: boolean;
}

export function UserInfo(props: UserInfoProps) {
  const { t } = useI18n();
  const games = createMemo(() =>
    axios
      .get<{ data: { game: GameInfoProps }[] }>("games/mine")
      .then((res) => res.data),
  );

  const { updateInfo } = useAuth();

  const saveName = async (newName: string) => {
    if (newName.trim()) {
      try {
        await updateInfo({ name: newName });
        return true;
      } catch (err) {
        console.error(err);
      }
    }
    return false;
  };

  const setAvatarUrl = async (newUrl: string) => {
    await updateInfo({ avatarUrl: newUrl });
  };

  return (
    <div class="flex flex-col md:flex-row container gap-4 px-2 h-full md:overflow-y-auto">
      <div class="flex flex-col w-full md:w-45 justify-start items-center">
        <div class="relative">
          <Avatar class="size-36">
            <AvatarImage src={props.avatarUrl} alt={props.name} />
          </Avatar>
          <Show
            when={props.editable && props.type === "guest" && props.avatarUrl}
          >
            {(avatarUrl) => (
              <Dialog>
                <DialogTrigger
                  aria-label={t("selectAvatar")}
                  render={(part) => (
                    <Button
                      {...part}
                      variant="outline"
                      size="icon"
                      class="absolute bottom-0 right-0 rounded-full"
                    />
                  )}
                >
                  <i class="i-mdi-camera" />
                </DialogTrigger>
                <AvatarSelector value={avatarUrl()} onChange={setAvatarUrl} />
              </Dialog>
            )}
          </Show>
        </div>
      </div>
      <div class="min-w-0 flex-grow flex flex-col items-start">
        <h2 class="text-2xl font-bold">{t("profile")}</h2>
        <div class="flex items-end gap-2 mb-5">
          <span class="text-gray-400 text-sm font-300">{props.idText}</span>
        </div>
        <dl class="flex max-w-full gap-4 items-center">
          <dt class="font-bold text-nowrap">{t("nickname")}</dt>
          <dd class="flex min-w-0 items-center">
            <TextFieldEdit
              disable={!props.editable}
              value={props.name || ""}
              label={t("nickname")}
              placeholder={t("guestNamePlaceholder")}
              onSave={saveName}
            />
          </dd>
        </dl>
        <Show when={props.editable}>
          <Separator class="my-4" />
          <dl class="flex max-w-full gap-4 items-center">
            <dt class="font-bold text-nowrap">{t("chessboardColor")}</dt>
            <dd>
              <ChessboardColor />
            </dd>
          </dl>
          <Separator class="my-4" />
          <Show when={props.type === "user"}>
            <BotManager />
            <Separator class="my-4" />
          </Show>
          <dl class="flex flex-col gap-4">
            <dt class="font-bold">{t("gameRecords")}</dt>
            <dd class="flex flex-col gap-1">
              <Show
                when={props.type !== "guest"}
                fallback={t("guestNoGameRecords")}
              >
                <Errored
                  fallback={(error) =>
                    t("loadFailed", { message: getErrorMessage(error()) })
                  }
                >
                  <Loading fallback={t("loading")}>
                    <For each={games().data} fallback={t("noGameRecords")}>
                      {(data) => <GameInfo {...data.game} />}
                    </For>
                  </Loading>
                </Errored>
              </Show>
            </dd>
          </dl>
          <Separator class="my-4" />
          <div class="flex items-center gap-3">
            <a
              class={buttonVariants({ variant: "outline" })}
              href={paths.decks()}
            >
              {t("myDecksMore")}
            </a>
          </div>
        </Show>
      </div>
    </div>
  );
}
