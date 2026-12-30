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
import type { JSX } from "@solidjs/web";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip";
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

interface DeckPreviewProps {
  deck: Deck & { name?: string };
  name?: string;
}

function DeckPreview(props: DeckPreviewProps) {
  const { t, assetsManager } = useI18n();
  const [expanded, setExpanded] = createSignal(false);
  return (
    <div class="w-full">
      <button
        class="bg-white/50 h-auto w-full flex flex-col p-2 rounded-sm"
        aria-label={t("actionCards")}
        aria-expanded={expanded() ? "true" : "false"}
        onClick={() => setExpanded(!expanded())}
      >
        <span class="mb-1">{props.name || props.deck.name || "\u00a0"}</span>
        <div class="flex w-full justify-center relative gap-1">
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
              "i-mdi-chevron-down absolute right-0 top-1/2 translate-y--1/2 w-5 h-5 shrink-0 motion-safe:transition-transform motion-safe:duration-200",
              { "rotate-180": expanded() },
            ]}
          />
        </div>
        <div
          class="grid grid-rows-[1fr] aria-hidden:grid-rows-[0fr] aria-hidden:opacity-0 motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-200"
          aria-hidden={expanded() ? "false" : "true"}
        >
          <div class="overflow-hidden">
            <div class="grid grid-cols-15 gap-row-2px pt-1 pb-px pl-px pr-3%">
              <For each={props.deck.cards}>
                {(id) => (
                  <img
                    class="w-145% max-w-none aspect-ratio-7/12 rounded-[12%] shadow-[0_0_0_1px_white]"
                    src={assetsManager().getImageUrlSync(id, {
                      thumbnail: true,
                    })}
                    alt={assetsManager().getNameSync(id)}
                    title={assetsManager().getNameSync(id)}
                  />
                )}
              </For>
            </div>
          </div>
        </div>
      </button>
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

