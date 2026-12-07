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

import { z } from "zod";

export interface S3Config {
  readonly endpoint: string;
  readonly region: string | undefined;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly prefix: string | undefined;
}

export interface RailwayMetadata {
  readonly serviceName: string;
  readonly publicDomain: string;
  readonly commitMessage: string;
  readonly commitSha: string;
  readonly author: string;
  readonly branch: string;
}

export interface GitHubOAuthConfig {
  readonly clientId: string | undefined;
  readonly clientSecret: string | undefined;
  readonly codeExchangeUrl: string;
  readonly getUserApiUrl: string;
}

export interface ServerEnv {
  readonly isProduction: boolean;
  readonly port: number;
  readonly jwtSecret: string;
  readonly databaseUrl: string | null;
  readonly databaseConnectionLimit: number | undefined;
  readonly pgliteDataDir: string | undefined;
  readonly redisUrl: string | null;
  readonly healthzHost: string | null;
  readonly debugLogReceiveUrl: string | null;
  readonly github: GitHubOAuthConfig;
  readonly s3: S3Config | null;
  readonly railway: RailwayMetadata | null;
}

const rawEnvSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    JWT_SECRET: z.string({
      error: "JWT_SECRET environment variable is not set.",
    }),
    DATABASE_URL: z.string().optional(),
    DATABASE_CONNECTION_LIMIT: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .catch(undefined),
    PGLITE_DATA_DIR: z.string().optional(),
    REDIS_URL: z.string().optional(),
    HEALTHZ_HOST: z.string().optional(),
    DEBUG_LOG_RECEIVE_URL: z.string().optional(),
    GH_CLIENT_ID: z.string().optional(),
    GH_CLIENT_SECRET: z.string().optional(),
    GH_CODE_EXCHANGE_URL: z
      .string()
      .default("https://github.com/login/oauth/access_token"),
    GH_GET_USER_API_URL: z.string().default("https://api.github.com/user"),
    S3_ENDPOINT: z.string().optional(),
    S3_REGION: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_PREFIX: z.string().optional(),
    RAILWAY_SERVICE_NAME: z.string().optional(),
    RAILWAY_PUBLIC_DOMAIN: z.string().default(""),
    RAILWAY_GIT_COMMIT_MESSAGE: z.string().default(""),
    RAILWAY_GIT_COMMIT_SHA: z.string().default("unknown"),
    RAILWAY_GIT_AUTHOR: z.string().default("unknown"),
    RAILWAY_GIT_BRANCH: z.string().default(""),
  })
  .superRefine((env, ctx) => {
    if (!env.S3_ENDPOINT) {
      return;
    }
    for (const key of [
      "S3_BUCKET",
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
    ] as const) {
      if (!env[key]) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} environment variable is required when S3_ENDPOINT is set.`,
        });
      }
    }
  });

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const normalized = Object.fromEntries(
    Object.entries(source).map(([key, value]) => [
      key,
      value && value.length > 0 ? value : undefined,
    ]),
  );
  const parsed = rawEnvSchema.parse(normalized);

  return Object.freeze({
    isProduction: parsed.NODE_ENV === "production",
    port: parsed.PORT,
    jwtSecret: parsed.JWT_SECRET,
    databaseUrl: parsed.DATABASE_URL ?? null,
    databaseConnectionLimit: parsed.DATABASE_CONNECTION_LIMIT,
    pgliteDataDir: parsed.PGLITE_DATA_DIR,
    redisUrl: parsed.REDIS_URL ?? null,
    healthzHost: parsed.HEALTHZ_HOST ?? null,
    debugLogReceiveUrl: parsed.DEBUG_LOG_RECEIVE_URL ?? null,
    github: Object.freeze({
      clientId: parsed.GH_CLIENT_ID,
      clientSecret: parsed.GH_CLIENT_SECRET,
      codeExchangeUrl: parsed.GH_CODE_EXCHANGE_URL,
      getUserApiUrl: parsed.GH_GET_USER_API_URL,
    }),
    s3: parsed.S3_ENDPOINT
      ? Object.freeze({
          endpoint: parsed.S3_ENDPOINT,
          region: parsed.S3_REGION,
          bucket: parsed.S3_BUCKET!,
          accessKeyId: parsed.S3_ACCESS_KEY_ID!,
          secretAccessKey: parsed.S3_SECRET_ACCESS_KEY!,
          prefix: parsed.S3_PREFIX,
        })
      : null,
    railway: parsed.RAILWAY_SERVICE_NAME
      ? Object.freeze({
          serviceName: parsed.RAILWAY_SERVICE_NAME,
          publicDomain: parsed.RAILWAY_PUBLIC_DOMAIN,
          commitMessage: parsed.RAILWAY_GIT_COMMIT_MESSAGE,
          commitSha: parsed.RAILWAY_GIT_COMMIT_SHA,
          author: parsed.RAILWAY_GIT_AUTHOR,
          branch: parsed.RAILWAY_GIT_BRANCH,
        })
      : null,
  });
}
