import console from "node:console";
import { randomInt } from "node:crypto";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import {
  ActionValidity,
  base64Decode,
  base64Encode,
  dispatchRpc,
  Notification,
  type PbPlayerState,
  RpcRequest,
  RpcResponse,
} from "@gi-tcg/typings";
import type { BotsService } from "../../src/services/bots.ts";
import type { SSEPayload } from "../../src/services/rooms.ts";

const {
  BOT_ID,
  BOT_API_KEY,
  BOT_API_URL = "http://localhost:3000/api",
} = process.env;
if (!BOT_ID || !BOT_API_KEY) {
  throw new Error("Set BOT_ID and BOT_API_KEY before running pnpm bot:random");
}
const api = BOT_API_URL.replace(/\/$/, "");
const bot = `${api}/bots/${BOT_ID}`;
const authorization = `Bearer ${BOT_API_KEY}`;

function pick<T>(items: readonly T[]) {
  return items[randomInt(items.length)]!;
}

function randomStrategy(player: PbPlayerState) {
  return dispatchRpc({
    switchHands: async () => ({
      removedHandIds: player.handCard
        .filter(() => Math.random() < 0.5)
        .map((card) => card.id),
    }),
    rerollDice: async () => ({
      diceToReroll: player.dice.filter(() => Math.random() < 0.5),
    }),
    chooseActive: async ({ candidateIds }) => ({
      activeCharacterId: pick(candidateIds),
    }),
    selectCard: async ({ candidateDefinitionIds }) => ({
      selectedDefinitionId: pick(candidateDefinitionIds),
    }),
    selectOption: async ({ options }) => ({
      selectedIndex: randomInt(options.length),
    }),
    action: async ({ action }) => {
      const [chosenActionIndex, choice] = pick(
        [...action.entries()].filter(
          ([, choice]) => choice.validity === ActionValidity.VALID,
        ),
      );
      return { chosenActionIndex, usedDice: choice.autoSelectedDice };
    },
  });
}

async function request(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status} ${await response.text()}`);
  }
  return response;
}

type PollResult = Awaited<ReturnType<BotsService["poll"]>>;

async function play({ id, roomId }: PollResult["invitations"][number]) {
  const accepted = await request(`${bot}/invitations/${id}/accept`, {
    method: "POST",
    headers: { authorization },
  });
  const { playerId, accessToken } = (await accepted.json()) as {
    playerId: string;
    accessToken: string;
  };
  const player = `${api}/rooms/${roomId}/players/${playerId}`;
  const headers = { authorization: `Bearer ${accessToken}` };
  console.log(`Joined room ${roomId} as ${playerId}`);
  const stream = await request(`${player}/notification`, { headers });
  await using input = Readable.fromWeb(stream.body!);
  using lines = createInterface({ input });
  let who: 0 | 1;
  let state: PbPlayerState;
  // The room endpoint writes each SSE payload as a single JSON data line.
  for await (const line of lines) {
    if (!line.startsWith("data:")) {
      continue;
    }
    const event: SSEPayload = JSON.parse(line.slice(5));
    if (event.type === "initialized") {
      who = event.who;
    } else if (event.type === "notification") {
      state = Notification.decode(base64Decode(event.data)).state!.player[
        who!
      ]!;
    } else if (event.type === "error") {
      throw new Error(event.message);
    } else if (event.type === "rpc" && event.data) {
      const rpc = RpcRequest.decode(base64Decode(event.data.request));
      const decision = await randomStrategy(state!)(rpc);
      const result = await request(`${player}/actionResponse`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          id: event.data.id,
          response: base64Encode(RpcResponse.encode(decision).finish()),
        }),
      });
      await result.body?.cancel();
    }
  }
  console.log(`Room ${roomId} finished`);
}

const profilesResponse = await request(`${api}/profiles`);
const { profiles } = (await profilesResponse.json()) as {
  profiles: { id: string }[];
};
const config = {
  profileIds: profiles.map(({ id }) => id),
  variants: [{ id: "random", name: "随机策略" }],
  presetDecks: [],
  acceptCustomDeck: true,
};
const active = new Set<string>();
let configHash: string | undefined;
console.log(`Bot ${BOT_ID} polling ${api}`);
while (true) {
  const response = await fetch(`${bot}/poll`, {
    method: "POST",
    headers: { authorization, "Content-Type": "application/json" },
    body: JSON.stringify({
      assignable: true,
      ...(configHash ? { configHash } : { config }),
    }),
    signal: AbortSignal.timeout(30_000),
  }).catch(console.error);
  if (response && response.status === 409) {
    await response.body?.cancel();
    configHash = undefined;
    continue;
  }
  if (!response || !response.ok) {
    if (response) {
      console.error(response.status, await response.text());
    }
    await sleep(2000);
    continue;
  }
  const result = (await response.json()) as PollResult;
  configHash = result.configHash;
  for (const invitation of result.invitations) {
    if (active.has(invitation.id)) {
      continue;
    }
    active.add(invitation.id);
    void play(invitation)
      .catch(console.error)
      .finally(() => active.delete(invitation.id));
  }
}
