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
import { useNavigate, useParams, useSearchParams } from "@solidjs/router";
import { Layout } from "../layouts/Layout";
import {
  PlayerInfo,
  roomCodeToId,
  getPlayerAvatarUrl,
  getErrorMessage,
} from "../utils";
import {
  affects,
  refresh,
  Show,
  Loading,
  Errored,
  createSignal,
  onSettled,
  createMemo,
  createEffect,
  getOwner,
  runWithOwner,
  Switch,
  Match,
  Component,
  createUniqueId,
} from "solid-js";
import axios, { AxiosError } from "axios";
import "@gi-tcg/web-ui-core/style.css";
import EventSourceStream from "@server-sent-stream/web";
import {
  base64Decode,
  base64Encode,
  Notification,
  RpcRequest,
  RpcResponse,
} from "@gi-tcg/typings";
import {
  type ClientChessboardProps,
  createClient,
  WebUiPlayerIO,
} from "@gi-tcg/web-ui-core";
import { useMobile } from "../App";
import { dynamic } from "@solidjs/web";
import { MobileChessboardLayout } from "../layouts/MobileChessboardLayout";
import type { CancellablePlayerIO } from "@gi-tcg/core";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";

import { fetchProfile, type ProfileSummary } from "../profiles";

interface InitializedPayload {
  profile: ProfileSummary;
  who: 0 | 1;
  config: {
    watchable: boolean;
  };
  myPlayerInfo: PlayerInfo;
  oppPlayerInfo: PlayerInfo;
}

interface RpcTimer {
  current: number;
  total: number;
}

interface ActionRequestPayload {
  id: number;
  timer: RpcTimer;
  request: string;
}

type RoomSsePayload =
  | { readonly type: "waiting" }
  | { readonly type: "ping" }
  | ({ readonly type: "initialized" } & InitializedPayload)
  | { readonly type: "notification"; readonly data: string }
  | { readonly type: "error"; readonly message: string }
  | { readonly type: "closed" }
  | { readonly type: "rpc"; readonly data: ActionRequestPayload | null }
  | { readonly type: "oppRpc"; readonly oppTimer: RpcTimer | null };

const KNOWN_SSE_TYPES = new Set([
  "waiting",
  "ping",
  "initialized",
  "notification",
  "error",
  "closed",
  "rpc",
  "oppRpc",
]);

function parseRoomSsePayload(raw: string): RoomSsePayload {
  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("type" in parsed) ||
    typeof parsed.type !== "string" ||
    !KNOWN_SSE_TYPES.has(parsed.type)
  ) {
    throw new Error(`Invalid SSE payload: ${raw}`);
  }
  return parsed as RoomSsePayload;
}

const SSE_RECONNECT_TIMEOUT = 30 * 1000;
const SSE_RETRY_BASE_MS = 1000;
const SSE_RETRY_MAX_MS = 15 * 1000;
const RPC_SUBMIT_RETRY_DELAYS_MS = [300, 800];
const TIMER_GRACE_SECONDS = 2;

const sleepMs = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });

const isRetryableRpcSubmitError = (error: unknown) => {
  if (!(error instanceof AxiosError)) {
    return false;
  }
  const status = error.response?.status;
  return (
    typeof status === "undefined" || status === 429 || status >= 500
  );
};

interface ReconnectSseOptions<T> {
  onError?: (e: Error) => void;
  isTerminal?: (payload: T) => boolean;
  parse?: (raw: string) => T;
}

type SseState =
  | { readonly kind: "idle" }
  | { readonly kind: "connecting"; readonly controller: AbortController }
  | {
      readonly kind: "open";
      readonly controller: AbortController;
      readonly idleTimer: number;
    }
  | { readonly kind: "retrying"; readonly retryTimer: number }
  | { readonly kind: "ended" }
  | { readonly kind: "aborted" };

function clearSseTimers(state: SseState) {
  if (state.kind === "open") {
    window.clearTimeout(state.idleTimer);
  } else if (state.kind === "retrying") {
    window.clearTimeout(state.retryTimer);
  }
}

