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

import { Alert } from "#solid-ui/components/ui/alert";
import { Button, buttonVariants } from "#solid-ui/components/ui/button";
import { ButtonGroup } from "#solid-ui/components/ui/button-group";
import { Input } from "#solid-ui/components/ui/input";
import { Separator } from "#solid-ui/components/ui/separator";
import { paths } from "../router";
import {
  affects,
  refresh,
  resolve,
  Errored,
  Loading,
  isPending,
  Show,
  Switch,
  Match,
  For,
  createSignal,
  onSettled,
  createMemo,
} from "solid-js";
import { Layout } from "../layouts/Layout";
import { useNavigate } from "@solidjs/router";
import axios, { AxiosError } from "axios";
import { DeckBriefInfo } from "../components/DeckBriefInfo";
import { RoomDialog } from "../components/RoomDialog";
import { getErrorMessage, roomCodeToId } from "../utils";
import { RoomInfo } from "../components/RoomInfo/index";
import { useDecks } from "./Decks";
import { Login } from "../components/Login";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import { useGuestDecks } from "../guest";

export default function Home() {
  const { t } = useI18n();
  const { status, loading: userLoading, error: userError, logout } = useAuth();
  const navigate = useNavigate();
  const decks = useDecks();
  const [, { limited }] = useGuestDecks();

  const [roomCodeValid, setRoomCodeValid] = createSignal(false);
  const [roomDialogOpen, setRoomDialogOpen] = createSignal(false);
  const [joiningRoomInfo, setJoiningRoomInfo] = createSignal<
    RoomInfo | undefined
  >();

  const currentRoom = createMemo(() =>
    axios
      .get<RoomInfo | null>("rooms/current")
      .then((r) => r.data)
      .catch(() => null),
  );
  const rooms = createMemo(() =>
    axios.get<RoomInfo[]>("rooms").then((r) => r.data),
  );
  const allRooms = createMemo(() =>
    rooms().filter((room) => room.id !== currentRoom()?.id),
  );
  const refreshAllRooms = () => {
    affects(rooms);
    void refresh(rooms);
  };
  const ROOM_REFRESH_INTERVAL_MS = 10000;
  onSettled(() => {
    const interval = window.setInterval(() => {
      if (status().type !== "notLogin") {
        void refresh(rooms);
      }
    }, ROOM_REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  });

  const isLogin = () => {
    const { type } = status();
    return type !== "notLogin";
  };

  const requireDeck = async () => {
    try {
      if ((await resolve(decks)).count) {
        return true;
      }
      alert(t("createDeckFirst"));
      navigate(paths.decks("new"));
    } catch (error) {
      alert(t("deckInfoLoadFailed", { message: getErrorMessage(error) }));
    }
    return false;
  };
  const createRoom = async () => {
    if (await requireDeck()) {
      setJoiningRoomInfo();
      setRoomDialogOpen(true);
    }
  };
  const joinRoomBySubmitCode = async (e: SubmitEvent) => {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    const roomCode = form.get("roomCode") as string;
    if (!(await requireDeck())) {
      return;
    }
    const roomId = roomCodeToId(roomCode);
    try {
      const { data } = await axios.get(`rooms/${roomId}`);
      setJoiningRoomInfo(data);
      setRoomDialogOpen(true);
    } catch (e) {
      if (e instanceof AxiosError) {
        alert(getErrorMessage(e));
      }
      console.error(e);
      setJoiningRoomInfo();
    }
  };
  const joinRoomByInfo = async (roomInfo: RoomInfo) => {
    if (!(await requireDeck())) {
      return;
    }
    setJoiningRoomInfo(roomInfo);
    setRoomDialogOpen(true);
  };

  return (
    <Layout>
      <div class="container mx-auto h-full px-2">
        <Switch>
          <Match when={userLoading()}>
            <div class="text-gray-500">{t("loadingNow")}</div>
          </Match>
          <Match when={userError()}>
            <Alert variant="destructive">
              <p>
                {t("userInfoLoadFailed", {
                  message: getErrorMessage(userError()),
                })}
              </p>
              <p>
                {t("pleaseTry")}{" "}
                <Button variant="destructive" onClick={logout}>
                  {t("logout")}
                </Button>
              </p>
            </Alert>
          </Match>
          <Match when={isLogin()}>
            <div class="flex flex-col h-full min-h-0">
              <div class="flex-shrink-0 mb-8">
                <h2 class="text-3xl font-light">
                  {t("welcomeUser", {
                    guestPrefix:
                      status().type === "guest" ? t("guestPrefix") : " ",
                    name: status().name ?? "",
                  })}
                </h2>
              </div>
              <div class="flex flex-grow flex-col-reverse md:flex-row gap-8 md:gap-0 min-h-0">
                <div class="h-full w-full md:w-128 flex flex-col items-start md:bottom-opacity-gradient">
                  <div class="flex flex-row justify-between mb-4 w-full md:pr-6 items-end">
                    <a href={paths.decks()} class="text-xl font-bold">
                      {t("myDecks")}
                    </a>
                    <div class="flex flex-row gap-2">
                      <Show when={!limited()}>
                        <a
                          href={paths.decks("new")}
                          class={buttonVariants({
                            variant: "success",
                            size: "sm",
                          })}
                        >
                          {t("add")}
                        </a>
                      </Show>
                      <a
                        href={paths.decks()}
                        class={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        {t("manage")}
                      </a>
                    </div>
                  </div>
                  <Errored
                    fallback={(err) => (
                      <Alert variant="destructive">
                        {t("deckInfoLoadFailed", {
                          message: getErrorMessage(err()),
                        })}
                      </Alert>
                    )}
                  >
                    <Loading
                      on={status().type}
                      fallback={
                        <div class="text-gray-500">{t("deckInfoLoading")}</div>
                      }
                    >
                      <div class="grid w-full grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2 md:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] md:gap-3 md:pr-6 md:overflow-y-auto scrollbar-thin-hover">
                        <For
                          each={decks().data}
                          fallback={
                            <div class="text-gray-500">
                              {t("noDecks")}
                              <a
                                href={paths.decks("new")}
                                class={buttonVariants({ variant: "link" })}
                              >
                                {t("goAdd")}
                              </a>
                            </div>
                          }
                        >
                          {(deckData) => <DeckBriefInfo {...deckData} />}
                        </For>
                      </div>
                    </Loading>
                  </Errored>
                </div>
                <Separator
                  orientation="vertical"
                  class="hidden md:block mr-8"
                />
                <div class="flex-grow flex flex-col md:min-w-128">
                  <h4 class="text-xl font-bold mb-5">{t("startGame")}</h4>
                  <Loading
                    fallback={
                      <div class="text-gray-500 mb-8">{t("roomInfoLoading")}</div>
                    }
                  >
                    <Show
                      when={currentRoom()}
                      fallback={
                        <div class="flex flex-col md:flex-row gap-2 md:gap-5 items-center mb-8">
                          <Button
                            class="w-full md:w-auto px-6"
                            variant="success"
                            onClick={createRoom}
                          >
                            {t("createRoom")}
                          </Button>
                          <span class="flex-shrink-0">{t("or")}</span>
                          <form
                            class="min-w-0 grow w-full md:w-auto"
                            onSubmit={joinRoomBySubmitCode}
                          >
                            <ButtonGroup
                              class="w-full"
                              aria-label={t("joinRoomPlain")}
                            >
                              <Input
                                type="text"
                                aria-label={t("enterRoomCode")}
                                name="roomCode"
                                placeholder={t("enterRoomCode")}
                                inputmode="numeric"
                                pattern="\d{4}"
                                onInput={(e) =>
                                  setRoomCodeValid(e.target.checkValidity())
                                }
                                autofocus
                                required
                              />
                              <Button
                                class="px-6"
                                type="submit"
                                disabled={!roomCodeValid()}
                              >
                                {t("joinRoom")}
                              </Button>
                            </ButtonGroup>
                          </form>
                        </div>
                      }
                    >
                      {(room) => (
                        <div class="mb-8 grid gap-3 grid-cols-1 md:grid-cols-[repeat(auto-fill,minmax(360px,1fr))]">
                          <RoomInfo {...room()} />
                        </div>
                      )}
                    </Show>
                  </Loading>
                  <h4 class="text-xl font-bold mb-5 flex flex-row items-center gap-2">
                    {t("currentGames")}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("refreshMatches")}
                      onClick={refreshAllRooms}
                    >
                      <i class="i-mdi-refresh" />
                    </Button>
                  </h4>
                  <ul class="grid scrollbar-thin-hover grid w-full grid-cols-1 gap-2 md:grid-cols-[repeat(auto-fill,minmax(360px,1fr))] md:gap-3 md:overflow-y-auto">
                    <Errored
                      fallback={(error) => (
                        <li>
                          <Alert variant="destructive">
                            {t("roomInfoLoadFailed", {
                              message: getErrorMessage(error()),
                            })}
                          </Alert>
                        </li>
                      )}
                    >
                      <Loading
                        fallback={
                          <li class="text-muted-foreground">
                            {t("roomInfoLoading")}
                          </li>
                        }
                      >
                        <For
                          each={allRooms()}
                          keyed={(room) => room.id}
                          fallback={
                            <li class="text-muted-foreground">
                              {isPending(rooms)
                                // 手动刷新文案（不触发外层 Loading）
                                ? t("roomInfoLoading")
                                : t("noGames")}
                            </li>
                          }
                        >
                          {(roomInfo) => (
                            <li>
                              <RoomInfo
                                {...roomInfo()}
                                onJoin={joinRoomByInfo}
                              />
                            </li>
                          )}
                        </For>
                      </Loading>
                    </Errored>
                  </ul>
                </div>
              </div>
            </div>
          </Match>
          <Match when={true}>
            <div class="w-full flex justify-center">
              <Login />
            </div>
          </Match>
        </Switch>
      </div>
      <RoomDialog
        open={roomDialogOpen()}
        onOpenChange={setRoomDialogOpen}
        joiningRoomInfo={joiningRoomInfo()}
      />
    </Layout>
  );
}
