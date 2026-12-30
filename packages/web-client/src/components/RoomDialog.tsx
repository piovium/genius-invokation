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
  onSettled,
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

interface DeckPreviewProps {
  deck: Deck;
  name?: string;
}

function DeckPreview(props: DeckPreviewProps) {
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
  const selectedDeck = createMemo(() => {
    const id = lastDecks()[owner()];
    return availableDecks().find((deck) => deck.id === id);
  });
  const timing = () => props.joiningRoomInfo?.config ?? timeConfig();
  const [choosingDeck, setChoosingDeck] = createSignal(false);
  const [entering, setEntering] = createSignal(false);

  const updateAvailableDecks = async (
    profileId: string,
    { type }: ReturnType<typeof status>,
    guest: DeckInfo[],
    signal?: AbortSignal,
  ) => {
    setLoadingDecks(true);
    try {
      let decks: DeckInfo[] = [];
      if (type === "user") {
        const { data } = await axios.get("decks", {
          params: { profileId },
          signal,
        });
        decks = data.data;
      } else if (type === "guest") {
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
    ([profileId, auth, guest]) => {
      if (profileId) {
        const controller = new AbortController();
        void updateAvailableDecks(profileId, auth, guest, controller.signal);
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
    >
      <div class="room-panel group" data-editable={editable()}>
        <h3 class="font-bold text-lg">{t("roomConfig")}</h3>
        <div class="grid grid-cols-[max-content_minmax(0,1fr)] items-center justify-items-start gap-x-4 gap-y-3">
          <h4>{t("roomProfile")}</h4>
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
          <h4 class="self-start group-data-[editable]:self-center">{t("thinkingTime")}</h4>
          <Show when={editable()}>
            <div
              class="btn-group flex flex-wrap"
              role="group"
              aria-label={t("thinkingTime")}
            >
              <For each={TIME_CONFIGS}>
                {(config) => (
                  <button
                    class="btn btn-outline data-[active]:btn-solid px-2 md:px-3 lt-md:text-xs"
                    data-active={config === timeConfig()}
                    onClick={() => setTimeConfig(config)}
                  >
                    {t(config.nameKey)}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <div class="col-start-2 flex flex-col text-xs text-slate-600">
            <Show when={editable() && timeConfig().estimationTime} keyed>
              {(minutes) => (
                <span class="font-bold">
                  {t("estimatedEachRound", { minutes })}
                </span>
              )}
            </Show>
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
          <h4>{t("watchable")}</h4>
          <ToggleSwitch
            checked={props.joiningRoomInfo?.config.watchable ?? watchable()}
            onChange={(e) => setWatchable(e.target.checked)}
            disabled={!editable()}
          />
        </div>
        <div class="grid sm:grid-cols-2 sm:flex-grow b-t b-slate-200">
          <div class="min-w-0 min-h-0 py-2 pr-2 flex flex-col bg-gradient-linear shape-[45deg] from-[#f8fafc] to-white">
            <div class="flex justify-between items-center mb-2">
              <h4>我的出战牌组</h4>
              <button
                class="btn btn-solid-primary text-sm h-8"
                disabled={loadingDecks() || !availableDecks().length}
                aria-haspopup="dialog"
                onClick={() => setChoosingDeck(true)}
              >
                修改...
              </button>
            </div>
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
          <div class="min-w-0 py-2 lt-sm:b-t sm:b-l sm:pl-2  b-slate-200">
            <h4>对手配置</h4>
            <Show
              when={props.joiningRoomInfo?.players[0]}
              keyed
              fallback={
                <div class="mb-3 flex flex-row gap-2 items-center">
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
            <Show when={editable() ? allowGuest() : guestInfo()}>
              <div class="mb-3 alert alert-border-warning">
                <p class="alert-description break-all">
                  {t("guestRecordWarning", {
                    suggestion:
                      editable() && !guestInfo()
                        ? t("disableGuestJoin")
                        : t("useGithubLogin"),
                  })}
                </p>
              </div>
            </Show>
          </div>
        </div>

        <div class="flex justify-end gap-3 mt-auto sticky bottom-0 bg-white md:static">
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
      <Show when={choosingDeck()}>
        <DeckDialog
          decks={availableDecks()}
          selected={selectedDeck()}
          onSelect={(deck) =>
            setLastDecks((decks) => ({ ...decks, [owner()]: deck.id }))
          }
          onClose={() => setChoosingDeck(false)}
        />
      </Show>
      <button
        autofocus
        class="hidden md:block absolute right-3 top-3 h-5 w-5"
        aria-label={t("cancel")}
        onClick={closeDialog}
      >
        <i class="inline-block h-full w-full i-mdi-window-close" />
      </button>
    </dialog>
  );
}

function DeckDialog(props: {
  decks: DeckInfo[];
  selected?: DeckInfo;
  onSelect: (deck: DeckInfo) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  let dialogEl!: HTMLDialogElement;
  onSettled(() => {
    dialogEl.showModal();
  });

  return (
    <dialog
      ref={dialogEl}
      class="room-dialog md:w-[min(36rem,95dvw)]"
      aria-label={t("chooseDeck")}
      onClose={() => props.onClose()}
    >
      <div class="room-panel md:max-h-80dvh">
        <div class="flex items-center justify-between">
          <h3 class="font-bold text-lg">{t("chooseDeck")}</h3>
          <button
            class="h-5 w-5"
            aria-label={t("cancel")}
            onClick={() => dialogEl.close()}
          >
            <i class="inline-block h-full w-full i-mdi-window-close" />
          </button>
        </div>
        <div class="grid grid-cols-2 gap-2 overflow-y-auto overscroll-contain scrollbar-thin-hover p-1">
          <For each={props.decks} fallback={<p>{t("noDeckForProfile")}</p>}>
            {(deck) => (
              <button
                class="deck-info-card min-w-0 rounded-xl p-2 aria-pressed:ring-2 aria-pressed:ring-blue-500"
                aria-pressed={props.selected === deck ? "true" : "false"}
                autofocus={props.selected === deck}
                onClick={() => {
                  props.onSelect(deck);
                  dialogEl.close();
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
      </div>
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
      class="w-48 max-w-full input input-outline"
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
