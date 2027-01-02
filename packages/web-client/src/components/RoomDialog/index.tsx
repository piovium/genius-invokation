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

import { BotDialog, type BotSelection } from "./BotDialog";
import { Button } from "#solid-ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#solid-ui/components/ui/dialog";
import { Label } from "#solid-ui/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "#solid-ui/components/ui/native-select";
import { Spinner } from "#solid-ui/components/ui/spinner";
import { Switch } from "#solid-ui/components/ui/switch";
import { makePersisted } from "@solid-primitives/storage";
import { useNavigate } from "@solidjs/router";
import axios, { AxiosError } from "axios";
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  Loading,
  Show,
} from "solid-js";
import { useAuth } from "../../auth";
import { useGuestDecks, useGuestInfo } from "../../guest";
import { useI18n } from "../../i18n";
import type { DeckInfo } from "../../pages/Decks";
import type { ProfileSummary } from "../../profiles";
import { paths } from "../../router";
import {
  getErrorMessage,
  roomIdToCode,
  type HostDeckVisibility,
  type PlayerInfo,
} from "../../utils";
import { DeckDialog } from "./DeckDialog";
import { DeckPreview } from "./DeckPreview";
import { DeckVisibilitySelect } from "./DeckVisibilitySelect";
import { OpponentSelect, type OpponentType } from "./OpponentSelect";
import { ProfileSelect } from "./ProfileSelect";
import { RoomSettingHint } from "./RoomSettingHint";
import { ThinkingTimeSelect } from "./ThinkingTimeSelect";
import { Turnstile, type TurnstileVerification } from "./Turnstile";
import { TIME_CONFIGS, TIME_FIELDS, type TimeSettings } from "./timeConfig";

import "./style.css";

const [lastProfile, setLastProfile] = makePersisted(
  createSignal<string | null>(null),
  { name: "room-profile" },
);

const [lastDecks, setLastDecks] = makePersisted(
  createSignal<Record<string, number>>({}),
  { name: "room-decks", storage: localStorage },
);

export interface RoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  joiningRoomInfo?: {
    id: number;
    status: "waiting" | "waitingForBot" | "playing" | "finished";
    players: PlayerInfo[];
    config: TimeSettings & {
      profile: ProfileSummary;
      private: boolean;
      watchable: boolean;
      hostDeckVisibility: HostDeckVisibility;
      allowGuest: boolean;
    };
  };
}

