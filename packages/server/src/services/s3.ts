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

import { S3Client } from "@aws-sdk/client-s3";

export class S3Service implements AsyncDisposable {
  readonly client: S3Client | null;

  private constructor(client: S3Client | null) {
    this.client = client;
  }

  static async create() {
    return new S3Service(
      process.env.S3_ENDPOINT
        ? new S3Client({
            region: process.env.S3_REGION,
            endpoint: process.env.S3_ENDPOINT,
            credentials: {
              accessKeyId: process.env.S3_ACCESS_KEY_ID!,
              secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
            },
          })
        : null,
    );
  }

  async [Symbol.asyncDispose]() {
    this.client?.destroy();
  }
}
