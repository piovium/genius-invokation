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
import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "../errors.ts";
import { streamSSE } from "hono/streaming";
import { type } from "arktype";
import { type Observable, Subscription } from "rxjs";
import type { SSEPayload } from "../services/rooms.ts";
import {
  UserCreateRoomDto,
  GuestCreateRoomDto,
  UserJoinRoomDto,
  GuestJoinRoomDto,
  PlayerActionResponseDto,
} from "../dto.ts";
import { matchesPlayerId } from "../player.ts";
import { IntParam, sValidator, validate } from "./validation.ts";
import { CF_TURNSTILE_ORIGIN } from "../constant.ts";

const PlayerIdParam = type("string").pipe((value, ctx) => {
  if (value.trim() === "") {
    return ctx.error("a non-empty playerId");
  }
  const number = Number(value);
  if (Number.isInteger(number)) {
    return number;
  } else if (matchesPlayerId(value, "guest") || matchesPlayerId(value, "bot")) {
    return value;
  } else {
    return ctx.error({ expected: "a valid playerId", actual: value });
  }
});

const RoomParam = type({ roomId: IntParam });
const PlayerParam = RoomParam.merge({ targetPlayerId: PlayerIdParam });

const TurnstileSuccess = type({ success: "true" });

async function verifyGuest(token?: string) {
  const secret = process.env.CF_TURNSTILE_SECRET_KEY;
  if (!secret) {
    throw new ServiceUnavailableException("Incomplete Turnstile configuration");
  }
  if (!token) {
    throw new ForbiddenException("Turnstile verification required");
  }
  const result = await fetch(
    `${CF_TURNSTILE_ORIGIN}/turnstile/v0/siteverify`,
    {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(10000),
    },
  )
    .then((response) => response.ok && response.json())
    .catch(() => null);
  if (!result) {
    throw new ServiceUnavailableException("Turnstile unavailable");
  }
  if (!TurnstileSuccess.allows(result)) {
    throw new ForbiddenException("Turnstile verification failed");
  }
}

function streamNotification(
  c: Context,
  source: Observable<{ data: SSEPayload }>,
) {
  c.header("X-Accel-Buffering", "no");
  return streamSSE(c, async (stream) => {
    const finished = Promise.withResolvers<void>();
    const subscription = new Subscription();
    let pending = Promise.resolve();
    let stopped = false;
    let id = 0;
    stream.onAbort(() => {
      stopped = true;
      subscription.unsubscribe();
      finished.resolve();
    });
    try {
      if (stream.aborted) {
        return;
      }
      subscription.add(
        source.subscribe({
          next: ({ data }) => {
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
                subscription.unsubscribe();
                finished.reject(error);
              });
          },
          error: (error) => {
            subscription.unsubscribe();
            void pending.then(() => finished.reject(error));
          },
          complete: () => {
            subscription.unsubscribe();
            void pending.then(() => finished.resolve());
          },
        }),
      );
      await finished.promise;
    } finally {
      stopped = true;
      subscription.unsubscribe();
    }
  });
}

