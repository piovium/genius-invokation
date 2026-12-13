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
import type { ServerConfig } from "../config.ts";

export interface GameArchive {
  uploadGameLog(roomId: number, serializedLog: string): void;
  sendDebugLog(name: string, payload: unknown): void;
}

export function createGameArchive(config: ServerConfig): GameArchive {
  const { s3: s3Config, debugLogReceiveUrl } = config;
  const s3Client = s3Config
    ? new S3Client({
        region: s3Config.region,
        endpoint: s3Config.endpoint,
        credentials: {
          accessKeyId: s3Config.accessKeyId,
          secretAccessKey: s3Config.secretAccessKey,
        },
      })
    : null;
  const keyPrefix = s3Config?.prefix ? `${s3Config.prefix}/` : "";

  return {
    uploadGameLog(roomId, serializedLog) {
      if (!s3Client || !s3Config) {
        return;
      }
      const now = new Date().toISOString();
      const date = now.slice(0, 10);
      const time = now.slice(11, 19).replaceAll(":", "");
      const command = new PutObjectCommand({
        Bucket: s3Config.bucket,
        Key: `${keyPrefix}logs/${date}/${time}-${roomId}.json`,
        Body: serializedLog,
        ContentType: "application/json",
      });
      void s3Client.send(command).catch((error) => {
        console.warn(`Failed to upload room ${roomId} game log: ${error}`);
      });
    },

    sendDebugLog(name, payload) {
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
  };
}
