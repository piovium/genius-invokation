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
import { RoomInfo } from "../components/RoomInfo";
import { useDecks } from "./Decks";
import { Login } from "../components/Login";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import { Portal } from "@solidjs/web";

export default function Home() {
  const { t } = useI18n();
  const { status, loading: userLoading, error: userError, logout } = useAuth();
  const navigate = useNavigate();
  const decks = useDecks();

  const [roomCodeValid, setRoomCodeValid] = createSignal(false);
  let createRoomDialogEl!: HTMLDialogElement;
  let joinRoomDialogEl!: HTMLDialogElement;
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
    const refreshRooms = () => {
      if (
        status().type !== "notLogin" &&
        document.visibilityState === "visible"
      ) {
        affects(rooms);
        void refresh(rooms);
      }
    };
    const interval = window.setInterval(refreshRooms, ROOM_REFRESH_INTERVAL_MS);
    const onVisibilityChange = () => {
      if (
        status().type !== "notLogin" &&
        document.visibilityState === "visible"
      ) {
        affects(currentRoom);
        void refresh(currentRoom);
        affects(rooms);
        void refresh(rooms);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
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
      createRoomDialogEl.showModal();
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
      joinRoomDialogEl.showModal();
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
    joinRoomDialogEl.showModal();
  };

  return (
    <Layout>
      <div class="container mx-auto h-full px-2">
        <Switch>
          <Match when={userLoading()}>
            <div class="text-gray-500">{t("loadingNow")}</div>
          </Match>
          <Match when={userError()}>
            <div class="text-red-500">
              <p>
                {t("userInfoLoadFailed", {
                  message: getErrorMessage(userError()),
                })}
              </p>
              <p>
                {t("pleaseTry")}{" "}
                <button class="btn btn-outline-red" onClick={logout}>
                  {t("logout")}
                </button>
              </p>
            </div>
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
                      <a
                        href={paths.decks("new")}
                        class="btn btn-outline-green h-6 py-0"
                      >
                        {t("add")}
                      </a>
                      <a
                        href={paths.decks()}
                        class="btn btn-outline-blue h-6 py-0"
                      >
                        {t("manage")}
                      </a>
                    </div>
                  </div>
                  <Errored
                    fallback={(err) => (
                      <div class="text-gray-500">
                        {t("deckInfoLoadFailed", {
                          message: getErrorMessage(err()),
                        })}
                      </div>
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
                                class="text-blue-500"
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
                <div class="b-r-gray-200 b-1 hidden md:block mr-8" />
                <div class="flex-grow flex flex-col md:min-w-128">
                  <h4 class="text-xl font-bold mb-5">{t("startGame")}</h4>
                  <Loading
                    fallback={
                      <div class="text-gray-500">{t("roomInfoLoading")}</div>
                    }
                  >
                    <Show
                      when={currentRoom()}
                      fallback={
                        <div class="flex flex-col md:flex-row gap-2 md:gap-5 items-center mb-8">
                          <button
                            class="flex-shrink-0 w-full md:w-35 btn btn-solid-green h-2.3rem"
                            onClick={createRoom}
                          >
                            {t("createRoom")}
                          </button>
                          <span class="flex-shrink-0">{t("or")}</span>
                          <form
                            class="flex-grow flex flex-row w-full md:w-unset"
                            onSubmit={joinRoomBySubmitCode}
                          >
                            <input
                              type="text"
                              class="input input-solid rounded-r-0 b-r-0 flex-grow md:flex-grow-0 text-1rem line-height-none h-9 text-4"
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
                            <button
                              type="submit"
                              class="flex-shrink-0 btn btn-solid rounded-l-0 h-9 text-4"
                              disabled={!roomCodeValid()}
                            >
                              {t("joinRoom")}
                            </button>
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
                    <button
                      class="btn btn-ghost-primary p-1"
                      onClick={refreshAllRooms}
                    >
                      <i class="i-mdi-refresh" />
                    </button>
                  </h4>
                  <ul class="grid scrollbar-thin-hover grid w-full grid-cols-1 gap-2 md:grid-cols-[repeat(auto-fill,minmax(360px,1fr))] md:gap-3 md:overflow-y-auto">
                    <Errored
                      fallback={(error) => (
                        <div class="text-red-500">
                          {t("roomInfoLoadFailed", {
                            message: getErrorMessage(error()),
                          })}
                        </div>
                      )}
                    >
                      <Loading
                        fallback={
                          <div class="text-gray-500">
                            {t("roomInfoLoading")}
                          </div>
                        }
                      >
                        <For
                          each={allRooms()}
                          fallback={
                            <div class="text-gray-500">
                              {isPending(rooms)
                                ? t("roomInfoLoading")
                                : t("noGames")}
                            </div>
                          }
                        >
                          {(roomInfo) => (
                            <li>
                              <RoomInfo {...roomInfo} onJoin={joinRoomByInfo} />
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
      <Portal>
        <RoomDialog ref={createRoomDialogEl!} />
        <RoomDialog
          ref={joinRoomDialogEl!}
          joiningRoomInfo={joiningRoomInfo()}
        />
      </Portal>
    </Layout>
  );
}