const TIME_FIELDS = [
  "initTotalActionTime",
  "rerollTime",
  "roundTotalActionTime",
  "actionTime",
] as const;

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
  const myName = createMemo(() => {
    const auth = status();
    return auth.name;
  });
  const selectedDeck = createMemo(() => {
    const id = lastDecks()[owner()];
    return availableDecks().find((deck) => deck.id === id);
  });
  const timing = () => props.joiningRoomInfo?.config ?? timeConfig();
  const matchingTimeConfig = createMemo(() =>
    TIME_CONFIGS.find((config) =>
      TIME_FIELDS.every((field) => config[field] === timing()[field]),
    ),
  );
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
              <div class="flex items-center gap-1">
                <h4 class="font-medium">{t("thinkingTime")}</h4>
                <RoomSettingHint label={t("thinkingTime")}>
                  <ThinkingTimeDetails selected={matchingTimeConfig()} />
                </RoomSettingHint>
              </div>
              <Show when={editable() || matchingTimeConfig()}>
                <ButtonGroup
                  class="max-w-full flex-wrap"
                  aria-label={t("thinkingTime")}
                >
                  <For each={TIME_CONFIGS}>
                    {(config) => (
                      <Button
                        variant={
                          config === matchingTimeConfig()
                            ? "default"
                            : "outline"
                        }
                        size="sm"
                        class="px-2 lt-md:text-xs"
                        aria-pressed={
                          config === matchingTimeConfig() ? "true" : "false"
                        }
                        disabled={!editable()}
                        onClick={() => setTimeConfig(config)}
                      >
                        {t(config.nameKey)}
                      </Button>
                    )}
                  </For>
                </ButtonGroup>
              </Show>
              <Show when={!editable() && !matchingTimeConfig()}>
                <table
                  aria-label={t("thinkingTime")}
                  class="col-start-2 w-full table-fixed border-collapse text-center text-xs tabular-nums"
                >
                  <thead class="text-muted-foreground">
                    <tr>
                      <For each={TIME_FIELDS}>
                        {(field) => (
                          <th
                            scope="col"
                            class="whitespace-pre-line px-0.5 pb-1 font-normal leading-tight"
                          >
                            {t(field)}
                          </th>
                        )}
                      </For>
                    </tr>
                  </thead>
                  <tbody>
                    <tr class="border-t border-border">
                      <For each={TIME_FIELDS}>
                        {(field) => (
                          <td class="px-0.5 pt-1">{timing()[field]}s</td>
                        )}
                      </For>
                    </tr>
                  </tbody>
                </table>
              </Show>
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
            </div>
            <div class="grid sm:grid-cols-2 sm:grow gap-3">
              <div class="min-w-0 p-3 rounded-l-xl bg-linear-to-br from-#ffcd5a80 via-65% via-transparent">
                <span class="mb-2 truncate text-sm text-muted-foreground">
                  {myName() || t("me")}
                </span>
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
              <div class="min-w-0 p-3 rounded-l-xl bg-linear-to-br from-#a6cdff80 via-65% via-transparent">
                <Show
                  when={props.joiningRoomInfo?.players[0]}
                  fallback={
                    <>
                      <span class="mb-2 truncate text-sm text-muted-foreground">
                        {t("myOpponent")}
                      </span>
                      <div class="mb-3 h-8 flex items-center gap-2">
                        <div class="flex items-center gap-1">
                          <Label for="room-allow-guest">
                            {t("allowGuestJoin")}
                          </Label>
                          <Show when={editable() && allowGuest()}>
                            <RoomSettingHint label={t("allowGuestJoin")}>
                              {t("guestRecordWarning", {
                                suggestion: !guestInfo()
                                  ? t("disableGuestJoin")
                                  : t("useGithubLogin"),
                              })}
                            </RoomSettingHint>
                          </Show>
                        </div>
                        <Switch
                          id="room-allow-guest"
                          checked={allowGuest()}
                          disabled={!!guestInfo()}
                          onCheckedChange={setAllowGuest}
                        />
                      </div>
                    </>
                  }
                >
                  {(player) => (
                    <>
                      <span class="mb-2 truncate text-sm text-muted-foreground">
                        {player().name}
                      </span>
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

function ThinkingTimeDetails(props: { selected?: TimeConfig }) {
  const { t } = useI18n();

  return (
    <>
      <table class="w-full table-fixed border-collapse text-center tabular-nums">
        <caption class="mb-2 text-left font-medium">
          {t("timeConfigComparison")}
        </caption>
        <thead>
          <tr>
            <th scope="col" class="w-1/3 px-1 py-1.5 text-left font-medium">
              {t("timeConfigPreset")}
            </th>
            <For each={TIME_FIELDS}>
              {(field) => (
                <th
                  scope="col"
                  class="whitespace-pre-line px-1 py-1.5 font-medium leading-tight"
                >
                  {t(field)}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={TIME_CONFIGS}>
            {(config) => (
              <tr
                aria-current={config === props.selected ? "true" : undefined}
                class={[
                  "border-t border-border/60",
                  { "bg-primary/10": config === props.selected },
                ]}
              >
                <th scope="row" class="px-1 py-1.5 text-left font-medium">
                  <span class="block">{t(config.nameKey)}</span>
                  <Show when={config.estimationTime}>
                    <span class="block font-normal text-muted-foreground">
                      {t("estimatedEachRound", {
                        minutes: config.estimationTime,
                      })}
                    </span>
                  </Show>
                </th>
                <For each={TIME_FIELDS}>
                  {(field) => <td class="px-1 py-1.5">{config[field]}</td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <p class="mt-2 text-muted-foreground">{t("timeConfigEstimateHint")}</p>
    </>
  );
}

function RoomSettingHint(props: { label: string; children: JSX.Element }) {
  return (
    <Tooltip type="description" delay={200} toggleable>
      <TooltipTrigger
        aria-label={props.label}
        render={(part) => (
          <Button
            {...part}
            variant="ghost"
            size="icon-xs"
            class="rounded-full text-muted-foreground"
          />
        )}
      >
        <i class="i-mdi-information-outline size-4" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent
        side="top"
        sideOffset={6}
        class="w-80 max-w-[calc(100dvw-2rem)] max-h-[min(28rem,var(--available-height))] overflow-y-auto overscroll-contain scrollbar-thin-hover rounded-lg bg-popover px-3 py-2 text-xs leading-relaxed text-popover-foreground shadow-md ring-1 ring-foreground/10"
      >
        {props.children}
      </TooltipContent>
    </Tooltip>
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
          <div class="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2 md:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] overflow-y-auto overscroll-contain scrollbar-thin-hover p-1">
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
