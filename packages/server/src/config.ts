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

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET environment variable is not set.");
  }

  const parsedLimit = Number(env.DATABASE_CONNECTION_LIMIT);

  return {
    isProduction: env.NODE_ENV === "production",
    port: Number(env.PORT ?? 3000),
    jwtSecret,
    database: {
      url: env.DATABASE_URL,
      connectionLimit:
        Number.isInteger(parsedLimit) && parsedLimit > 0
          ? parsedLimit
          : undefined,
      pgliteDataDir: env.PGLITE_DATA_DIR,
    },
    redisUrl: env.REDIS_URL,
    healthzHost: env.HEALTHZ_HOST,
    github: {
      clientId: env.GH_CLIENT_ID,
      clientSecret: env.GH_CLIENT_SECRET,
      codeExchangeUrl:
        env.GH_CODE_EXCHANGE_URL ||
        "https://github.com/login/oauth/access_token",
      getUserApiUrl: env.GH_GET_USER_API_URL || "https://api.github.com/user",
    },
    s3: env.S3_ENDPOINT
      ? {
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION,
          accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
          secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
          bucket: env.S3_BUCKET ?? "",
          prefix: env.S3_PREFIX,
        }
      : null,
    debugLogReceiveUrl: env.DEBUG_LOG_RECEIVE_URL,
    railway: env.RAILWAY_SERVICE_NAME
      ? {
          serviceName: env.RAILWAY_SERVICE_NAME,
          publicDomain: env.RAILWAY_PUBLIC_DOMAIN,
          gitCommitMessage: env.RAILWAY_GIT_COMMIT_MESSAGE,
          gitCommitSha: env.RAILWAY_GIT_COMMIT_SHA,
          gitAuthor: env.RAILWAY_GIT_AUTHOR,
          gitBranch: env.RAILWAY_GIT_BRANCH,
        }
      : null,
  };
}

export type ServerConfig = ReturnType<typeof loadConfig>;
