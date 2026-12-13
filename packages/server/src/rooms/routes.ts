// Copyright (C) 2024-2025 Guyutongxue
// Copyright (C) 2026 Piovium Labs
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

import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { findUserById, type Auth } from "../auth.ts";
import type { Database } from "../db/client.ts";
import { deckSchema, getUserDeck } from "../decks/routes.ts";
import {
  createGuestId,
  httpError,
  intParam,
  isGuestId,
  parseSchema,
  unicodeLength,
  validate,
} from "../http.ts";
import type { RoomManager } from "./manager.ts";
import type { PlayerInfo, SSEPayload } from "./types.ts";

// Keepalive ping interval (10 seconds to prevent proxy/gateway timeout)
const PING_INTERVAL_MS = 10_000;
const MAX_SSE_QUEUE = 64;

const createRoomSchema = z.object({
  hostFirst: z.boolean().optional(),
  profileId: z.string().optional(),
  initTotalActionTime: z.number().min(0).max(300).optional(),
  rerollTime: z.number().min(25).max(300).optional(),
  roundTotalActionTime: z.number().min(0).max(300).optional(),
  actionTime: z.number().min(25).max(300).optional(),
  randomSeed: z.number().min(0).max(2147483546).optional(),
  watchable: z.boolean().optional(),
  private: z.boolean().optional(),
  allowGuest: z.boolean().optional(),
});

const userCreateRoomSchema = createRoomSchema.extend({
  hostDeckId: z.number().int(),
});

const guestJoinRoomSchema = z.object({
  name: unicodeLength(1, 64),
  deck: deckSchema,
  avatarUrl: unicodeLength(1, 256).nullable().optional(),
});

const guestCreateRoomSchema = createRoomSchema.extend(
  guestJoinRoomSchema.shape,
);

const userJoinRoomSchema = z.object({
  deckId: z.number().int(),
});

const playerActionResponseSchema = z.object({
  id: z.number().int(),
  response: z.base64(),
});

const playerIdParam = z.string().transform((value, ctx) => {
  if (value.trim() === "") {
    ctx.addIssue({
      code: "custom",
      message: "Expected a non-empty playerId",
    });
    return z.NEVER;
  }
  const number = Number(value);
  if (Number.isInteger(number)) {
    return number;
  }
  if (isGuestId(value)) {
    return value;
  }
  ctx.addIssue({
    code: "custom",
    message: `Expected a valid playerId, got ${value}`,
  });
  return z.NEVER;
});

const roomParamSchema = z.object({ roomId: intParam });
const playerParamSchema = roomParamSchema.extend({
  targetPlayerId: playerIdParam,
});