export function RoomDialog(props: RoomDialogProps) {
  const { t } = useI18n();
  const { status } = useAuth();
  const [guestInfo, setGuestInfo] = useGuestInfo();
  const [guestDecks] = useGuestDecks();
  const navigate = useNavigate();
  const editable = () => !props.joiningRoomInfo;
  const [selectedProfile, setSelectedProfile] = createSignal<ProfileSummary>();
  const profileId = createMemo(
    () => props.joiningRoomInfo?.config.profile.id ?? selectedProfile()?.id,
  );
  const [timeConfig, setTimeConfig] = createSignal(TIME_CONFIGS[1]);
  const [isPublic, setIsPublic] = createSignal(true);
  const [watchable, setWatchable] = createSignal(true);
  const [hostDeckVisibility, setHostDeckVisibility] =
    createSignal<HostDeckVisibility>("hideCards");
  const [opponent, setOpponent] = createSignal<OpponentType>("everyone");
  const [bot, setBot] = createSignal<BotSelection>();
  const botNotReady = () => editable() && opponent() === "bot" && !bot();
  const [availableDecks, setAvailableDecks] = createSignal<DeckInfo[]>([]);
  const [loadingDecks, setLoadingDecks] = createSignal(true);
  const owner = () => {
    const auth = status();
    return auth.type === "user" ? String(auth.id) : "guest";
  };
  const myName = createMemo(() => {
    const auth = status();
    return auth.name;
  });
  const selectedDeck = createMemo(() => {
    const id = lastDecks()[owner()];
    return availableDecks().find((deck) => deck.id === id);
  });
  const [entering, setEntering] = createSignal(false);
  const [verification, setVerification] = createSignal<TurnstileVerification>();
  const requiresVerification = () => status().type === "guest";
  const pendingVerification = () => requiresVerification() && !verification();

  const updateAvailableDecks = async (
    profileId: string,
    { type }: ReturnType<typeof status>,
    guest: DeckInfo[],
    signal: AbortSignal,
  ) => {
    setLoadingDecks(true);
    try {
      let decks: DeckInfo[] = [];
      if (type === "user") {
        // TODO paging
        const { data } = await axios.get("decks", {
          params: { profileId, take: 100 },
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
      if (signal.aborted) {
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
    () => [props.open && profileId(), status(), guestDecks()] as const,
    ([profileId, auth, guest]) => {
      if (profileId) {
        const controller = new AbortController();
        void updateAvailableDecks(profileId, auth, guest, controller.signal);
        return () => controller.abort();
      }
    },
  );

  const enterRoom = async (settings: FormData) => {
    if (pendingVerification()) {
      return;
    }
    setEntering(true);
    const { type, name, id } = status();
    const guestPayload = {
      name,
      deck: selectedDeck(),
      avatarUrl: guestInfo()?.avatarUrl,
      turnstileToken: verification()?.token,
    };
    try {
      let roomId = props.joiningRoomInfo?.id;
      let playerId = id ?? null;
      let response;
      if (typeof roomId === "undefined") {
        setLastProfile(profileId()!);
        const payload = {
          profileId: profileId(),
          ...Object.fromEntries(
            TIME_FIELDS.map((field) => [
              field,
              Number(settings.get(field) ?? timeConfig()[field]),
            ]),
          ),
          private: !isPublic(),
          watchable: watchable(),
          hostDeckVisibility: hostDeckVisibility(),
          allowGuest: opponent() !== "usersOnly",
          requestBot: opponent() === "bot" ? bot()?.requestBot : void 0,
          ...(type === "guest"
            ? guestPayload
            : { hostDeckId: selectedDeck()?.id }),
        };
        const { data } = await axios.post("rooms", payload);
        response = data;
        roomId = response.room.id as number;
      } else {
        const payload =
          type === "guest" ? guestPayload : { deckId: selectedDeck()?.id };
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
      if (type === "guest") {
        verification()?.reset();
      }
      if (e instanceof Error) {
        alert(getErrorMessage(e));
      }
      console.error(e);
    } finally {
      setEntering(false);
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        closeLabel={t("close")}
        initialFocus="content"
        class="room-dialog block max-w-none sm:max-w-none md:w-[40rem] p-0 overflow-hidden"
      >
        <div class="room-panel md:h-[min(41rem,calc(100dvh-2rem))]">
          <DialogHeader>
            <DialogTitle class="text-lg font-bold">
              {t("roomConfig")}
            </DialogTitle>
          </DialogHeader>
          <div class="scrollbar-thin-hover flex flex-col flex-1 gap-inherit overflow-y-auto overscroll-contain m--1 p-1">
            <form
              id="room-settings"
              class="grid grid-cols-[max-content_minmax(0,1fr)] items-center justify-items-start gap-x-4 gap-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void enterRoom(new FormData(e.currentTarget));
              }}
            >
              <Label for="room-profile">{t("roomProfile")}</Label>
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
                        savedId={lastProfile()}
                        selected={selectedProfile()}
                        onSelect={(profile) => {
                          if (profile.id !== profileId()) {
                            setBot();
                          }
                          setSelectedProfile(profile);
                        }}
                      />
                    </Loading>
                  </Errored>
                }
              >
                {(fixed) => (
                  <NativeSelect id="room-profile" class="max-w-full" disabled>
                    <NativeSelectOption>{fixed().name}</NativeSelectOption>
                  </NativeSelect>
                )}
              </Show>
              <ThinkingTimeSelect
                timing={props.joiningRoomInfo?.config ?? timeConfig()}
                disabled={!editable()}
                onSelect={setTimeConfig}
              />
              <div class="contents">
                <div class="flex items-center gap-1">
                  <Label for="room-public">{t("publicRoom")}</Label>
                  <RoomSettingHint label={t("publicRoom")}>
                    {t("publicRoomHint")}
                  </RoomSettingHint>
                </div>
                <Switch
                  id="room-public"
                  checked={
                    props.joiningRoomInfo
                      ? !props.joiningRoomInfo.config.private
                      : isPublic()
                  }
                  onCheckedChange={setIsPublic}
                  disabled={!editable()}
                />
              </div>
              <div class="contents">
                <Label for="room-watchable">{t("watchable")}</Label>
                <Switch
                  id="room-watchable"
                  checked={
                    props.joiningRoomInfo?.config.watchable ?? watchable()
                  }
                  onCheckedChange={setWatchable}
                  disabled={!editable()}
                />
              </div>
              <Show when={props.open && requiresVerification()}>
                <Label>{t("captcha")}</Label>
                <Turnstile onChange={setVerification} />
              </Show>
            </form>
            <div class="grid sm:grid-cols-2 sm:grow gap-3">
              <div class="min-w-0 p-3 rounded-l-xl bg-linear-to-r from-#ffcd5a80 to-transparent">
                <div class="h-6 mb-2 truncate text-sm text-muted-foreground">
                  {myName() || t("me")}
                </div>
                <Show when={editable()}>
                  <DeckVisibilitySelect
                    value={hostDeckVisibility()}
                    onSelect={setHostDeckVisibility}
                  />
                </Show>
                <Show when={props.joiningRoomInfo}>
                  {(room) => (
                    <OpponentSelect
                      value={
                        room().status === "waitingForBot"
                          ? "bot"
                          : room().config.allowGuest
                            ? "everyone"
                            : "usersOnly"
                      }
                      disabled
                    />
                  )}
                </Show>
                <div class="flex justify-between items-center h-8 mb-2">
                  <h4 class="font-medium">{t("myBattleDeck")}</h4>
                  <DeckDialog
                    loading={loadingDecks()}
                    decks={availableDecks()}
                    selected={selectedDeck()}
                    onSelect={(deck) =>
                      setLastDecks((decks) => ({
                        ...decks,
                        [owner()]: deck.id,
                      }))
                    }
                  />
                </div>
                <Show
                  when={!loadingDecks()}
                  fallback={
                    <div class="flex items-center gap-2">
                      <Spinner />
                      {t("loadingEllipsis")}
                    </div>
                  }
                >
                  <Show
                    when={selectedDeck()}
                    fallback={
                      <p class="text-sm text-muted-foreground">
                        {availableDecks().length
                          ? t("selectDeckFirst")
                          : t("noDeckForProfile")}
                      </p>
                    }
                  >
                    {(deck) => <DeckPreview deck={deck()} name={deck().name} />}
                  </Show>
                </Show>
              </div>
              <div class="min-w-0 p-3 rounded-l-xl bg-linear-to-r from-#a6cdff80 to-transparent">
                <Show
                  when={props.joiningRoomInfo?.players[0]}
                  fallback={
                    <>
                      <div class="h-6 mb-2 truncate text-sm text-muted-foreground">
                        {t("myOpponent")}
                      </div>
                      <OpponentSelect
                        value={opponent()}
                        usersOnlyDisabled={status().type === "guest"}
                        onSelect={setOpponent}
                      />
                      <Show when={opponent() === "bot" && profileId()}>
                        {(profile) => (
                          <>
                            <div class="flex items-center justify-between gap-2 h-8 mb-2">
                              <h4 class="truncate font-medium">
                                {bot()?.name ?? t("opponentDeck")}
                              </h4>
                              <BotDialog
                                profileId={profile()}
                                decks={availableDecks()}
                                selected={bot()}
                                onSelect={setBot}
                              />
                            </div>
                            <Show when={bot()?.deck}>
                              {(selectedDeck) => (
                                <DeckPreview deck={selectedDeck()} />
                              )}
                            </Show>
                          </>
                        )}
                      </Show>
                    </>
                  }
                >
                  {(player) => (
                    <>
                      <div class="h-6 mb-2 truncate text-sm text-muted-foreground">
                        {player().name}
                      </div>
                      <DeckVisibilitySelect
                        value={props.joiningRoomInfo!.config.hostDeckVisibility}
                        disabled
                      />
                      <h4 class="font-medium mb-2 h-8 flex items-center">
                        {t("opponentDeck")}
                      </h4>
                      <DeckPreview
                        deck={player().deck}
                        visibility={
                          ["waiting", "waitingForBot"].includes(
                            props.joiningRoomInfo!.status,
                          )
                            ? props.joiningRoomInfo!.config.hostDeckVisibility
                            : "visible"
                        }
                      />
                    </>
                  )}
                </Show>
              </div>
            </div>
          </div>
          <DialogFooter class="flex-row justify-end gap-3">
            <DialogClose
              render={(part) => <Button {...part} variant="secondary" />}
            >
              {t("cancel")}
            </DialogClose>
            <Button
              variant="success"
              type="submit"
              form="room-settings"
              disabled={
                pendingVerification() ||
                !selectedDeck() ||
                botNotReady() ||
                entering() ||
                loadingDecks() ||
                !profileId()
              }
            >
              {!selectedDeck()
                ? t("selectDeckFirst")
                : botNotReady()
                  ? t("chooseBot")
                  : entering()
                    ? t("joiningRoom")
                    : editable()
                      ? t("createRoomPlain")
                      : t("joinRoomPlain")}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