export const roomsRoutes = new Hono()
  .get("/", async (c) => {
    const { auth, rooms } = c.var;
    const userId = await auth.getUserId(c);
    return c.json(rooms.getAllRooms(userId === null));
  })
  .post("/", sValidator("json", type.unknown), async (c) => {
    const { auth, rooms } = c.var;
    const payload = c.req.valid("json");
    const userId = await auth.getUserId(c);
    if (userId !== null) {
      const dto = await validate(UserCreateRoomDto, payload);
      return c.json(await rooms.createRoomFromUser(userId, dto), 201);
    } else {
      const { turnstileToken, ...dto } = await validate(
        GuestCreateRoomDto,
        payload,
      );
      await verifyGuest(turnstileToken);
      const { playerId, room } = await rooms.createRoomFromGuest(dto);
      return c.json(
        {
          accessToken: await auth.signGuest(playerId),
          playerId,
          room,
        },
        201,
      );
    }
  })
  .get("/current", async (c) => {
    const { auth, rooms } = c.var;
    const player = await auth.getPlayerId(c);
    return c.json(player === null ? null : rooms.currentRoom(player.id));
  })
  .get("/:roomId", sValidator("param", RoomParam), async (c) => {
    const { auth, rooms } = c.var;
    const player = await auth.getPlayerId(c);
    const room = rooms.getRoom(c.req.valid("param").roomId, player?.id ?? null);
    if (player?.kind !== "user" && !room.config.allowGuest) {
      throw new UnauthorizedException("This room does not allow guests");
    }
    return c.json(room);
  })
  .get("/:roomId/gameLog", sValidator("param", RoomParam), async (c) => {
    const { auth, rooms } = c.var;
    const player = await auth.getPlayerId(c);
    if (player === null) {
      throw new UnauthorizedException();
    }
    return c.json(rooms.getRoomGameLog(player.id, c.req.valid("param").roomId));
  })
  .delete("/:roomId", sValidator("param", RoomParam), async (c) => {
    const { auth, rooms } = c.var;
    const player = await auth.getPlayerId(c);
    if (player === null) {
      throw new UnauthorizedException();
    }
    rooms.deleteRoom(player.id, c.req.valid("param").roomId);
    return c.body(null, 200);
  })
  .post(
    "/:roomId/players",
    sValidator("param", RoomParam),
    sValidator("json", type.unknown),
    async (c) => {
      const { auth, rooms } = c.var;
      const { roomId } = c.req.valid("param");
      const payload = c.req.valid("json");
      const userId = await auth.getUserId(c);
      if (userId !== null) {
        const dto = await validate(UserJoinRoomDto, payload);
        await rooms.joinRoomFromUser(userId, roomId, dto.deckId);
        return c.body(null, 201);
      } else {
        const { turnstileToken, ...dto } = await validate(
          GuestJoinRoomDto,
          payload,
        );
        await verifyGuest(turnstileToken);
        const { playerId } = await rooms.joinRoomFromGuest(roomId, dto);
        return c.json(
          {
            accessToken: await auth.signGuest(playerId),
            playerId,
          },
          201,
        );
      }
    },
  )
  .get(
    "/:roomId/players/:targetPlayerId/notification",
    sValidator("param", PlayerParam),
    async (c) => {
      const { auth, rooms } = c.var;
      const { roomId, targetPlayerId } = c.req.valid("param");
      const player = await auth.getPlayerId(c);
      // 防一下 bot 通过多开另一个 player 身份获取对面信息的作弊行为
      if (player?.kind === "bot" && player.id !== targetPlayerId) {
        throw new UnauthorizedException(
          "Bots can only subscribe to their own notifications",
        );
      }
      const source = rooms.playerNotification(
        roomId,
        player?.id ?? null,
        targetPlayerId,
      );
      return streamNotification(c, source);
    },
  )
  .post(
    "/:roomId/players/:targetPlayerId/actionResponse",
    sValidator("param", PlayerParam),
    sValidator("json", PlayerActionResponseDto),
    async (c) => {
      const { auth, rooms } = c.var;
      const { roomId, targetPlayerId } = c.req.valid("param");
      const player = await auth.getPlayerId(c);
      if (player?.id !== targetPlayerId) {
        throw new UnauthorizedException(
          "You can only post your own action responses",
        );
      }
      rooms.receivePlayerResponse(roomId, player.id, c.req.valid("json"));
      return c.json({ message: "response received" }, 201);
    },
  )
  .post(
    "/:roomId/players/:targetPlayerId/giveUp",
    sValidator("param", PlayerParam),
    async (c) => {
      const { auth, rooms } = c.var;
      const { roomId, targetPlayerId } = c.req.valid("param");
      const player = await auth.getPlayerId(c);
      if (player?.id !== targetPlayerId) {
        throw new UnauthorizedException("You can only give up your own game");
      }
      rooms.receivePlayerGiveUp(roomId, player.id);
      return c.json({ message: "given up" }, 201);
    },
  );