export function createRoomsRoutes(deps: {
  db: Database;
  getUserApiUrl: string;
  auth: Auth;
  rooms: RoomManager;
}) {
  return new Hono()
    .get("/", async (c) => {
      const userId = await deps.auth.getUserId(c);
      return c.json(deps.rooms.getAllRooms(userId === null));
    })
    .post("/", validate("json", z.unknown()), async (c) => {
      const payload = c.req.valid("json");
      const userId = await deps.auth.getUserId(c);
      if (userId !== null) {
        const dto = parseSchema(userCreateRoomSchema, payload);
        const player = await resolveUserPlayer(
          deps.db,
          deps.getUserApiUrl,
          userId,
          dto.hostDeckId,
        );
        return c.json({ room: await deps.rooms.createRoom(player, dto) }, 201);
      }
      const dto = parseSchema(guestCreateRoomSchema, payload);
      const playerId = createGuestId();
      const room = await deps.rooms.createRoom(
        {
          isGuest: true,
          id: playerId,
          name: dto.name,
          deck: dto.deck,
          avatarUrl: dto.avatarUrl,
        },
        dto,
      );
      return c.json(
        {
          accessToken: await deps.auth.signGuest(playerId),
          playerId,
          room,
        },
        201,
      );
    })
    .get("/current", async (c) => {
      const playerId = await deps.auth.getUserOrGuestId(c);
      return c.json(
        playerId === null ? null : deps.rooms.currentRoom(playerId),
      );
    })
    .get("/:roomId", validate("param", roomParamSchema), async (c) => {
      const userId = await deps.auth.getUserId(c);
      const room = deps.rooms.getRoom(c.req.valid("param").roomId);
      if (userId === null && !room.config.allowGuest) {
        throw httpError(401, "This room does not allow guests");
      }
      return c.json(room);
    })
    .get("/:roomId/gameLog", validate("param", roomParamSchema), async (c) => {
      const playerId = await deps.auth.getUserOrGuestId(c);
      if (playerId === null) {
        throw httpError(401);
      }
      return c.body(
        deps.rooms.getRoomGameLog(playerId, c.req.valid("param").roomId),
        200,
        { "Content-Type": "application/json" },
      );
    })
    .delete("/:roomId", validate("param", roomParamSchema), async (c) => {
      const playerId = await deps.auth.getUserOrGuestId(c);
      if (playerId === null) {
        throw httpError(401);
      }
      deps.rooms.deleteRoom(playerId, c.req.valid("param").roomId);
      return c.body(null, 200);
    })
    .post(
      "/:roomId/players",
      validate("param", roomParamSchema),
      validate("json", z.unknown()),
      async (c) => {
        const { roomId } = c.req.valid("param");
        const payload = c.req.valid("json");
        const userId = await deps.auth.getUserId(c);
        if (userId !== null) {
          const dto = parseSchema(userJoinRoomSchema, payload);
          const player = await resolveUserPlayer(
            deps.db,
            deps.getUserApiUrl,
            userId,
            dto.deckId,
          );
          await deps.rooms.joinRoom(player, roomId);
          return c.body(null, 201);
        }
        const dto = parseSchema(guestJoinRoomSchema, payload);
        const playerId = createGuestId();
        await deps.rooms.joinRoom(
          {
            isGuest: true,
            id: playerId,
            name: dto.name,
            deck: dto.deck,
            avatarUrl: dto.avatarUrl,
          },
          roomId,
        );
        return c.json(
          {
            accessToken: await deps.auth.signGuest(playerId),
            playerId,
          },
          201,
        );
      },
    )
    .get(
      "/:roomId/players/:targetPlayerId/notification",
      validate("param", playerParamSchema),
      async (c) => {
        const { roomId, targetPlayerId } = c.req.valid("param");
        const playerId = await deps.auth.getUserOrGuestId(c);
        const session = deps.rooms.watchPlayer(
          roomId,
          playerId,
          targetPlayerId,
        );
        return streamNotification(c, session.subscribe, session.onDisconnect);
      },
    )
    .post(
      "/:roomId/players/:targetPlayerId/actionResponse",
      validate("param", playerParamSchema),
      validate("json", playerActionResponseSchema),
      async (c) => {
        const playerId = await deps.auth.getUserOrGuestId(c);
        const { roomId, targetPlayerId } = c.req.valid("param");
        if (playerId !== targetPlayerId) {
          throw httpError(401, "You can only post your own action responses");
        }
        const { id, response } = c.req.valid("json");
        deps.rooms.receivePlayerResponse(roomId, playerId, id, response);
        return c.json({ message: "response received" }, 201);
      },
    )
    .post(
      "/:roomId/players/:targetPlayerId/giveUp",
      validate("param", playerParamSchema),
      async (c) => {
        const playerId = await deps.auth.getUserOrGuestId(c);
        const { roomId, targetPlayerId } = c.req.valid("param");
        if (playerId !== targetPlayerId) {
          throw httpError(401, "You can only give up your own game");
        }
        deps.rooms.receivePlayerGiveUp(roomId, playerId);
        return c.json({ message: "given up" }, 201);
      },
    );
}

async function resolveUserPlayer(
  db: Database,
  getUserApiUrl: string,
  userId: number,
  deckId: number,
): Promise<PlayerInfo> {
  const user = await findUserById(db, getUserApiUrl, userId);
  if (user === null) {
    throw httpError(404, `User ${userId} not found`);
  }
  const deck = await getUserDeck(db, userId, deckId);
  if (deck === null) {
    throw httpError(404, `Deck ${deckId} not found`);
  }
  return {
    isGuest: false,
    id: userId,
    name: user.name ?? user.login,
    deck,
  };
}

function streamNotification(
  c: Context,
  subscribe: (
    onEvent: (event: SSEPayload) => void,
    onComplete: () => void,
  ) => () => void,
  onDisconnect: () => void,
) {
  c.header("X-Accel-Buffering", "no");
  return streamSSE(c, async (stream) => {
    const finished = Promise.withResolvers<void>();
    let pending = Promise.resolve();
    let queued = 0;
    let stopped = false;
    let id = 0;

    const enqueue = (data: SSEPayload) => {
      if (stopped) {
        return;
      }
      // 防止僵尸慢连接在背压下无限堆积待发送事件
      if (queued >= MAX_SSE_QUEUE) {
        stopped = true;
        finished.resolve();
        return;
      }
      queued++;
      pending = pending
        .then(async () => {
          if (!stopped) {
            await stream.writeSSE({
              data: JSON.stringify(data),
              id: String(++id),
            });
          }
        })
        .catch((error) => {
          stopped = true;
          finished.reject(error);
        })
        .finally(() => {
          queued--;
        });
    };

    const pingTimer = setInterval(
      () => enqueue({ type: "ping" }),
      PING_INTERVAL_MS,
    );
    let unsubscribe = () => {};

    stream.onAbort(() => {
      stopped = true;
      finished.resolve();
    });

    try {
      if (stream.aborted) {
        return;
      }
      unsubscribe = subscribe(enqueue, () => {
        void pending.then(() => finished.resolve());
      });
      await finished.promise;
    } finally {
      stopped = true;
      clearInterval(pingTimer);
      unsubscribe();
      onDisconnect();
    }
  });
}
