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

import { type } from "arktype";
import { Hono } from "hono";
import {
  CreateBotDto,
  PollBotDto,
  QueryBotsDto,
  UpdateBotDto,
} from "../dto.ts";
import { UnauthorizedException } from "../errors.ts";
import { AuthService } from "../services/auth.ts";
import { BotsService } from "../services/bots.ts";
import { IntParam, sValidator } from "./validation.ts";

const InvitationParams = type({ id: IntParam, invitationId: "string" });

export const botsRoutes = new Hono()
  .post(
    "/:id/invitations/:invitationId/accept",
    sValidator("param", InvitationParams),
    BotsService.requireBot,
    async (c) => {
      const { id, invitationId } = c.req.valid("param");
      const { playerId } = await c.var.rooms.acceptInvitation(id, invitationId);
      return c.json({
        playerId,
        accessToken: await c.var.auth.signBotPlayer(playerId),
      });
    },
  )
  .post(
    "/:id/invitations/:invitationId/reject",
    sValidator("param", InvitationParams),
    BotsService.requireBot,
    sValidator(
      "json",
      type({ "+": "reject", "reason?": type.string.atMostLength(1024) }),
    ),
    (c) => {
      const { id, invitationId } = c.req.valid("param");
      const { reason } = c.req.valid("json");
      c.var.bots.rejectInvitation(id, invitationId, reason);
      return c.body(null, 204);
    },
  )
  .post(
    "/:id/poll",
    sValidator("param", type({ id: IntParam })),
    BotsService.requireBot,
    sValidator("json", PollBotDto),
    async (c) => {
      const { bots } = c.var;
      return c.json(
        await bots.poll(
          c.req.valid("param").id,
          c.req.valid("json"),
          c.req.raw.signal,
        ),
      );
    },
  )
  .get("/", sValidator("query", QueryBotsDto), async (c) => {
    const { bots, auth } = c.var;
    const query = c.req.valid("query");
    if (query.scope === "active") {
      return c.json(await bots.listActiveBots(query.profileId));
    }
    const userId = await auth.getUserId(c);
    if (userId === null) {
      throw new UnauthorizedException();
    }
    return c.json(await bots.listOwnedBots(userId, query));
  })
  .use(AuthService.requireUser)
  .post("/", sValidator("json", CreateBotDto), async (c) => {
    const { bots, userId } = c.var;
    return c.json(await bots.createBot(userId, c.req.valid("json")), 201);
  })
  .patch(
    "/:id",
    sValidator("param", type({ id: IntParam })),
    sValidator("json", UpdateBotDto),
    async (c) => {
      const { bots, userId } = c.var;
      const { id } = c.req.valid("param");
      return c.json(await bots.updateBot(userId, id, c.req.valid("json")));
    },
  )
  .post(
    "/:id/rotate-key",
    sValidator("param", type({ id: IntParam })),
    async (c) => {
      const { bots, userId } = c.var;
      return c.json(await bots.rotateKey(userId, c.req.valid("param").id));
    },
  )
  .delete("/:id", sValidator("param", type({ id: IntParam })), async (c) => {
    const { bots, userId } = c.var;
    await bots.revokeBot(userId, c.req.valid("param").id);
    return c.body(null, 204);
  });
