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
import { z } from "zod";
import type { AuthMiddleware } from "../auth";
import { deckSchema } from "../decks";
import { DomainError } from "../errors";
import {
  type AppEnv,
  deckIdParam,
  parseJsonBody,
  type Principal,
  roomIdParam,
  unicodeLength,
  validationHook,
} from "../http";
import { asDeckId, asUserId, isGuestId } from "../ids";
import type { RoomManager } from "./manager";
import type { PlayerId, SSEPayload } from "./types";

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
  hostDeckId: z.number().int().transform(asDeckId),
});

const guestJoinRoomSchema = z.object({
  name: unicodeLength(1, 64),
  deck: deckSchema,
  avatarUrl: unicodeLength(1, 256).nullable().optional(),
});

const guestCreateRoomSchema = createRoomSchema.extend(guestJoinRoomSchema.shape);

const userJoinRoomSchema = z.object({
  deckId: z.number().int().transform(asDeckId),
});

const playerActionResponseSchema = z.object({
  id: z.number().int(),
  response: z.base64(),
});

const playerIdParam = z
  .string()
  .trim()
  .min(1, "Expected a non-empty playerId")
  .transform((value, ctx): PlayerId => {
    if (/^-?\d+$/.test(value)) {
      const parsed = Number(value);
      if (Number.isSafeInteger(parsed)) {
        return asUserId(parsed);
      }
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

const roomParamSchema = z.object({ roomId: roomIdParam });
const playerParamSchema = roomParamSchema.extend({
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
  openStream: (clientSignal: AbortSignal) => AsyncIterable<SSEPayload>,
) {
  c.header("X-Accel-Buffering", "no");
  return streamSSE(c, async (stream) => {
    const clientAbort = new AbortController();
    stream.onAbort(() => {
      clientAbort.abort();
    });

    let nextEventId = 0;
    for await (const payload of openStream(clientAbort.signal)) {
      if (clientAbort.signal.aborted || stream.aborted) {
        break;
      }
      await stream.writeSSE({
        data: JSON.stringify(payload),
        id: String(++nextEventId),
      });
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
    .post("/", sValidator("json", z.unknown(), validationHook), async (c) => {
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
      (c) =>
        c.json(
          rooms.getRoomGameLog(c.var.playerId, c.req.valid("param").roomId),
        ),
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
      sValidator("json", z.unknown(), validationHook),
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
