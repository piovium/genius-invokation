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

import { Alert, AlertDescription } from "#solid-ui/components/ui/alert";
import { Button } from "#solid-ui/components/ui/button";
import { ButtonGroup } from "#solid-ui/components/ui/button-group";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "#solid-ui/components/ui/dialog";
import { Label } from "#solid-ui/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "#solid-ui/components/ui/native-select";
import { Spinner } from "#solid-ui/components/ui/spinner";
import { Switch } from "#solid-ui/components/ui/switch";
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
      <Button
        variant="ghost"
        class="h-auto w-full gap-1 px-0 py-1"
        aria-label={t("actionCards")}
        aria-expanded={expanded() ? "true" : "false"}
        onClick={() => setExpanded(!expanded())}
      >
        <For each={props.deck.characters}>
          {(id) => (
            <CharacterAvatar
              id={id}
              class="size-auto w-[min(24%,3rem)] aspect-square"
            />
          )}
        </For>
        <i
          class={[
            "i-mdi-chevron-down w-5 h-5 shrink-0",
            { "rotate-180": expanded() },
          ]}
        />
      </Button>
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

const [savedProfile, setSavedProfile] = makePersisted(
  createSignal<string | null>(null),
  { name: "room-profile" },
);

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

  const enterRoom = async () => {
    setEntering(true);
    const { type, name, id } = status();
    try {
      let roomId = props.joiningRoomInfo?.id;
      let playerId = id ?? null;
      let response;
      if (typeof roomId === "undefined") {
        setSavedProfile(profileId()!);
        const payload = {
          profileId: profileId(),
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
          <div class="room-body scrollbar-thin-hover">
            <div class="grid grid-cols-[max-content_minmax(0,1fr)] items-center justify-items-start gap-x-4 gap-y-3">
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
                        savedId={savedProfile()}
                        selected={selectedProfile()}
                        onSelect={setSelectedProfile}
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
              <h4 class={["font-medium", { "self-start": !editable() }]}>
                {t("thinkingTime")}
              </h4>
              <Show when={editable()}>
                <ButtonGroup
                  class="max-w-full flex-wrap"
                  aria-label={t("thinkingTime")}
                >
                  <For each={TIME_CONFIGS}>
                    {(config) => (
                      <Button
                        variant={
                          config === timeConfig() ? "default" : "outline"
                        }
                        size="sm"
                        class="px-2 lt-md:text-xs lt-sm:px-1"
                        aria-pressed={
                          config === timeConfig() ? "true" : "false"
                        }
                        onClick={() => setTimeConfig(config)}
                      >
                        {t(config.nameKey)}
                      </Button>
                    )}
                  </For>
                </ButtonGroup>
              </Show>
              <div class="col-start-2 flex flex-col text-xs text-muted-foreground">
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
              <Label for="room-public">{t("publicRoom")}</Label>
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
              <Label for="room-watchable">{t("watchable")}</Label>
              <Switch
                id="room-watchable"
                checked={props.joiningRoomInfo?.config.watchable ?? watchable()}
                onCheckedChange={setWatchable}
                disabled={!editable()}
              />
            </div>
            <div class="grid sm:grid-cols-2 sm:grow border-t">
              <div class="min-w-0 py-2 pr-2 bg-linear-to-tr from-muted/50 to-popover">
                <div class="flex justify-between items-center mb-2">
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
                    keyed
                    fallback={
                      <p class="text-sm text-muted-foreground">
                        {availableDecks().length
                          ? t("selectDeckFirst")
                          : t("noDeckForProfile")}
                      </p>
                    }
                  >
                    {(deck) => (
                      <>
                        <p
                          class="truncate text-sm text-muted-foreground"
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
              <div class="min-w-0 py-2 lt-sm:border-t sm:border-l sm:pl-2">
                <Show
                  when={props.joiningRoomInfo?.players[0]}
                  fallback={
                    <>
                      <h4 class="font-medium mb-2">{t("opponentSettings")}</h4>
                      <Label class="mb-3">
                        {t("allowGuestJoin")}
                        <Switch
                          checked={allowGuest()}
                          disabled={!!guestInfo()}
                          onCheckedChange={setAllowGuest}
                        />
                      </Label>
                    </>
                  }
                >
                  {(player) => (
                    <>
                      <h4 class="font-medium mb-2 flex items-center h-8">
                        {t("opponentDeck")}
                      </h4>
                      <p class="truncate text-sm text-muted-foreground">
                        {player().name}
                      </p>
                      <DeckPreview deck={player().deck} />
                    </>
                  )}
                </Show>
                <Show when={editable() ? allowGuest() : guestInfo()}>
                  <Alert role="note">
                    <AlertDescription>
                      {t("guestRecordWarning", {
                        suggestion:
                          editable() && !guestInfo()
                            ? t("disableGuestJoin")
                            : t("useGithubLogin"),
                      })}
                    </AlertDescription>
                  </Alert>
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
              onClick={enterRoom}
              disabled={
                !selectedDeck() || entering() || loadingDecks() || !profileId()
              }
            >
              {!selectedDeck()
                ? t("selectDeckFirst")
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

function DeckDialog(props: {
  loading: boolean;
  decks: DeckInfo[];
  selected?: DeckInfo;
  onSelect: (deck: DeckInfo) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog>
      <DialogTrigger
        disabled={props.loading || !props.decks.length}
        render={(part) => <Button {...part} size="sm" />}
      >
        {t("changeDeck")}
      </DialogTrigger>
      <DialogContent
        closeLabel={t("close")}
        initialFocus='[aria-pressed="true"]'
        class="room-dialog block max-w-none sm:max-w-none md:w-[36rem] p-0 overflow-hidden"
      >
        <div class="room-panel md:max-h-[80dvh]">
          <DialogHeader>
            <DialogTitle class="text-lg font-bold">
              {t("chooseDeck")}
            </DialogTitle>
          </DialogHeader>
          <div class="grid grid-cols-2 gap-2 overflow-y-auto overscroll-contain scrollbar-thin-hover p-1">
            <For each={props.decks} fallback={<p>{t("noDeckForProfile")}</p>}>
              {(deck) => (
                <DialogClose
                  action={() => props.onSelect(deck)}
                  aria-pressed={props.selected === deck ? "true" : "false"}
                  render={(part) => (
                    <Button
                      {...part}
                      variant="ghost"
                      class="deck-info-card h-auto min-w-0 flex-col rounded-xl p-2 aria-pressed:ring-2 aria-pressed:ring-primary"
                    />
                  )}
                >
                  <span class="flex w-full justify-center gap-1">
                    <For each={deck.characters}>
                      {(id) => (
                        <CharacterAvatar
                          id={id}
                          class="size-auto w-[min(24%,3rem)] aspect-square"
                        />
                      )}
                    </For>
                  </span>
                  <span class="max-w-full truncate">{deck.name}</span>
                </DialogClose>
              )}
            </For>
          </div>
        </div>
      </DialogContent>
    </Dialog>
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
    <NativeSelect
      id="room-profile"
      class="w-48 max-w-full"
      value={props.selected?.id}
      onChange={(e) => {
        const selected = list().profiles[e.currentTarget.selectedIndex];
        if (selected) {
          props.onSelect(selected);
        }
      }}
    >
      <For each={list().profiles}>
        {(p) => <NativeSelectOption value={p.id}>{p.name}</NativeSelectOption>}
      </For>
    </NativeSelect>
  );
}
