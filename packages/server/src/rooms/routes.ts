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

import { sValidator } from "@hono/standard-validator";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { type } from "arktype";
import type { AuthMiddleware } from "../auth.ts";
import { DomainError } from "../errors.ts";
import {
  type AppEnv,
  parseJsonBody,
  type Principal,
  roomIdParam,
  validationHook,
} from "../http.ts";
import { asUserId, isGuestId } from "../ids.ts";
import type { RoomManager } from "./manager.ts";
import {
  guestCreateRoomSchema,
  guestJoinRoomSchema,
  playerActionResponseSchema,
  type PlayerId,
  userCreateRoomSchema,
  userJoinRoomSchema,
} from "./types.ts";

const playerIdParam = type.string.pipe((value, ctx) => {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return ctx.error({ message: "Expected a non-empty playerId" });
  }
  if (/^-?\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed)) {
      return asUserId(parsed);
    }
  }
  if (isGuestId(trimmed)) {
    return trimmed;
  }
  return ctx.error({ message: `Expected a valid playerId, got ${trimmed}` });
});

const roomParamSchema = type({ roomId: roomIdParam });
const playerParamSchema = roomParamSchema.merge({
  targetPlayerId: playerIdParam,
});

function principalToPlayerId(principal: Principal | null): PlayerId | null {
  if (!principal) {
    return null;
  }
  return principal.kind === "user" ? principal.userId : principal.guestId;
}

function streamRoomNotification(
  c: Context,
  openStream: (clientSignal: AbortSignal) => AsyncIterable<string>,
) {
  c.header("X-Accel-Buffering", "no");
  c.header("Cache-Control", "no-cache, no-transform");
  return streamSSE(c, async (stream) => {
    const clientAbort = new AbortController();
    stream.onAbort(() => {
      clientAbort.abort();
    });

    let nextEventId = 0;
    for await (const frame of openStream(clientAbort.signal)) {
      if (clientAbort.signal.aborted || stream.aborted) {
        break;
      }
      try {
        await stream.writeSSE({
          data: frame,
          id: String(++nextEventId),
        });
      } catch {
        break;
      }
    }
  });
}

export function createRoomsRoutes(deps: {
  rooms: RoomManager;
  auth: AuthMiddleware;
}) {
  const { rooms, auth } = deps;

  return new Hono<AppEnv>()
    .get("/", (c) => c.json(rooms.getAllRooms(c.var.principal?.kind !== "user")))
    .post("/", sValidator("json", type.unknown, validationHook), async (c) => {
      const payload = c.req.valid("json");
      if (c.var.principal?.kind === "user") {
        const dto = parseJsonBody(userCreateRoomSchema, payload);
        return c.json(
          await rooms.createRoomFromUser(c.var.principal.userId, dto),
          201,
        );
      }
      const dto = parseJsonBody(guestCreateRoomSchema, payload);
      return c.json(await rooms.createRoomFromGuest(dto), 201);
    })
    .get("/current", (c) => {
      const playerId = principalToPlayerId(c.var.principal);
      return c.json(playerId === null ? null : rooms.currentRoom(playerId));
    })
    .get(
      "/:roomId",
      sValidator("param", roomParamSchema, validationHook),
      (c) => {
        const room = rooms.getRoom(c.req.valid("param").roomId);
        if (c.var.principal?.kind !== "user" && !room.config.allowGuest) {
          throw new DomainError(
            "unauthorized",
            "This room does not allow guests",
          );
        }
        return c.json(room);
      },
    )
    .get(
      "/:roomId/gameLog",
      auth.requirePlayer,
      sValidator("param", roomParamSchema, validationHook),
      (c) => {
        c.header("Content-Type", "application/json; charset=UTF-8");
        return c.body(
          rooms.getRoomGameLogJson(c.var.playerId, c.req.valid("param").roomId),
        );
      },
    )
    .delete(
      "/:roomId",
      auth.requirePlayer,
      sValidator("param", roomParamSchema, validationHook),
      (c) => {
        rooms.deleteRoom(c.var.playerId, c.req.valid("param").roomId);
        return c.body(null, 200);
      },
    )
    .post(
      "/:roomId/players",
      sValidator("param", roomParamSchema, validationHook),
      sValidator("json", type.unknown, validationHook),
      async (c) => {
        const { roomId } = c.req.valid("param");
        const payload = c.req.valid("json");
        if (c.var.principal?.kind === "user") {
          const dto = parseJsonBody(userJoinRoomSchema, payload);
          await rooms.joinRoomFromUser(
            c.var.principal.userId,
            roomId,
            dto.deckId,
          );
          return c.body(null, 201);
        }
        const dto = parseJsonBody(guestJoinRoomSchema, payload);
        return c.json(await rooms.joinRoomFromGuest(roomId, dto), 201);
      },
    )
    .get(
      "/:roomId/players/:targetPlayerId/notification",
      sValidator("param", playerParamSchema, validationHook),
      (c) => {
        const { roomId, targetPlayerId } = c.req.valid("param");
        const openStream = rooms.prepareNotification(
          roomId,
          principalToPlayerId(c.var.principal),
          targetPlayerId,
        );
        return streamRoomNotification(c, openStream);
      },
    )
    .post(
      "/:roomId/players/:targetPlayerId/actionResponse",
      auth.requirePlayer,
      sValidator("param", playerParamSchema, validationHook),
      sValidator("json", playerActionResponseSchema, validationHook),
      (c) => {
        const { roomId, targetPlayerId } = c.req.valid("param");
        if (c.var.playerId !== targetPlayerId) {
          throw new DomainError(
            "unauthorized",
            "You can only post your own action responses",
          );
        }
        rooms.receivePlayerResponse(roomId, c.var.playerId, c.req.valid("json"));
        return c.json({ message: "response received" }, 201);
      },
    )
    .post(
      "/:roomId/players/:targetPlayerId/giveUp",
      auth.requirePlayer,
      sValidator("param", playerParamSchema, validationHook),
      (c) => {
        const { roomId, targetPlayerId } = c.req.valid("param");
        if (c.var.playerId !== targetPlayerId) {
          throw new DomainError(
            "unauthorized",
            "You can only give up your own game",
          );
        }
        rooms.receivePlayerGiveUp(roomId, c.var.playerId);
        return c.json({ message: "given up" }, 201);
      },
    );
}
