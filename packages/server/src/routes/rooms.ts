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

import { Hono, type Context } from "hono";
import { UnauthorizedException } from "../errors";
import { streamSSE } from "hono/streaming";
import { type } from "arktype";
import { type Observable, Subscription } from "rxjs";
import type { Services } from "../services/index";
import type { SSEPayload } from "../services/rooms";
import {
  UserCreateRoomDto,
  GuestCreateRoomDto,
  UserJoinRoomDto,
  GuestJoinRoomDto,
  PlayerActionResponseDto,
} from "../dto";
import { isGuestId } from "../guest";
import { IntParam, sValidator, validate } from "./validation";
import type { Session } from "./session";

const PlayerIdParam = type("string").pipe((value, ctx) => {
  if (value.trim() === "") {
    return ctx.error("a non-empty playerId");
  }
  const number = Number(value);
  if (Number.isInteger(number)) {
    return number;
  } else if (isGuestId(value)) {
    return value;
  } else {
    return ctx.error({ expected: "a valid playerId", actual: value });
  }
});

const RoomParam = type({ roomId: IntParam });
const PlayerParam = RoomParam.merge({ targetPlayerId: PlayerIdParam });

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

export function createRoomsRoutes(
  { rooms, auth }: Pick<Services, "rooms" | "auth">,
  session: Session,
) {
  return new Hono()
    .get("/", async (c) => {
      const userId = await session.getUserId(c);
      return c.json(rooms.getAllRooms(userId === null));
    })
    .post("/", sValidator("json", type.unknown), async (c) => {
      const payload = c.req.valid("json");
      const userId = await session.getUserId(c);
      if (userId !== null) {
        const dto = validate(UserCreateRoomDto, payload);
        return c.json(await rooms.createRoomFromUser(userId, dto), 201);
      } else {
        const dto = validate(GuestCreateRoomDto, payload);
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
      const playerId = await session.getUserOrGuestId(c);
      return c.json(playerId === null ? null : rooms.currentRoom(playerId));
    })
    .get("/:roomId", sValidator("param", RoomParam), async (c) => {
      const userId = await session.getUserId(c);
      const room = rooms.getRoom(c.req.valid("param").roomId);
      if (userId === null && !room.config.allowGuest) {
        throw new UnauthorizedException("This room does not allow guests");
      }
      return c.json(room);
    })
    .get("/:roomId/gameLog", sValidator("param", RoomParam), async (c) => {
      const playerId = await session.getUserOrGuestId(c);
      if (playerId === null) {
        throw new UnauthorizedException();
      }
      return c.json(
        rooms.getRoomGameLog(playerId, c.req.valid("param").roomId),
      );
    })
    .delete("/:roomId", sValidator("param", RoomParam), async (c) => {
      const playerId = await session.getUserOrGuestId(c);
      if (playerId === null) {
        throw new UnauthorizedException();
      }
      rooms.deleteRoom(playerId, c.req.valid("param").roomId);
      return c.body(null, 200);
    })
    .post(
      "/:roomId/players",
      sValidator("param", RoomParam),
      sValidator("json", type.unknown),
      async (c) => {
        const { roomId } = c.req.valid("param");
        const payload = c.req.valid("json");
        const userId = await session.getUserId(c);
        if (userId !== null) {
          const dto = validate(UserJoinRoomDto, payload);
          await rooms.joinRoomFromUser(userId, roomId, dto.deckId);
          return c.body(null, 201);
        } else {
          const dto = validate(GuestJoinRoomDto, payload);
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
        const { roomId, targetPlayerId } = c.req.valid("param");
        const playerId = await session.getUserOrGuestId(c);
        const source = rooms.playerNotification(
          roomId,
          playerId,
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
        const playerId = await session.getUserOrGuestId(c);
        const { roomId, targetPlayerId } = c.req.valid("param");
        if (playerId !== targetPlayerId) {
          throw new UnauthorizedException(
            "You can only post your own action responses",
          );
        }
        rooms.receivePlayerResponse(roomId, playerId, c.req.valid("json"));
        return c.json({ message: "response received" }, 201);
      },
    )
    .post(
      "/:roomId/players/:targetPlayerId/giveUp",
      sValidator("param", PlayerParam),
      async (c) => {
        const playerId = await session.getUserOrGuestId(c);
        const { roomId, targetPlayerId } = c.req.valid("param");
        if (playerId !== targetPlayerId) {
          throw new UnauthorizedException("You can only give up your own game");
        }
        rooms.receivePlayerGiveUp(roomId, playerId);
        return c.json({ message: "given up" }, 201);
      },
    );
}
