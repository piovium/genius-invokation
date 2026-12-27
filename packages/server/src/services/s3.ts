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
