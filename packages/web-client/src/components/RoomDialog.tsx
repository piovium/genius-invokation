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
import {
  RadioGroup,
  RadioGroupItem,
} from "#solid-ui/components/ui/radio-group";
import { Separator } from "#solid-ui/components/ui/separator";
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
  untrack,
  createMemo,
} from "solid-js";
import { makePersisted } from "@solid-primitives/storage";
import axios, { AxiosError } from "axios";
import { CharacterAvatar } from "./DeckBriefInfo";
import type { DeckInfo } from "../pages/Decks";
import { getErrorMessage, roomIdToCode } from "../utils";
import { useNavigate } from "@solidjs/router";
import { useAuth } from "../auth";
import { useGuestDecks, useGuestInfo } from "../guest";
import type { ProfileList, ProfileSummary } from "../profiles";
import { useI18n } from "../i18n";

export interface RoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  joiningRoomInfo?: {
    id: number;
    config: TimeConfig & {
      profile: ProfileSummary;
      private: boolean;
      watchable: boolean;
    };
  };
}

interface TimeConfig {
  nameKey:
    | "timeConfigMinimal"
    | "timeConfigStandard"
    | "timeConfigDouble"
    | "timeConfigLong"
    | "timeConfigEndless";
  estimationTime: number;
  initTotalActionTime: number;
  rerollTime: number;
  roundTotalActionTime: number;
  actionTime: number;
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
  const profile = () =>
    props.joiningRoomInfo?.config.profile ?? selectedProfile();
  const [timeConfig, setTimeConfig] = createSignal(TIME_CONFIGS[1]);
  const [isPublic, setIsPublic] = createSignal(true);
  const [watchable, setWatchable] = createSignal(true);
  const [allowGuest, setAllowGuest] = createSignal(true);
  const [availableDecks, setAvailableDecks] = createSignal<DeckInfo[]>([]);
  const [loadingDecks, setLoadingDecks] = createSignal(true);
  const [selectedDeck, setSelectedDeck] = createSignal<number | null>(null);
  const [entering, setEntering] = createSignal(false);

