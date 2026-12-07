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

import console from "node:console";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { CORE_VERSION, type Game as InternalGame } from "@gi-tcg/core";
import type { S3Config } from "../env.ts";
import type { AddGameOption } from "../games.ts";
import type { UserId } from "../ids.ts";
import type { Room } from "./room.ts";

export function createRoomArchiver(deps: {
  s3: S3Config | null;
  debugLogReceiveUrl: string | null;
  addGame: (option: AddGameOption) => Promise<unknown>;
}) {
  const { debugLogReceiveUrl, addGame } = deps;
  const s3Client = deps.s3
    ? new S3Client({
        region: deps.s3.region,
        endpoint: deps.s3.endpoint,
        credentials: {
          accessKeyId: deps.s3.accessKeyId,
          secretAccessKey: deps.s3.secretAccessKey,
        },
      })
    : null;
  const s3Config = deps.s3;

  return {
    sendDebugLog(name: string, payload: unknown) {
      if (!debugLogReceiveUrl) {
        return;
      }
      void fetch(debugLogReceiveUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": `attachment; filename="${name}.json"`,
        },
        body: JSON.stringify(payload),
      })
        .then(() => {
          console.log(`Debug log ${name} sent to ${debugLogReceiveUrl}`);
        })
        .catch(() => {});
    },

    archiveFinishedRoom(room: Room, game: InternalGame) {
      const players = room.getPlayers();
      const gameData = JSON.stringify(room.getStateLog());

      if (s3Client && s3Config) {
        const now = new Date().toISOString();
        const date = now.slice(0, 10);
        const time = now.slice(11, 19).replaceAll(":", "");
        const keyPrefix = s3Config.prefix ? `${s3Config.prefix}/` : "";
        const command = new PutObjectCommand({
          Bucket: s3Config.bucket,
          Key: `${keyPrefix}logs/${date}/${time}-${room.id}.json`,
          Body: gameData,
          ContentType: "application/json",
        });
        s3Client.send(command).catch((error) => {
          console.warn(`Failed to upload room ${room.id} game log: ${error}`);
        });
      }

      if (players.some((player) => player.info.isGuest)) {
        return;
      }

      const playerIds = players.map((player) => player.info.id) as UserId[];
      const winnerWho = game.state.winner;
      const winnerId = winnerWho === null ? null : playerIds[winnerWho]!;

      addGame({
        coreVersion: CORE_VERSION,
        gameVersion: room.compiledProfile.profile.id,
        profile: room.compiledProfile.profile,
        data: gameData,
        winnerId,
        playerIds,
      }).catch((error) => {
        console.error(`Failed to store room ${room.id} game: ${error}`);
      });
    },
  };
}

export type RoomArchiver = ReturnType<typeof createRoomArchiver>;
