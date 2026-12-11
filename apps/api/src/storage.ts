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
const avatarRoot = () =>
  process.env.AVATAR_STORAGE_PATH
    ? path.resolve(process.env.AVATAR_STORAGE_PATH)
    : path.resolve(root, "..", "avatars");
const bucket = process.env.S3_BUCKET;
const s3 = bucket
  ? new S3Client({
      region: process.env.S3_REGION || "auto",
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
    })
  : null;
const assertSafeStorageId = (id: string) => {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id) || path.basename(id) !== id) {
    throw new Error("Invalid storage key");
  }
};
const key = (id: string) => "htw/documents/" + id;
const avatarKey = (id: string) => "htw/avatars/" + id;
export async function storeDocument(
  id: string,
  body: Buffer,
  mimeType: string,
) {
  assertSafeStorageId(id);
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
  assertSafeStorageId(id);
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
  assertSafeStorageId(id);
  if (s3)
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(id) }));
  else await unlink(path.join(root, id));
}
export async function storeAvatar(id: string, body: Buffer, mimeType: string) {
  assertSafeStorageId(id);
  if (s3) {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: avatarKey(id),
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
    const dir = avatarRoot();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(dir, id), body, { mode: 0o600, flag: "wx" });
  }
}
export async function readAvatar(id: string) {
  assertSafeStorageId(id);
  if (s3) {
    const object = await s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: avatarKey(id) }),
    );
    if (!object.Body) throw new Error("Empty storage response");
    return Buffer.from(await object.Body.transformToByteArray());
  }
  return readFile(path.join(avatarRoot(), id));
}
export async function removeAvatar(id: string) {
  assertSafeStorageId(id);
  if (s3) {
    await s3.send(
      new DeleteObjectCommand({ Bucket: bucket, Key: avatarKey(id) }),
    );
  } else {
    await unlink(path.join(avatarRoot(), id)).catch((err: any) => {
      if (err?.code !== "ENOENT") throw err;
    });
  }
}