const createReconnectSse = <T,>(
  url: string | (() => string),
  onPayload: (payload: T) => void | Promise<void>,
  options: ReconnectSseOptions<T> = {},
): [
  fetch: () => void,
  abort: () => void,
  ensureConnected: () => void,
] => {
  const {
    onError,
    isTerminal,
    parse = (raw) => JSON.parse(raw) as T,
  } = options;
  let state: SseState = { kind: "idle" };
  let attempt = 0;

  const isCurrent = (controller: AbortController) =>
    (state.kind === "connecting" || state.kind === "open") &&
    state.controller === controller;

  const armIdleTimer = (controller: AbortController) => {
    const idleTimer = window.setTimeout(() => {
      if (!isCurrent(controller)) {
        return;
      }
      console.warn?.("No data received, reconnecting...");
      controller.abort();
    }, SSE_RECONNECT_TIMEOUT);
    state = { kind: "open", controller, idleTimer };
  };

  const resetIdleTimer = (controller: AbortController) => {
    if (!isCurrent(controller)) {
      return;
    }
    clearSseTimers(state);
    armIdleTimer(controller);
  };

  const scheduleRetry = () => {
    if (
      state.kind === "aborted" ||
      state.kind === "ended" ||
      state.kind === "retrying"
    ) {
      return;
    }
    const maxDelay = Math.min(
      SSE_RETRY_BASE_MS * 2 ** attempt,
      SSE_RETRY_MAX_MS,
    );
    attempt++;
    // Full jitter spreads reconnect spikes after rolling restarts or transient outages.
    const retryTimer = window.setTimeout(() => {
      if (state.kind !== "retrying") {
        return;
      }
      state = { kind: "idle" };
      connect();
    }, Math.floor(Math.random() * maxDelay));
    state = { kind: "retrying", retryTimer };
  };

  const connect = () => {
    if (
      state.kind === "aborted" ||
      state.kind === "ended" ||
      state.kind === "connecting" ||
      state.kind === "open"
    ) {
      return;
    }
    clearSseTimers(state);
    const controller = new AbortController();
    state = { kind: "connecting", controller };
    const targetUrl = typeof url === "function" ? url() : url;

    axios
      .get(targetUrl, {
        headers: {
          Accept: "text/event-stream",
        },
        responseType: "stream",
        signal: controller.signal,
        adapter: "fetch",
        // Override axios.defaults.timeout so long-lived SSE streams are not aborted.
        timeout: 0,
        validateStatus: () => true, // Accept all status codes
      })
      .then(async (response) => {
        if (!isCurrent(controller)) {
          return;
        }
        if (response.status !== 200) {
          state = { kind: "idle" };
          onError?.(
            new AxiosError(
              response.statusText,
              `${response.status}`,
              void 0,
              void 0,
              response,
            ),
          );
          if (response.status >= 500 || response.status === 429) {
            scheduleRetry();
          }
          return;
        }
        console.log(`${targetUrl} CONNECTED`);
        const data: ReadableStream = response.data;
        const reader = data.pipeThrough(new EventSourceStream()).getReader();

        attempt = 0;
        armIdleTimer(controller);

        for (;;) {
          const { value, done } = await reader.read();
          if (!isCurrent(controller)) {
            return;
          }
          if (done) {
            break;
          }
          attempt = 0;
          resetIdleTimer(controller);
          try {
            const payload = parse(value.data);
            await onPayload(payload);
            if (isTerminal?.(payload)) {
              clearSseTimers(state);
              state = { kind: "ended" };
              controller.abort();
              return;
            }
          } catch (e) {
            controller.abort();
            throw e;
          }
        }

        if (isCurrent(controller)) {
          clearSseTimers(state);
          state = { kind: "idle" };
          scheduleRetry();
        }
      })
      .catch((error) => {
        if (!isCurrent(controller)) {
          return;
        }
        controller.abort();
        clearSseTimers(state);
        state = { kind: "idle" };
        onError?.(error);
        scheduleRetry();
      });
  };

  return [
    () => {
      clearSseTimers(state);
      if (state.kind === "connecting" || state.kind === "open") {
        state.controller.abort();
      }
      state = { kind: "idle" };
      attempt = 0;
      connect();
    },
    () => {
      clearSseTimers(state);
      const prev = state;
      state = { kind: "aborted" };
      if (prev.kind === "connecting" || prev.kind === "open") {
        prev.controller.abort();
      }
    },
    () => {
      if (
        state.kind === "aborted" ||
        state.kind === "ended" ||
        state.kind === "connecting" ||
        state.kind === "open"
      ) {
        return;
      }
      attempt = 0;
      connect();
    },
  ];
};

