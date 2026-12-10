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
import { type } from "arktype";

const DEV_FALLBACK_JWT_SECRET = "dev-insecure-jwt-secret";

const portSchema = type("string.integer.parse")
  .to("1 <= number.integer <= 65535")
  .or("1 <= number.integer <= 65535")
  .default(3000);

const databaseConnectionLimitSchema = type.unknown.pipe((value) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
});

const rawEnvSchema = type({
  "NODE_ENV?": "string",
  PORT: portSchema,
  "JWT_SECRET?": "string",
  "DATABASE_URL?": "string",
  "DATABASE_CONNECTION_LIMIT?": databaseConnectionLimitSchema,
  "PGLITE_DATA_DIR?": "string",
  "REDIS_URL?": "string",
  "HEALTHZ_HOST?": "string",
  "DEBUG_LOG_RECEIVE_URL?": "string",
  "GH_CLIENT_ID?": "string",
  "GH_CLIENT_SECRET?": "string",
  GH_CODE_EXCHANGE_URL: type.string.default(
    "https://github.com/login/oauth/access_token",
  ),
  GH_GET_USER_API_URL: type.string.default("https://api.github.com/user"),
  "S3_ENDPOINT?": "string",
  "S3_REGION?": "string",
  "S3_BUCKET?": "string",
  "S3_ACCESS_KEY_ID?": "string",
  "S3_SECRET_ACCESS_KEY?": "string",
  "S3_PREFIX?": "string",
  "RAILWAY_SERVICE_NAME?": "string",
  RAILWAY_PUBLIC_DOMAIN: type.string.default(""),
  RAILWAY_GIT_COMMIT_MESSAGE: type.string.default(""),
  RAILWAY_GIT_COMMIT_SHA: type.string.default("unknown"),
  RAILWAY_GIT_AUTHOR: type.string.default("unknown"),
  RAILWAY_GIT_BRANCH: type.string.default(""),
}).pipe((env, ctx) => {
  const isProduction = env.NODE_ENV === "production";
  if (isProduction && !env.JWT_SECRET) {
    ctx.error({
      path: ["JWT_SECRET"],
      message: "JWT_SECRET environment variable is not set.",
    });
  }
  if (env.S3_ENDPOINT) {
    for (const key of [
      "S3_BUCKET",
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
    ] as const) {
      if (!env[key]) {
        ctx.error({
          path: [key],
          message: `${key} environment variable is required when S3_ENDPOINT is set.`,
        });
      }
    }
  }
  return {
    ...env,
    JWT_SECRET: env.JWT_SECRET ?? DEV_FALLBACK_JWT_SECRET,
    usedDevJwtFallback: !isProduction && !env.JWT_SECRET,
  };
});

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

export function loadEnv(source: NodeJS.ProcessEnv = process.env) {
  // Omit empty env vars instead of mapping to undefined: ArkType enables exactOptionalPropertyTypes
  // by default and rejects explicit `undefined` rather than applying `.default(...)`.
  const normalized = Object.fromEntries(
    Object.entries(source).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" && entry[1].length > 0,
    ),
  );
  const parsed = rawEnvSchema.assert(normalized);
  if (
    parsed.usedDevJwtFallback &&
    !source.VITEST &&
    !source.NODE_TEST_CONTEXT &&
    !process.env.VITEST &&
    !process.env.NODE_TEST_CONTEXT
  ) {
    console.warn(
      "JWT_SECRET is not set; using an insecure development fallback secret.",
    );
  }

  const github: GitHubOAuthConfig = {
    clientId: parsed.GH_CLIENT_ID,
    clientSecret: parsed.GH_CLIENT_SECRET,
    codeExchangeUrl: parsed.GH_CODE_EXCHANGE_URL,
    getUserApiUrl: parsed.GH_GET_USER_API_URL,
  };
  const s3: S3Config | null = parsed.S3_ENDPOINT
    ? {
        endpoint: parsed.S3_ENDPOINT,
        region: parsed.S3_REGION,
        bucket: parsed.S3_BUCKET!,
        accessKeyId: parsed.S3_ACCESS_KEY_ID!,
        secretAccessKey: parsed.S3_SECRET_ACCESS_KEY!,
        prefix: parsed.S3_PREFIX,
      }
    : null;
  const railway: RailwayMetadata | null = parsed.RAILWAY_SERVICE_NAME
    ? {
        serviceName: parsed.RAILWAY_SERVICE_NAME,
        publicDomain: parsed.RAILWAY_PUBLIC_DOMAIN,
        commitMessage: parsed.RAILWAY_GIT_COMMIT_MESSAGE,
        commitSha: parsed.RAILWAY_GIT_COMMIT_SHA,
        author: parsed.RAILWAY_GIT_AUTHOR,
        branch: parsed.RAILWAY_GIT_BRANCH,
      }
    : null;

  return {
    isProduction: parsed.NODE_ENV === "production",
    port: parsed.PORT,
    jwtSecret: parsed.JWT_SECRET,
    databaseUrl: parsed.DATABASE_URL ?? null,
    databaseConnectionLimit: parsed.DATABASE_CONNECTION_LIMIT,
    pgliteDataDir: parsed.PGLITE_DATA_DIR,
    redisUrl: parsed.REDIS_URL ?? null,
    healthzHost: parsed.HEALTHZ_HOST ?? null,
    debugLogReceiveUrl: parsed.DEBUG_LOG_RECEIVE_URL ?? null,
    github,
    s3,
    railway,
  };
}

export type ServerEnv = ReturnType<typeof loadEnv>;
