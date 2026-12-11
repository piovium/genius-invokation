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

const DEV_FALLBACK_JWT_SECRET = "dev-insecure-jwt-secret";

export interface GitHubOAuthConfig {
  clientId: string | undefined;
  clientSecret: string | undefined;
  codeExchangeUrl: string;
  getUserApiUrl: string;
}

export interface S3Config {
  endpoint: string;
  region: string | undefined;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string | undefined;
}

export interface RailwayMetadata {
  serviceName: string;
  publicDomain: string;
  commitMessage: string;
  commitSha: string;
  author: string;
  branch: string;
}

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) {
    return undefined;
  }
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env) {
  const str = (key: string) => {
    const value = source[key];
    return typeof value === "string" && value.length > 0 ? value : undefined;
  };
  const isProduction = str("NODE_ENV") === "production";
  const rawPort = str("PORT");
  const port = rawPort ? parsePositiveInt(rawPort) : 3000;
  if (!port || port > 65535) {
    throw new Error(`Invalid PORT environment variable: ${rawPort}`);
  }

  const explicitJwtSecret = str("JWT_SECRET");
  if (isProduction && !explicitJwtSecret) {
    throw new Error("JWT_SECRET environment variable is not set.");
  }
  if (
    !explicitJwtSecret &&
    !source.VITEST &&
    !source.NODE_TEST_CONTEXT &&
    !process.env.VITEST &&
    !process.env.NODE_TEST_CONTEXT
  ) {
    console.warn(
      "JWT_SECRET is not set; using an insecure development fallback secret.",
    );
  }

  const s3Endpoint = str("S3_ENDPOINT");
  let s3: S3Config | null = null;
  if (s3Endpoint) {
    const missing = (
      ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const
    ).filter((key) => !str(key));
    if (missing.length > 0) {
      throw new Error(
        missing
          .map(
            (key) =>
              `${key} environment variable is required when S3_ENDPOINT is set.`,
          )
          .join("\n"),
      );
    }
    s3 = {
      endpoint: s3Endpoint,
      region: str("S3_REGION"),
      bucket: str("S3_BUCKET")!,
      accessKeyId: str("S3_ACCESS_KEY_ID")!,
      secretAccessKey: str("S3_SECRET_ACCESS_KEY")!,
      prefix: str("S3_PREFIX"),
    };
  }

  const railwayService = str("RAILWAY_SERVICE_NAME");
  const railway: RailwayMetadata | null = railwayService
    ? {
        serviceName: railwayService,
        publicDomain: str("RAILWAY_PUBLIC_DOMAIN") ?? "",
        commitMessage: str("RAILWAY_GIT_COMMIT_MESSAGE") ?? "",
        commitSha: str("RAILWAY_GIT_COMMIT_SHA") ?? "unknown",
        author: str("RAILWAY_GIT_AUTHOR") ?? "unknown",
        branch: str("RAILWAY_GIT_BRANCH") ?? "",
      }
    : null;

  return {
    isProduction,
    port,
    jwtSecret: explicitJwtSecret ?? DEV_FALLBACK_JWT_SECRET,
    databaseUrl: str("DATABASE_URL") ?? null,
    databaseConnectionLimit: parsePositiveInt(str("DATABASE_CONNECTION_LIMIT")),
    pgliteDataDir: str("PGLITE_DATA_DIR"),
    redisUrl: str("REDIS_URL") ?? null,
    healthzHost: str("HEALTHZ_HOST") ?? null,
    debugLogReceiveUrl: str("DEBUG_LOG_RECEIVE_URL") ?? null,
    github: {
      clientId: str("GH_CLIENT_ID"),
      clientSecret: str("GH_CLIENT_SECRET"),
      codeExchangeUrl:
        str("GH_CODE_EXCHANGE_URL") ??
        "https://github.com/login/oauth/access_token",
      getUserApiUrl:
        str("GH_GET_USER_API_URL") ?? "https://api.github.com/user",
    } satisfies GitHubOAuthConfig,
    s3,
    railway,
  };
}

export type ServerEnv = ReturnType<typeof loadEnv>;
