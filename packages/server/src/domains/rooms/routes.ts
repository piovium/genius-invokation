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

import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { type } from "arktype";
import { DomainError } from "../../infra/errors.ts";
import {
  apiFactory,
  parseInput,
  type Principal,
  rawJsonResponse,
  roomIdParam,
  typedJsonInput,
  validate,
} from "../../infra/http.ts";
import { asUserId, isGuestId } from "../../infra/ids.ts";
import type { AuthMiddleware } from "../auth.ts";
import type { RoomManager } from "./manager.ts";
import type { SseFrame } from "./player_session.ts";
import type { Room } from "./room.ts";
import {
  guestCreateRoomSchema,
  guestJoinRoomSchema,
  playerActionResponseSchema,
  type PlayerId,
  userCreateRoomSchema,
  userJoinRoomSchema,
} from "./types.ts";

export type RoomGameLog = ReturnType<Room["getStateLog"]>;
export type CreateRoomInput =
  | typeof userCreateRoomSchema.inferIn
  | typeof guestCreateRoomSchema.inferIn;
export type JoinRoomInput =
  | typeof userJoinRoomSchema.inferIn
  | typeof guestJoinRoomSchema.inferIn;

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
  openStream: (clientSignal: AbortSignal) => AsyncIterable<SseFrame>,
) {
  c.header("X-Accel-Buffering", "no");
  const response = streamSSE(c, async (stream) => {
    const clientAbort = new AbortController();
    stream.onAbort(() => {
      clientAbort.abort();
    });

    for await (const frame of openStream(clientAbort.signal)) {
      if (clientAbort.signal.aborted || stream.aborted) {
        break;
      }
      try {
        await stream.writeSSE(frame);
      } catch {
        break;
      }
    }
  });
  // Set after streamSSE() because Hono overwrites Cache-Control to plain "no-cache".
  c.header("Cache-Control", "no-cache, no-transform");
  response.headers.set("Cache-Control", "no-cache, no-transform");
  return response;
}

export function createRoomsRoutes(deps: {
  rooms: RoomManager;
  auth: AuthMiddleware;
}) {
  const { rooms, auth } = deps;

  return apiFactory
    .createApp()
    .get(
      "/",
      apiFactory.defineHandler((c) =>
        rooms.getAllRooms(c.var.principal?.kind !== "user"),
      ),
    )
    .post(
      "/",
      apiFactory
        .defineHandler({ json: typedJsonInput<CreateRoomInput>() })(
          async (c, { json }) =>
            c.var.principal?.kind === "user"
              ? rooms.createRoomFromUser(
                  c.var.principal.userId,
                  parseInput(userCreateRoomSchema, json),
                )
              : rooms.createRoomFromGuest(
                  parseInput(guestCreateRoomSchema, json),
                ),
        )
        .respondWith((c, result) => c.json(result, 201)),
    )
    .get(
      "/current",
      apiFactory
        .defineHandler((c) => {
          const playerId = principalToPlayerId(c.var.principal);
          return playerId === null ? null : rooms.currentRoom(playerId);
        })
        .respondWith((c, room) => c.json(room)),
    )
    .get(
      "/:roomId",
      apiFactory.defineHandler({ param: validate(roomParamSchema) })(
        (c, { param }) => {
          const room = rooms.getRoom(param.roomId);
          if (
            c.var.principal?.kind !== "user" &&
            !room.config.allowGuest &&
            !room.config.watchable
          ) {
            throw new DomainError(
              "unauthorized",
              "This room does not allow guests",
            );
          }
          return room;
        },
      ),
    )
    .get(
      "/:roomId/gameLog",
      apiFactory.defineHandler({ param: validate(roomParamSchema) })(
        auth.requirePlayer,
        (c, { param }) =>
          rawJsonResponse<RoomGameLog>(
            c,
            rooms.getRoomGameLogJson(c.var.playerId, param.roomId),
          ),
      ),
    )
    .delete(
      "/:roomId",
      apiFactory.defineHandler({ param: validate(roomParamSchema) })(
        auth.requirePlayer,
        (c, { param }) => {
          rooms.deleteRoom(c.var.playerId, param.roomId);
          return c.body(null, 200);
        },
      ),
    )
    .post(
      "/:roomId/players",
      apiFactory.defineHandler({
        param: validate(roomParamSchema),
        json: typedJsonInput<JoinRoomInput>(),
      })(async (c, { param: { roomId }, json }) => {
        if (c.var.principal?.kind === "user") {
          const dto = parseInput(userJoinRoomSchema, json);
          await rooms.joinRoomFromUser(
            c.var.principal.userId,
            roomId,
            dto.deckId,
          );
          return c.json(null, 201);
        }
        return c.json(
          await rooms.joinRoomFromGuest(
            roomId,
            parseInput(guestJoinRoomSchema, json),
          ),
          201,
        );
      }),
    )
    .get(
      "/:roomId/players/:targetPlayerId/notification",
      apiFactory.defineHandler({ param: validate(playerParamSchema) })(
        (c, { param: { roomId, targetPlayerId } }) =>
          streamRoomNotification(
            c,
            rooms.prepareNotification(
              roomId,
              principalToPlayerId(c.var.principal),
              targetPlayerId,
            ),
          ),
      ),
    )
    .post(
      "/:roomId/players/:targetPlayerId/actionResponse",
      apiFactory
        .defineHandler({
          param: validate(playerParamSchema),
          json: validate(playerActionResponseSchema),
        })(auth.requirePlayer, (c, { param: { roomId, targetPlayerId }, json }) => {
          if (c.var.playerId !== targetPlayerId) {
            throw new DomainError(
              "unauthorized",
              "You can only post your own action responses",
            );
          }
          rooms.receivePlayerResponse(roomId, c.var.playerId, json);
          return { message: "response received" };
        })
        .respondWith((c, result) => c.json(result, 201)),
    )
    .post(
      "/:roomId/players/:targetPlayerId/giveUp",
      apiFactory
        .defineHandler({ param: validate(playerParamSchema) })(
          auth.requirePlayer,
          (c, { param: { roomId, targetPlayerId } }) => {
            if (c.var.playerId !== targetPlayerId) {
              throw new DomainError(
                "unauthorized",
                "You can only give up your own game",
              );
            }
            rooms.receivePlayerGiveUp(roomId, c.var.playerId);
            return { message: "given up" };
          },
        )
        .respondWith((c, result) => c.json(result, 201)),
    );
}
