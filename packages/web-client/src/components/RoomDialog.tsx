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
  createSignal,
  Show,
  Errored,
  Loading,
  For,
  createEffect,
  createMemo,
} from "solid-js";
import type { Deck } from "@gi-tcg/typings";
import { makePersisted } from "@solid-primitives/storage";
import axios, { AxiosError } from "axios";
import { ToggleSwitch } from "./ToggleSwitch";
import { CharacterAvatar } from "./DeckBriefInfo";
import type { DeckInfo } from "../pages/Decks";
import { getErrorMessage, roomIdToCode, type PlayerInfo } from "../utils";
import { useNavigate } from "@solidjs/router";
import { useAuth } from "../auth";
import { useGuestDecks, useGuestInfo } from "../guest";
import type { ProfileList, ProfileSummary } from "../profiles";
import { useI18n } from "../i18n";

import "./RoomDialog.css";

const [lastDecks, setLastDecks] = makePersisted(
  createSignal<Record<string, number>>({}),
  { name: "room-decks", storage: localStorage },
);

function DeckPreview(props: { deck: Deck }) {
  const { t, assetsManager } = useI18n();
  const [expanded, setExpanded] = createSignal(false);
  return (
    <div class="w-full">
      <button
        class="flex items-center justify-center gap-1 w-full rounded-lg hover:bg-slate-100 py-1"
        aria-label={t("actionCards")}
        aria-expanded={expanded() ? "true" : "false"}
        onClick={() => setExpanded(!expanded())}
      >
        <For each={props.deck.characters}>
          {(id) => <CharacterAvatar id={id} class="room-avatar-icon b-1" />}
        </For>
        <i
          class={[
            "i-mdi-chevron-down w-5 h-5 shrink-0",
            { "rotate-180": expanded() },
          ]}
        />
      </button>
      <Show when={expanded()}>
        <div class="room-action-cards">
          <For each={props.deck.cards}>
            {(id) => (
              <img
                src={assetsManager().getImageUrlSync(id, { thumbnail: true })}
                alt={assetsManager().getNameSync(id)}
                title={assetsManager().getNameSync(id)}
              />
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

export interface RoomDialogProps {
  ref: HTMLDialogElement | ((el: HTMLDialogElement) => void);
  joiningRoomInfo?: {
    id: number;
    players: PlayerInfo[];
    config: TimeSettings & {
      profile: ProfileSummary;
      private: boolean;
      watchable: boolean;
    };
  };
}

interface TimeSettings {
  initTotalActionTime: number;
  rerollTime: number;
  roundTotalActionTime: number;
  actionTime: number;
}

interface TimeConfig extends TimeSettings {
  nameKey:
    | "timeConfigMinimal"
    | "timeConfigStandard"
    | "timeConfigDouble"
    | "timeConfigLong"
    | "timeConfigEndless";
  estimationTime: number;
}

const TIME_CONFIGS: TimeConfig[] = [
  {
    nameKey: "timeConfigMinimal",
    estimationTime: 3,
    initTotalActionTime: 20,
    rerollTime: 25,
    roundTotalActionTime: 20,
    actionTime: 25,
  },
  {
    nameKey: "timeConfigStandard",
    estimationTime: 5,
    initTotalActionTime: 45,
    rerollTime: 40,
    roundTotalActionTime: 60,
    actionTime: 25,
  },
  {
    nameKey: "timeConfigDouble",
    estimationTime: 10,
    initTotalActionTime: 20,
    rerollTime: 60,
    roundTotalActionTime: 180,
    actionTime: 45,
  },
  {
    nameKey: "timeConfigLong",
    estimationTime: 20,
    initTotalActionTime: 60,
    rerollTime: 120,
    roundTotalActionTime: 300,
    actionTime: 90,
  },
  {
    nameKey: "timeConfigEndless",
    estimationTime: 60,
    initTotalActionTime: 60,
    rerollTime: 300,
    roundTotalActionTime: 180,
    actionTime: 300,
  },
];

export function RoomDialog(props: RoomDialogProps) {
  const { t } = useI18n();
  const { status } = useAuth();
  const [guestInfo, setGuestInfo] = useGuestInfo();
  const [guestDecks] = useGuestDecks();
  const navigate = useNavigate();
  const editable = () => !props.joiningRoomInfo;
  let dialogEl: HTMLDialogElement;
  const closeDialog = () => {
    dialogEl.close();
  };
  const [savedProfile, setSavedProfile] = makePersisted(
    createSignal<string | null>(null),
    { name: "room-profile" },
  );
  const [selectedProfile, setSelectedProfile] = createSignal<ProfileSummary>();
  const profile = () =>
    props.joiningRoomInfo?.config.profile ?? selectedProfile();
  const [timeConfig, setTimeConfig] = createSignal(TIME_CONFIGS[1]);
  const [isPublic, setIsPublic] = createSignal(true);
  const [watchable, setWatchable] = createSignal(true);
  const [allowGuest, setAllowGuest] = createSignal(true);
  const [availableDecks, setAvailableDecks] = createSignal<DeckInfo[]>([]);
  const [loadingDecks, setLoadingDecks] = createSignal(true);
  const owner = () => {
    const auth = status();
    return auth.type === "user" ? String(auth.id) : "guest";
  };
  const selectedIndex = createMemo(() =>
    availableDecks().findIndex((deck) => deck.id === lastDecks()[owner()]),
  );
  const selectedDeck = () => availableDecks()[selectedIndex()];
  const timing = () => props.joiningRoomInfo?.config ?? timeConfig();
  const [page, setPage] = createSignal<number | null>(null);
  const pageSize = 4;
  const pageCount = () => Math.ceil(availableDecks().length / pageSize);
  const currentPage = () => Math.max(0, Math.min(page() ?? 0, pageCount() - 1));
  const pageStart = () => currentPage() * pageSize;
  const [entering, setEntering] = createSignal(false);

  const updateAvailableDecks = async (
    profileId: string,
    signal?: AbortSignal,
  ) => {
    setLoadingDecks(true);
    const { type } = status();
    try {
      let decks: DeckInfo[] = [];
      if (type === "user") {
        const { data } = await axios.get("decks", {
          params: { profileId },
          signal,
        });
        decks = data.data;
      } else if (type === "guest") {
        const guest = guestDecks();
        const { data } = await axios.post<{ matches: boolean[] }>(
          "decks/filter",
          {
            profileId,
            decks: guest.map(({ characters, cards }) => ({
              characters,
              cards,
            })),
          },
          { signal },
        );
        decks = guest.filter((_, index) => data.matches[index]);
      }
      setAvailableDecks(decks);
    } catch (e) {
      if (signal?.aborted) {
        return;
      }
      setAvailableDecks([]);
      if (e instanceof AxiosError) {
        alert(getErrorMessage(e));
      }
      console.error(e);
    }
    setLoadingDecks(false);
  };

  createEffect(
    () => [profile()?.id, status(), guestDecks().slice()] as const,
    ([profileId]) => {
      if (profileId) {
        const controller = new AbortController();
        void updateAvailableDecks(profileId, controller.signal);
        return () => controller.abort();
      }
    },
  );

  const enterRoom = async () => {
    setEntering(true);
    const { type, name, id } = status();
    try {
      let roomId = props.joiningRoomInfo?.id;
      let playerId = id ?? null;
      let response;
      if (typeof roomId === "undefined") {
        const profileId = profile()!.id;
        setSavedProfile(profileId);
        const payload = {
          profileId,
          ...timeConfig(),
          private: !isPublic(),
          watchable: watchable(),
          allowGuest: allowGuest(),
          ...(type === "guest"
            ? { name, deck: selectedDeck(), avatarUrl: guestInfo()?.avatarUrl }
            : { hostDeckId: selectedDeck()?.id }),
        };
        const { data } = await axios.post("rooms", payload);
        response = data;
        roomId = response.room.id as number;
      } else {
        let payload;
        if (type === "guest") {
          payload = {
            deck: selectedDeck(),
            name,
            avatarUrl: guestInfo()?.avatarUrl,
          };
        } else if (type === "user") {
          payload = {
            deckId: selectedDeck()?.id,
          };
        }
        const { data } = await axios.post(`rooms/${roomId}/players`, payload);
        response = data;
      }
      if (response.accessToken) {
        localStorage.setItem("accessToken", response.accessToken);
      }
      if (response.playerId) {
        playerId = response.playerId;
        setGuestInfo((info) => info && { ...info, id: response.playerId });
      }
      const roomCode = roomIdToCode(roomId);
      navigate(paths.rooms(roomCode, { player: playerId, action: 1 }));
    } catch (e) {
      if (e instanceof Error) {
        alert(getErrorMessage(e));
      }
      console.error(e);
    } finally {
      setEntering(false);
    }
  };

  return (
    <dialog
      ref={(el) => {
        dialogEl = el;
        if (typeof props.ref === "function") {
          props.ref(el);
        }
      }}
      class="room-dialog"
      onClose={() => setPage(null)}
      onCancel={(event) => {
        if (page() !== null) {
          event.preventDefault();
          setPage(null);
        }
      }}
    >
      <div class="room-panel" hidden={page() !== null}>
        <h3 class="font-bold text-lg">{t("roomConfig")}</h3>
        <div class="flex items-center gap-3">
          <h4 class="shrink-0">{t("roomProfile")}</h4>
          <Show
            when={props.joiningRoomInfo?.config.profile}
            fallback={
              <Errored
                fallback={(err) =>
                  t("loadFailed", { message: getErrorMessage(err()) })
                }
              >
                <Loading fallback={t("loading")}>
                  <ProfileSelect
                    savedId={savedProfile()}
                    selected={selectedProfile()}
                    onSelect={setSelectedProfile}
                  />
                </Loading>
              </Errored>
            }
          >
            {(fixed) => (
              <select
                disabled
                class="disabled:pointer-events-none appearance-none"
              >
                <option>{fixed().name}</option>
              </select>
            )}
          </Show>
        </div>
        <div>
          <Show when={editable()}>
            <div class="flex items-center justify-between mb-1">
              <h4>{t("thinkingTime")}</h4>
              <span class="text-xs text-slate-500">
                {t("estimatedEachRound", {
                  minutes: timeConfig().estimationTime,
                })}
              </span>
            </div>
            <div
              class="grid grid-cols-5 border border-slate-300 rounded-lg overflow-hidden mb-1"
              role="group"
              aria-label={t("thinkingTime")}
            >
              <For each={TIME_CONFIGS}>
                {(config) => (
                  <button
                    class="room-time-option"
                    aria-pressed={config === timeConfig() ? "true" : "false"}
                    onClick={() => setTimeConfig(config)}
                  >
                    {t(config.nameKey)}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <div class="grid grid-cols-2 text-xs text-slate-600 gap-x-1">
            <span>
              {t("initTotalActionTime", {
                seconds: timing().initTotalActionTime,
              })}
            </span>
            <span>{t("rerollTime", { seconds: timing().rerollTime })}</span>
            <span>
              {t("roundTotalActionTime", {
                seconds: timing().roundTotalActionTime,
              })}
            </span>
            <span>{t("actionTime", { seconds: timing().actionTime })}</span>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-1">
          <div class="flex gap-2 items-center">
            <h4>{t("publicRoom")}</h4>
            <ToggleSwitch
              checked={
                props.joiningRoomInfo
                  ? !props.joiningRoomInfo.config.private
                  : isPublic()
              }
              onChange={(e) => setIsPublic(e.target.checked)}
              disabled={!editable()}
            />
          </div>
          <div class="flex gap-2 items-center">
            <h4>{t("watchable")}</h4>
            <ToggleSwitch
              checked={props.joiningRoomInfo?.config.watchable ?? watchable()}
              onChange={(e) => setWatchable(e.target.checked)}
              disabled={!editable()}
            />
          </div>
        </div>
        <div class="grid grid-cols-2 b-y b-slate-200">
          <div class="min-w-0 text-center py-2 pr-2">
            <button
              class="text-primary font-bold hover:underline"
              disabled={loadingDecks() || !availableDecks().length}
              onClick={() =>
                setPage(Math.max(0, Math.floor(selectedIndex() / pageSize)))
              }
            >
              {t("changeDeck")}
            </button>
            <Show
              when={!loadingDecks()}
              fallback={<p>{t("loadingEllipsis")}</p>}
            >
              <Show
                when={selectedDeck()}
                keyed
                fallback={
                  <p class="text-sm text-slate-500">
                    {availableDecks().length
                      ? t("selectDeckFirst")
                      : t("noDeckForProfile")}
                  </p>
                }
              >
                {(deck) => (
                  <>
                    <p
                      class="truncate text-sm text-slate-600"
                      title={deck.name}
                    >
                      {deck.name}
                    </p>
                    <DeckPreview deck={deck} />
                  </>
                )}
              </Show>
            </Show>
          </div>
          <div class="min-w-0 text-center py-2 pl-2 b-l b-slate-200">
            <Show
              when={props.joiningRoomInfo?.players[0]}
              keyed
              fallback={
                <div class="flex flex-wrap gap-2 justify-center items-center">
                  <h4>{t("allowGuestJoin")}</h4>
                  <ToggleSwitch
                    checked={allowGuest()}
                    disabled={!!guestInfo()}
                    onChange={(e) => setAllowGuest(e.target.checked)}
                  />
                </div>
              }
            >
              {(player) => (
                <>
                  <h4 class="font-bold">{t("opponentDeck")}</h4>
                  <p class="truncate text-sm text-slate-600">{player.name}</p>
                  <DeckPreview deck={player.deck} />
                </>
              )}
            </Show>
          </div>
        </div>

        <Show when={editable() ? allowGuest() : guestInfo()}>
          <div class="text-xs text-amber-800">
            <p class="leading-tight">
              {t("guestRecordWarning", {
                suggestion:
                  editable() && !guestInfo()
                    ? t("disableGuestJoin")
                    : t("useGithubLogin"),
              })}
            </p>
          </div>
        </Show>

        <div class="flex justify-end gap-3 mt-auto">
          <button class="btn btn-ghost-red" onClick={closeDialog}>
            {t("cancel")}
          </button>
          <button
            class="btn btn-solid-green"
            onClick={enterRoom}
            disabled={
              !selectedDeck() || entering() || loadingDecks() || !profile()
            }
          >
            {!selectedDeck()
              ? t("selectDeckFirst")
              : entering()
                ? t("joiningRoom")
                : editable()
                  ? t("createRoomPlain")
                  : t("joinRoomPlain")}
          </button>
        </div>
      </div>
      <Show when={page() !== null}>
        <div class="room-panel">
          <div class="flex items-center gap-3">
            <button class="btn btn-ghost" onClick={() => setPage(null)}>
              <i class="i-mdi-arrow-left w-5 h-5" />
              {t("back")}
            </button>
            <h3 class="font-bold text-lg">{t("chooseDeck")}</h3>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <For
              each={availableDecks().slice(pageStart(), pageStart() + pageSize)}
              fallback={<p>{t("noDeckForProfile")}</p>}
            >
              {(deck) => (
                <button
                  class={[
                    "deck-info-card min-w-0 rounded-xl p-2",
                    { "ring-2 ring-blue-500": selectedDeck()?.id === deck.id },
                  ]}
                  onClick={() => {
                    setLastDecks((decks) => ({ ...decks, [owner()]: deck.id }));
                    setPage(null);
                  }}
                >
                  <div class="flex justify-center gap-1">
                    <For each={deck.characters}>
                      {(id) => (
                        <CharacterAvatar id={id} class="room-avatar-icon b-1" />
                      )}
                    </For>
                  </div>
                  <div class="truncate">{deck.name}</div>
                </button>
              )}
            </For>
          </div>
          <Show when={pageCount() > 1}>
            <div class="flex items-center justify-center gap-3">
              <button
                class="btn btn-ghost"
                aria-label={t("previousPage")}
                disabled={!currentPage()}
                onClick={() => setPage(currentPage() - 1)}
              >
                <i class="i-mdi-chevron-left w-5 h-5" />
              </button>
              {currentPage() + 1} / {pageCount()}
              <button
                class="btn btn-ghost"
                aria-label={t("nextPage")}
                disabled={currentPage() + 1 >= pageCount()}
                onClick={() => setPage(currentPage() + 1)}
              >
                <i class="i-mdi-chevron-right w-5 h-5" />
              </button>
            </div>
          </Show>
        </div>
      </Show>
      <button
        autofocus
        class="absolute right-3 top-3 h-5 w-5"
        aria-label={t("cancel")}
        onClick={closeDialog}
      >
        <i class="inline-block h-full w-full i-mdi-window-close" />
      </button>
    </dialog>
  );
}

function ProfileSelect(props: {
  savedId: string | null;
  selected?: ProfileSummary;
  onSelect: (profile: ProfileSummary) => void;
}) {
  const list = createMemo(() =>
    axios.get<ProfileList>("profiles").then(({ data }) => data),
  );
  createEffect(
    () => {
      const { profiles, defaultProfileId } = list();
      return (
        profiles.find((p) => p.id === props.savedId) ??
        profiles.find((p) => p.id === defaultProfileId)
      );
    },
    (profile) => {
      if (profile) {
        props.onSelect(profile);
      }
    },
  );
  return (
    <select
      class="appearance-none"
      value={props.selected?.id}
      onChange={(e) => {
        const selected = list().profiles[e.currentTarget.selectedIndex];
        if (selected) {
          props.onSelect(selected);
        }
      }}
    >
      <For each={list().profiles}>
        {(p) => <option value={p.id}>{p.name}</option>}
      </For>
    </select>
  );
}
