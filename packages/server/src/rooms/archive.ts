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
import { CORE_VERSION, type Game as InternalGame } from "@gi-tcg/core";
import { AwsClient } from "aws4fetch";
import type { S3Config } from "../env.ts";
import type { AddGameOption } from "../games.ts";
import type { UserId } from "../ids.ts";
import type { TaskScope } from "../tasks.ts";
import type { Room } from "./room.ts";

const DEBUG_LOG_TIMEOUT_MS = 10_000;
const S3_UPLOAD_TIMEOUT_MS = 15_000;

function buildObjectUrl(config: S3Config, key: string) {
  const url = new URL(config.endpoint);
  // Tigris requires virtual-hosted-style URLs (<bucket>.<endpoint>/<key>).
  url.hostname = `${config.bucket}.${url.hostname}`;
  const encodedKey = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  url.pathname = `${url.pathname.replace(/\/$/, "")}/${encodedKey}`;
  return url.toString();
}

export function createRoomArchiver(deps: {
  s3: S3Config | null;
  debugLogReceiveUrl: string | null;
  addGame: (option: AddGameOption) => Promise<unknown>;
  tasks: TaskScope;
}) {
  const { debugLogReceiveUrl, addGame, s3: s3Config, tasks } = deps;
  const s3Client = s3Config
    ? new AwsClient({
        accessKeyId: s3Config.accessKeyId,
        secretAccessKey: s3Config.secretAccessKey,
        region: s3Config.region ?? "auto",
        service: "s3",
      })
    : null;

  return {
    sendDebugLog(name: string, payload: unknown) {
      if (!debugLogReceiveUrl) {
        return;
      }
      tasks.spawn(`debug-log:${name}`, async () => {
        try {
          const response = await fetch(debugLogReceiveUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Content-Disposition": `attachment; filename="${name}.json"`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(DEBUG_LOG_TIMEOUT_MS),
          });
          await response.body?.cancel();
          console.log(`Debug log ${name} sent to ${debugLogReceiveUrl}`);
        } catch {
          // Debug webhook forwarding is best-effort.
        }
      });
    },

    archiveFinishedRoom(room: Room, game: InternalGame) {
      const players = room.getPlayers();
      const shouldStoreDb = !players.some((player) => player.info.isGuest);
      if (!s3Client && !shouldStoreDb) {
        return;
      }

      const gameData = JSON.stringify(room.getStateLog());

      if (s3Client && s3Config) {
        const now = new Date().toISOString();
        const date = now.slice(0, 10);
        const time = now.slice(11, 19).replaceAll(":", "");
        const keyPrefix = s3Config.prefix ? `${s3Config.prefix}/` : "";
        const url = buildObjectUrl(
          s3Config,
          `${keyPrefix}logs/${date}/${time}-${room.id}.json`,
        );
        tasks.spawn(`s3-archive:${room.id}`, async () => {
          const response = await s3Client.fetch(url, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: gameData,
            signal: AbortSignal.timeout(S3_UPLOAD_TIMEOUT_MS),
          });
          if (!response.ok) {
            console.warn(
              `Failed to upload room ${room.id} game log: HTTP ${response.status} ${await response.text()}`,
            );
            return;
          }
          await response.body?.cancel();
        });
      }

      if (!shouldStoreDb) {
        return;
      }

      const playerIds = players.map((player) => player.info.id) as UserId[];
      const winnerWho = game.state.winner;
      const winnerId = winnerWho === null ? null : playerIds[winnerWho]!;

      tasks.spawn(`db-archive:${room.id}`, async () => {
        await addGame({
          coreVersion: CORE_VERSION,
          gameVersion: room.compiledProfile.profile.id,
          profile: room.compiledProfile.profile,
          data: gameData,
          winnerId,
          playerIds,
        });
      });
    },
  };
}

export type RoomArchiver = ReturnType<typeof createRoomArchiver>;
