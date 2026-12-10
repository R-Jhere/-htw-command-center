import "dotenv/config";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
const root = path.resolve(
  process.env.PRIVATE_STORAGE_PATH || ".data/documents",
);
const bucket = process.env.S3_BUCKET;
const s3 = bucket
  ? new S3Client({
      region: process.env.S3_REGION || "auto",
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
    })
  : null;
const key = (id: string) => "htw/documents/" + id;
export async function storeDocument(
  id: string,
  body: Buffer,
  mimeType: string,
) {
  if (s3) {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key(id),
        Body: body,
        ContentType: mimeType,
        ...(process.env.S3_SERVER_SIDE_ENCRYPTION
          ? {
              ServerSideEncryption: process.env.S3_SERVER_SIDE_ENCRYPTION as
                "AES256" | "aws:kms",
            }
          : {}),
      }),
    );
  } else {
    if (process.env.NODE_ENV === "production")
      throw new Error("Private S3 storage must be configured in production");
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(path.join(root, id), body, { mode: 0o600, flag: "wx" });
  }
}
export async function readDocument(id: string) {
  if (s3) {
    const object = await s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: key(id) }),
    );
    if (!object.Body) throw new Error("Empty storage response");
    return Buffer.from(await object.Body.transformToByteArray());
  }
  return readFile(path.join(root, id));
}
export async function removeOrphanDocument(id: string) {
  if (s3)
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(id) }));
  else await unlink(path.join(root, id));
}
