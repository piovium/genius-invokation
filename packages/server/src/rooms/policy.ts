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

import type { RpcRequest, RpcResponse } from "@gi-tcg/core";
import { dispatchRpc } from "@gi-tcg/typings";
import { DomainError } from "../errors.ts";
import type { PlayerId } from "../ids.ts";
import type { PlayerSession } from "./player_session.ts";
import type { Room } from "./room.ts";

export function defaultTimeoutResponse(
  request: RpcRequest,
): Promise<RpcResponse> {
  return dispatchRpc({
    action: async ({ action }) => ({
      chosenActionIndex: action.findIndex(
        (candidate) => candidate.action?.$case === "declareEnd",
      ),
      usedDice: [],
    }),
    chooseActive: async ({ candidateIds }) => ({
      activeCharacterId: candidateIds[0]!,
    }),
    rerollDice: async () => ({
      diceToReroll: [],
    }),
    switchHands: async () => ({
      removedHandIds: [],
    }),
    selectOption: async () => ({
      selectedIndex: 0,
    }),
    selectCard: async ({ candidateDefinitionIds }) => ({
      selectedDefinitionId: candidateDefinitionIds[0]!,
    }),
  })(request);
}

export function assertCanWatch(
  room: Room,
  visitorId: PlayerId | null,
  targetPlayerId: PlayerId,
): PlayerSession {
  const players = room.getPlayers();
  const target = players.find((player) => player.info.id === targetPlayerId);
  if (!target) {
    throw new DomainError("not_found", `Player ${targetPlayerId} not in room`);
  }
  if (!room.config.watchable && visitorId !== targetPlayerId) {
    throw new DomainError(
      "unauthorized",
      `Room ${room.id} cannot be watched by other`,
    );
  }
  if (
    visitorId !== null &&
    visitorId !== targetPlayerId &&
    players.some((player) => player.info.id === visitorId)
  ) {
    throw new DomainError(
      "unauthorized",
      `You cannot watch ${targetPlayerId}, he is your opponent!`,
    );
  }
  return target;
}

export function assertCanReadGameLog(room: Room, playerId: PlayerId): void {
  if (room.status !== "finished") {
    throw new DomainError("conflict", `Room ${room.id} is not finished`);
  }
  const isParticipant = room
    .getPlayers()
    .some((player) => player.info.id === playerId);
  if (!room.config.watchable && !isParticipant) {
    throw new DomainError(
      "unauthorized",
      `Room ${room.id} is not watchable, and you are not in the room`,
    );
  }
}