function createCountdown(onExpire: () => void) {
  const [timer, setTimer] = createSignal<RpcTimer | null>(null);
  let deadlineMs: number | null = null;

  return {
    timer,
    set(next: RpcTimer | null) {
      deadlineMs =
        next && Number.isFinite(next.current)
          ? performance.now() + next.current * 1000
          : null;
      setTimer(next);
    },
    tick(now: number) {
      const current = timer();
      if (!current || deadlineMs === null) {
        return;
      }
      const remaining = Math.ceil((deadlineMs - now) / 1000);
      // Match server RPC_GRACE_SECONDS so in-flight responses are not canceled prematurely at 0s.
      if (remaining <= -TIMER_GRACE_SECONDS) {
        onExpire();
        deadlineMs = null;
        setTimer(null);
        return;
      }
      setTimer({ ...current, current: Math.max(0, remaining) });
    },
  };
}

export default function Room() {
  const params = useParams<{ code: string }>();
  const [searchParams] = useSearchParams<{ player: string; action: string }>();
  const session = createMemo(() => ({
    code: params.code,
    playerId: searchParams.player,
    action: !!searchParams.action,
  }));
  return (
    <Show keyed when={session()}>
      {(session) => <RoomSession {...session} />}
    </Show>
  );
}

function RoomSession(props: {
  code: string;
  playerId?: string;
  action: boolean;
}) {
  const owner = getOwner();
  const { t, assetsManager, locale } = useI18n();
  const checkboxId = createUniqueId();
  const navigate = useNavigate();
  const id = () => roomCodeToId(props.code);
  const { status } = useAuth();
  const [playerIo, setPlayerIo] = createSignal<WebUiPlayerIO>();
  const [initialized, setInitialized] = createSignal<InitializedPayload>();
  const [loading, setLoading] = createSignal(true);
  const [failed, setFailed] = createSignal<null | string>(null);
  const [chessboard, setChessboard] =
    createSignal<Component<ClientChessboardProps>>();

  // Enable opp chessboard & spectator mode
  const [observerMode, setObserverMode] = createSignal(false);
  const [oppPlayerIo, setOppPlayerIo] = createSignal<CancellablePlayerIO>();

  const reportStreamError = async (e: Error) => {
    const hasStreamBody =
      e instanceof AxiosError && e.response?.data instanceof ReadableStream;
    if (hasStreamBody && e.response) {
      e.response.data = await new Response(e.response.data as ReadableStream)
        .json()
        .catch(() => null);
      console.error(e.response.data);
    }
    const message = getErrorMessage(e);
    if (initialized()) {
      if (hasStreamBody) {
        alert(message);
      }
    } else {
      setLoading(false);
      setFailed(message);
    }
    console.error(e);
  };

  const initializeClient = async (payload: InitializedPayload) => {
    const profile = await fetchProfile(payload.profile);
    const onGiveUp = async () => {
      try {
        await axios.post(`rooms/${id()}/players/${props.playerId}/giveUp`);
      } catch (e) {
        if (e instanceof AxiosError) {
          alert(getErrorMessage(e));
        }
        console.error(e);
      }
    };
    if (!playerIo()) {
      const [io, Ui] = runWithOwner(owner, () =>
        createClient(payload.who, {
          assetsManager: () => assetsManager(profile),
          locale,
          onGiveUp,
          disableAction: !props.action,
        }),
      );
      setChessboard(() => Ui);
      setPlayerIo(io);
    }
  };

  const onActionRequested = async (payload: ActionRequestPayload) => {
    const io = playerIo();
    if (!io || payload.id === lastRpcId) {
      return;
    }
    lastRpcId = payload.id;
    myCountdown.set(payload.timer);
    const request = RpcRequest.decode(base64Decode(payload.request));
    const response = await io.rpc(request).catch(() => void 0);
    if (!response || lastRpcId !== payload.id) {
      return;
    }
    myCountdown.set(null);
    const encodedResponse = base64Encode(RpcResponse.encode(response).finish());
    let attemptIndex = 0;
    for (;;) {
      try {
        await axios.post(
          `rooms/${id()}/players/${props.playerId}/actionResponse`,
          {
            id: payload.id,
            response: encodedResponse,
          },
        );
        return;
      } catch (e) {
        // Retry may observe 404 if the previous attempt already landed on the server.
        if (
          attemptIndex > 0 &&
          e instanceof AxiosError &&
          e.response?.status === 404
        ) {
          return;
        }
        if (
          attemptIndex < RPC_SUBMIT_RETRY_DELAYS_MS.length &&
          isRetryableRpcSubmitError(e) &&
          lastRpcId === payload.id
        ) {
          await sleepMs(RPC_SUBMIT_RETRY_DELAYS_MS[attemptIndex++]!);
          continue;
        }
        if (lastRpcId === payload.id) {
          // Clear deduplication ID after retries fail so a subsequent SSE reconnect can re-prompt.
          lastRpcId = null;
        }
        if (e instanceof AxiosError) {
          alert(getErrorMessage(e));
        }
        console.error(e);
        return;
      }
    }
  };

  const deleteRoom = async () => {
    if (!window.confirm(t("deleteRoomConfirm"))) {
      return;
    }
    try {
      await axios.delete(`rooms/${id()}`);
      history.back();
    } catch (e) {
      if (e instanceof AxiosError) {
        alert(getErrorMessage(e));
      }
      console.error(e);
    }
  };

  const myCountdown = createCountdown(() => {
    playerIo()?.cancelRpc();
  });
  const oppCountdown = createCountdown(() => {
    oppPlayerIo()?.cancelRpc?.();
  });
  let lastRpcId: number | null = null;
  let countDownTimerIntervalId: number | null = null;

  const countDownTimer = () => {
    const now = performance.now();
    myCountdown.tick(now);
    oppCountdown.tick(now);
  };
  const setActionTimer = () => {
    countDownTimerIntervalId = window.setInterval(countDownTimer, 1000);
  };
  const cleanActionTimer = () => {
    if (countDownTimerIntervalId !== null) {
      window.clearInterval(countDownTimerIntervalId);
      countDownTimerIntervalId = null;
    }
  };

  const roomInfo = createMemo(() =>
    axios.get<{ status: string }>(`rooms/${id()}`).then(({ data }) => data),
  );
  const loadingNotice = () => (
    <div class="mb-3 alert alert-outline-info">{t("roomLoading")}</div>
  );

  const [fetchMyNotification, abortMyNotification, ensureMyNotification] =
    createReconnectSse<RoomSsePayload>(
      () => `rooms/${id()}/players/${props.playerId}/notification`,
      async (payload) => {
        setLoading(false);
        switch (payload.type) {
          case "initialized": {
            const isFirstInit = !initialized();
            await initializeClient(payload);
            setFailed(null);
            setInitialized(payload);
            if (isFirstInit && payload.config.watchable && allowWatchOpp()) {
              setObserverMode(true);
            }
            break;
          }
          case "notification": {
            const notification = Notification.decode(base64Decode(payload.data));
            playerIo()?.notify(notification);
            break;
          }
          case "oppRpc": {
            oppCountdown.set(payload.oppTimer);
            break;
          }
          case "rpc": {
            if (payload.data) {
              onActionRequested(payload.data);
            } else {
              // Cancel any stale UI prompt once the server closes or times out the active RPC.
              lastRpcId = null;
              playerIo()?.cancelRpc();
              myCountdown.set(null);
            }
            break;
          }
          case "error": {
            alert(t("fatalError", { message: payload.message }));
            break;
          }
          case "closed": {
            affects(roomInfo);
            void refresh(roomInfo);
            break;
          }
          default: {
            console.log("%c%s", "color: green", JSON.stringify(payload));
            break;
          }
        }
      },
      {
        onError: reportStreamError,
        isTerminal: (payload) => payload.type === "closed",
        parse: parseRoomSsePayload,
      },
    );

  const getOppPlayerId = () => initialized()?.oppPlayerInfo.id;
  const allowWatchOpp = () => !props.action;

  const [fetchOppNotification, abortOppNotification, ensureOppNotification] =
    createReconnectSse<RoomSsePayload>(
      () => `rooms/${id()}/players/${getOppPlayerId()}/notification`,
      (payload) => {
        switch (payload.type) {
          case "initialized": {
            const myPlayerIo = playerIo();
            if (myPlayerIo) {
              const oppPlayerIo = myPlayerIo.oppController.open();
              setOppPlayerIo(oppPlayerIo);
            }
            break;
          }
          case "notification": {
            const notification = Notification.decode(base64Decode(payload.data));
            oppPlayerIo()?.notify(notification);
            break;
          }
          case "rpc": {
            if (payload.data) {
              const request = RpcRequest.decode(base64Decode(payload.data.request));
              oppPlayerIo()
                ?.rpc(request)
                .catch(() => void 0);
            } else {
              oppPlayerIo()?.cancelRpc?.();
              oppCountdown.set(null);
            }
            break;
          }
          case "error":
          case "closed": {
            break;
          }
          default: {
            console.log("%c%s", "color: orange", JSON.stringify(payload));
            break;
          }
        }
      },
      {
        onError: reportStreamError,
        isTerminal: (payload) => payload.type === "closed",
        parse: parseRoomSsePayload,
      },
    );

  createEffect(observerMode, (observing) => {
    if (observing) {
      fetchOppNotification();
    } else {
      abortOppNotification();
      playerIo()?.oppController.close();
      setOppPlayerIo();
    }
  });

  const downloadGameLog = async () => {
    try {
      const { data } = await axios.get(`rooms/${id()}/gameLog`);
      const blob = new Blob([JSON.stringify(data)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gameLog.json`;
      a.click();
      URL.revokeObjectURL(url);
      a.remove();
    } catch (e) {
      if (e instanceof AxiosError) {
        alert(getErrorMessage(e));
      }
      console.error(e);
    }
  };

  const getClientPlayerInfo = (playerInfo: PlayerInfo) => ({
    name: playerInfo.name,
    avatarUrl: getPlayerAvatarUrl(playerInfo),
  });

  let chessboardContainer: HTMLDivElement | undefined;

  const mobile = useMobile();

  onSettled(() => {
    fetchMyNotification();
    setActionTimer();
    const onReconnectTrigger = () => {
      if (document.visibilityState === "hidden") {
        return;
      }
      countDownTimer();
      ensureMyNotification();
      if (observerMode()) {
        ensureOppNotification();
      }
    };
    document.addEventListener("visibilitychange", onReconnectTrigger);
    window.addEventListener("online", onReconnectTrigger);
    return () => {
      document.removeEventListener("visibilitychange", onReconnectTrigger);
      window.removeEventListener("online", onReconnectTrigger);
      abortMyNotification();
      abortOppNotification();
      cleanActionTimer();
    };
  });

  const RoomLayout = dynamic(() =>
    mobile() && !!chessboard() ? MobileChessboardLayout : Layout,
  );
  const Chessboard = dynamic(chessboard);
  return (
    <RoomLayout>
      <div
        class="p-0 data-[mobile]:h-100dvh data-[mobile]:overflow-clip container mx-auto flex flex-col group max-w-[calc((100dvh-13.5rem)*160/81)]"
        data-mobile={!!(mobile() && chessboard())}
      >
        <div class="group-data-[mobile]:fixed top-0 right-0 z-100 group-data-[mobile]:translate-x-100% group-data-[mobile]:rotate-90 transform-origin-top-left flex group-data-[mobile]:flex-col flex-row group-data-[mobile]:items-start items-center has-[:where(.visibility-control:checked)]:bg-white group-data-[mobile]:pl-[calc(var(--root-padding-top)+1rem)] group-data-[mobile]:p-4 rounded-br-2xl">
          <input
            hidden
            type="checkbox"
            class="peer visibility-control"
            id={checkboxId}
          />
          <label
            for={checkboxId}
            class="hidden ml-4 mb-3 group-data-[mobile]:inline-flex btn btn-soft-primary peer-checked:btn-solid-primary text-primary peer-checked:text-white text-1.2rem h-8 w-8 p-0 items-center justify-center opacity-50 peer-checked:opacity-100"
          >
            <i class="i-mdi-info" />
          </label>
          <div class="flex-grow group-data-[mobile]:hidden group-data-[mobile]:peer-checked:flex flex flex-row group-data-[mobile]:flex-col flex-wrap items-center justify-between mb-3">
            <div class="flex flex-row flex-wrap gap-3 items-center">
              <h2 class="text-2xl font-bold flex-shrink-0">
                {t("roomNumber", { code: props.code })}
              </h2>
              <Show when={!loading() && !failed() && !initialized()}>
                <button class="btn btn-outline-red" onClick={deleteRoom}>
                  <i class="i-mdi-delete" />
                </button>
              </Show>
              <Show when={initialized()?.config.watchable}>
                <Show when={allowWatchOpp()}>
                  <button
                    class="btn btn-outline-primary"
                    onClick={() => setObserverMode((v) => !v)}
                  >
                    <i class="i-mdi-video-switch-outline" />
                    <span>
                      {t(
                        `enter${observerMode() ? "PlayerView" : "ObserverMode"}`,
                      )}
                    </span>
                  </button>
                </Show>
              </Show>
            </div>
            <div>
              <Show when={initialized()}>
                {(payload) => (
                  <div class="flex group-data-[mobile]:flex-col flex-row items-center">
                    <div>
                      <span>
                        {payload().myPlayerInfo.name}
                        {props.action ? t("meLabel") : t("spectatingLabel")}
                      </span>
                      <span class="font-bold"> VS </span>
                      <span>{payload().oppPlayerInfo.name}</span>
                    </div>
                    <span class="group-data-[mobile]:hidden">，</span>
                    <span>
                      {payload().who === 0
                        ? t("youAreFirst")
                        : t("youAreSecond")}
                    </span>
                  </div>
                )}
              </Show>
            </div>
          </div>
          <button
            class="hidden group-data-[mobile]:peer-checked:inline-flex btn btn-outline-blue whitespace-normal text-center leading-tight min-h-10 px-4 py-2"
            onClick={() => {
              navigate(paths());
            }}
          >
            <i class="i-mdi-home" />
            {t("backHome")}
          </button>
        </div>
        <Show when={!loading()} fallback={loadingNotice()}>
          <Errored
            fallback={(err) => (
              <div class="mb-3 alert alert-outline-error">
                {t("roomLoadFailed", {
                  message: failed() ?? getErrorMessage(err()),
                })}
              </div>
            )}
          >
            <Loading fallback={loadingNotice()}>
              <Switch>
                <Match when={failed()}>
                  <div class="mb-3 alert alert-outline-error">
                    {t("roomLoadFailed", { message: failed() ?? "" })}
                  </div>
                </Match>
                <Match when={!initialized() && roomInfo().status === "waiting"}>
                  <div class="mb-3 alert alert-outline-info">
                    {t("waitingForOpponent")}
                  </div>
                </Match>
                <Match when={roomInfo().status === "finished"}>
                  <div class="mb-3 alert alert-outline-info">
                    {t("roomFinished")}
                    <button
                      class="btn btn-soft-info whitespace-normal text-center leading-tight min-h-10 px-4 py-2"
                      onClick={downloadGameLog}
                    >
                      {t("downloadLog")}
                    </button>
                  </div>
                </Match>
              </Switch>
            </Loading>
          </Errored>
        </Show>
        <Show when={initialized()}>
          {(payload) => (
            <div class="relative" ref={chessboardContainer}>
              <Chessboard
                rotation={mobile() ? 90 : 0}
                autoHeight={!mobile()}
                class={mobile() && "mobile-chessboard h-100dvh w-100dvw"}
                chessboardColor={status().chessboardColor ?? void 0}
                timer={myCountdown.timer() ?? oppCountdown.timer()}
                myPlayerInfo={getClientPlayerInfo(payload().myPlayerInfo)}
                oppPlayerInfo={getClientPlayerInfo(payload().oppPlayerInfo)}
                gameEndExtra={
                  <div class="flex justify-center gap-20 mt-10">
                    <div class="flex flex-col justify-start w-36 h-30">
                      <button
                        class="px-4 py-1 w-36 h-10 mt-20 font-bold font-size-4.5 text-yellow-800 bg-yellow-50 rounded-full border-yellow-800 b-2 active:bg-yellow-800 active:text-yellow-200 hover:shadow-[inset_0_0_16px_white] hover:border-white"
                        onClick={downloadGameLog}
                      >
                        {t("downloadLog")}
                      </button>
                      {/* <Show when={logtimer}>
                        <span class="text-white/60 text-3">{logtimer}后到期</span>
                      </Show> */}
                    </div>
                    <div class="flex flex-col justify-start w-36 h-30">
                      <button
                        class="px-4 py-1 w-36 h-10 mt-20 font-bold font-size-4.5 text-yellow-800 bg-yellow-50 rounded-full border-yellow-800 b-2 active:bg-yellow-800 active:text-yellow-200 hover:shadow-[inset_0_0_16px_white] hover:border-white"
                        onClick={() => {
                          navigate(paths());
                        }}
                      >
                        {t("backHome")}
                      </button>
                    </div>
                  </div>
                }
                spectatorMode={observerMode()}
              />
            </div>
          )}
        </Show>
      </div>
    </RoomLayout>
  );
}
