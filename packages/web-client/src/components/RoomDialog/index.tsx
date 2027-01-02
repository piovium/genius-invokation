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

import { ButtonGroup } from "#solid-ui/components/ui/button-group";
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
  For,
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
  getAllPages,
  getErrorMessage,
  roomIdToCode,
  type PlayerInfo,
} from "../../utils";
import { DeckDialog } from "./DeckDialog";
import { DeckPreview } from "./DeckPreview";
import { ProfileSelect } from "./ProfileSelect";
import { RoomSettingHint } from "./RoomSettingHint";
import { ThinkingTimeSelect } from "./ThinkingTimeSelect";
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
    players: PlayerInfo[];
    config: TimeSettings & {
      profile: ProfileSummary;
      private: boolean;
      watchable: boolean;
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
  const [opponent, setOpponent] = createSignal<
    "everyone" | "usersOnly" | "bot"
  >("everyone");
  const [bot, setBot] = createSignal<BotSelection>();
  const needsBot = () => editable() && opponent() === "bot" && !bot();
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
        decks = await getAllPages<DeckInfo>("decks", { profileId }, signal);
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
    setEntering(true);
    const { type, name, id } = status();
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
          allowGuest: opponent() !== "usersOnly",
          requestBot: opponent() === "bot" ? bot()?.requestBot : void 0,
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
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        closeLabel={t("close")}
        initialFocus="content"
        class="room-dialog block max-w-none sm:max-w-none md:w-[40rem] p-0 overflow-hidden"
      >
        <div class="room-panel md:h-[min(38rem,calc(100dvh-2rem))]">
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
                            setBot(undefined);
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
            </form>
            <div class="grid sm:grid-cols-2 sm:grow gap-3">
              <div class="min-w-0 p-3 rounded-l-xl bg-linear-to-r from-#ffcd5a80 to-transparent">
                <div class="h-6 mb-2 truncate text-sm text-muted-foreground">
                  {myName() || t("me")}
                </div>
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
                      <div class="flex flex-col items-start gap-2 mb-3">
                        <div class="flex items-center gap-1">
                          <h4 class="font-medium">{t("whoCanJoinRoom")}</h4>
                          <RoomSettingHint label={t("whoCanJoinRoom")}>
                            {t("whoCanJoinRoomHint")}
                          </RoomSettingHint>
                        </div>
                        <ButtonGroup
                          class="max-w-full flex-wrap"
                          aria-label={t("whoCanJoinRoom")}
                        >
                          <For each={["everyone", "usersOnly", "bot"] as const}>
                            {(option) => (
                              <Button
                                type="button"
                                size="sm"
                                class="px-2 lt-md:text-xs"
                                variant={
                                  opponent() === option ? "default" : "outline"
                                }
                                aria-pressed={
                                  opponent() === option ? "true" : "false"
                                }
                                disabled={
                                  option === "usersOnly" &&
                                  status().type === "guest"
                                }
                                onClick={() => setOpponent(option)}
                              >
                                {option === "bot" ? "Bot" : t(option)}
                              </Button>
                            )}
                          </For>
                        </ButtonGroup>
                      </div>
                      <Show
                        when={
                          opponent() === "bot" && !loadingDecks() && profileId()
                        }
                      >
                        {(profile) => (
                          <>
                            <div class="h-6 flex items-center justify-between gap-2 h-8 mb-2">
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
                            <Show when={bot()}>
                              {(selection) => (
                                <DeckPreview deck={selection().deck} />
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
                      <h4 class="font-medium mb-2 h-8 flex items-center h-8">
                        {t("opponentDeck")}
                      </h4>
                      <DeckPreview deck={player().deck} />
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
                needsBot() ||
                !selectedDeck() ||
                entering() ||
                loadingDecks() ||
                !profileId()
              }
            >
              {!selectedDeck()
                ? t("selectDeckFirst")
                : needsBot()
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
