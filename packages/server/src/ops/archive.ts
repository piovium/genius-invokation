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
import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";

interface S3ArchiveOptions {
  endpoint: string;
  region?: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  prefix?: string;
}

interface GameArchive {
  uploadGameLog(roomId: number, serializedLog: string): void;
  sendDebugLog(name: string, payload: unknown): void;
}

function buildS3Target(s3: S3ArchiveOptions) {
  const baseUrl = new URL(s3.endpoint);
  // 匹配 @aws-sdk/client-s3 默认的 virtual-hosted-style 寻址（兼容 Railway/Tigris Storage Buckets）
  if (!baseUrl.hostname.startsWith(`${s3.bucket}.`)) {
    baseUrl.hostname = `${s3.bucket}.${baseUrl.hostname}`;
  }
  const client = new AwsClient({
    accessKeyId: s3.accessKeyId,
    secretAccessKey: s3.secretAccessKey,
    region: s3.region || "auto",
    service: "s3",
  });
  const keyPrefix = s3.prefix ? `${s3.prefix}/` : "";
  return { client, baseUrl, keyPrefix };
}

export function createGameArchive(
  s3: S3ArchiveOptions | null,
  debugLogReceiveUrl?: string,
): GameArchive {
  const target = s3 ? buildS3Target(s3) : null;

  return {
    uploadGameLog(roomId, serializedLog) {
      if (!target) {
        return;
      }
      const now = new Date().toISOString();
      const date = now.slice(0, 10);
      const time = now.slice(11, 19).replaceAll(":", "");
      const url = new URL(
        `${target.keyPrefix}logs/${date}/${time}-${roomId}.json`,
        target.baseUrl,
      );
      const payloadHash = createHash("sha256")
        .update(serializedLog)
        .digest("hex");
      void target.client
        .fetch(url, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "x-amz-content-sha256": payloadHash,
          },
          body: serializedLog,
        })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error(
              `HTTP ${response.status}: ${await response.text()}`,
            );
          }
        })
        .catch((error) => {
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