  const updateAvailableDecks = async (
    profileId: string,
    signal: AbortSignal,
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
      if (!decks.some((deck) => deck.id === selectedDeck())) {
        setSelectedDeck(null);
      }
    } catch (e) {
      if (signal.aborted) {
        return;
      }
      setAvailableDecks([]);
      setSelectedDeck(null);
      if (e instanceof AxiosError) {
        alert(getErrorMessage(e));
      }
      console.error(e);
    }
    setLoadingDecks(false);
  };

  createEffect(
    () => [props.open && profile()?.id, status(), guestDecks()] as const,
    ([profileId]) => {
      if (profileId) {
        const controller = new AbortController();
        void untrack(() => updateAvailableDecks(profileId, controller.signal));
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
            ? {
                name,
                deck: guestDecks().find((deck) => deck.id === selectedDeck()),
                avatarUrl: guestInfo()?.avatarUrl,
              }
            : { hostDeckId: selectedDeck() }),
        };
        const { data } = await axios.post("rooms", payload);
        response = data;
        roomId = response.room.id as number;
      } else {
        let payload;
        if (type === "guest") {
          payload = {
            deck: guestDecks().find((deck) => deck.id === selectedDeck()),
            name,
            avatarUrl: guestInfo()?.avatarUrl,
          };
        } else if (type === "user") {
          payload = {
            deckId: selectedDeck(),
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
        class="max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-4xl"
      >
        <DialogHeader>
          <DialogTitle>{t("roomConfig")}</DialogTitle>
        </DialogHeader>
        <div class="grid auto-rows-max gap-5 md:grid-cols-[minmax(0,1fr)_auto_14rem] overflow-y-auto p-1">
          <div class="flex flex-col gap-4 min-w-0">
            <div class="flex gap-4 items-center">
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
                  <NativeSelect id="room-profile" disabled>
                    <NativeSelectOption>{fixed().name}</NativeSelectOption>
                  </NativeSelect>
                )}
              </Show>
            </div>
            <div class="space-y-2">
              <h4 class="font-medium">{t("thinkingTime")}</h4>
              <RadioGroup
                aria-label={t("thinkingTime")}
                class="grid-cols-2 sm:grid-cols-3"
                disabled={!editable()}
                value={props.joiningRoomInfo ? "fixed" : timeConfig().nameKey}
                onValueChange={(key) => {
                  const config = TIME_CONFIGS.find(
                    (item) => item.nameKey === key,
                  );
                  if (config) {
                    setTimeConfig(config);
                  }
                }}
              >
                <For
                  each={
                    props.joiningRoomInfo
                      ? [props.joiningRoomInfo.config]
                      : TIME_CONFIGS
                  }
                >
                  {(config) => (
                    <Label class="items-start rounded-lg border p-2 has-[[data-checked]]:border-primary">
                      <RadioGroupItem
                        value={editable() ? config.nameKey : "fixed"}
                      />
                      <span class="flex flex-col gap-1 leading-snug">
                        <span>
                          {config.nameKey
                            ? t(config.nameKey)
                            : `${config.roundTotalActionTime} + ${config.actionTime}`}
                        </span>
                        <span class="text-xs text-muted-foreground">
                          {config.estimationTime &&
                            t("estimatedEachRound", {
                              minutes: config.estimationTime,
                            })}
                        </span>
                        <span class="hidden md:flex flex-col text-xs text-muted-foreground">
                          <span>
                            {t("initTotalActionTime", {
                              seconds: config.initTotalActionTime,
                            })}
                          </span>
                          <span>
                            {t("rerollTime", { seconds: config.rerollTime })}
                          </span>
                          <span>
                            {t("roundTotalActionTime", {
                              seconds: config.roundTotalActionTime,
                            })}
                          </span>
                          <span>
                            {t("actionTime", { seconds: config.actionTime })}
                          </span>
                        </span>
                      </span>
                    </Label>
                  )}
                </For>
              </RadioGroup>
            </div>
            <Label>
              {t("publicRoom")}
              <Switch
                checked={
                  props.joiningRoomInfo
                    ? !props.joiningRoomInfo.config.private
                    : isPublic()
                }
                onCheckedChange={setIsPublic}
                disabled={!editable()}
              />
            </Label>
            <Label>
              {t("watchable")}
              <Switch
                checked={props.joiningRoomInfo?.config.watchable ?? watchable()}
                onCheckedChange={setWatchable}
                disabled={!editable()}
              />
            </Label>
            <Show when={editable() && !guestInfo()}>
              <Label>
                {t("allowGuestJoin")}
                <Switch
                  checked={allowGuest()}
                  onCheckedChange={setAllowGuest}
                />
              </Label>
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
          <Separator orientation="vertical" class="hidden md:block" />
          <div class="flex flex-col gap-3 min-h-0">
            <h4 class="font-medium">{t("chooseDeck")}</h4>
            <Show
              when={!loadingDecks()}
              fallback={
                <div class="flex items-center gap-2">
                  <Spinner />
                  {t("loadingEllipsis")}
                </div>
              }
            >
              <RadioGroup
                aria-label={t("chooseDeck")}
                class="md:max-h-[60dvh] md:overflow-y-auto p-1"
                value={selectedDeck()?.toString() ?? null}
                onValueChange={(value) =>
                  setSelectedDeck(value === null ? null : Number(value))
                }
              >
                <For
                  each={availableDecks()}
                  fallback={
                    <p class="text-muted-foreground">{t("noDeckForProfile")}</p>
                  }
                >
                  {(deck) => (
                    <Label class="rounded-lg border p-2 has-[[data-checked]]:border-primary">
                      <RadioGroupItem
                        value={String(deck.id)}
                        aria-label={deck.name}
                      />
                      <span class="flex flex-col min-w-0 gap-2">
                        <span class="flex gap-1">
                          <For each={deck.characters}>
                            {(id) => (
                              <CharacterAvatar id={id} class="size-10" />
                            )}
                          </For>
                        </span>
                        <span class="truncate leading-normal">{deck.name}</span>
                      </span>
                    </Label>
                  )}
                </For>
              </RadioGroup>
            </Show>
          </div>
        </div>
        <DialogFooter>
          <DialogClose
            render={(part) => <Button {...part} variant="secondary" />}
          >
            {t("cancel")}
          </DialogClose>
          <Button
            variant="success"
            onClick={enterRoom}
            disabled={
              selectedDeck() === null ||
              entering() ||
              loadingDecks() ||
              !profile()
            }
          >
            {selectedDeck() === null
              ? t("selectDeckFirst")
              : entering()
                ? t("joiningRoom")
                : editable()
                  ? t("createRoomPlain")
                  : t("joinRoomPlain")}
          </Button>
        </DialogFooter>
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
