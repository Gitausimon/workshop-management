import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const LOCAL_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
const S3_BUCKET = process.env.S3_BUCKET || 'workshop-assets';

let s3Client: S3Client | null = null;
let bucketVerified = false;

function getS3Client(): S3Client | null {
  if (process.env.STORAGE_MODE === 'local') return null;
  const endpoint = process.env.S3_ENDPOINT;
  const accessKeyId = process.env.S3_ACCESS_KEY;
  const secretAccessKey = process.env.S3_SECRET_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;

  if (!s3Client) {
    s3Client = new S3Client({
      endpoint,
      region: process.env.S3_REGION || 'us-east-1',
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
    });
  }
  return s3Client;
}

async function ensureBucket(client: S3Client) {
  if (bucketVerified) return;
  try {
    await client.send(new HeadBucketCommand({ Bucket: S3_BUCKET }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: S3_BUCKET }));
  }
  bucketVerified = true;
}

export async function putObject(params: {
  buffer: Buffer;
  mimeType: string;
  extension: string;
}): Promise<{ storageKey: string }> {
  const key = `${new Date().toISOString().slice(0, 10)}/${randomUUID()}${params.extension}`;
  const client = getS3Client();

  if (client) {
    try {
      await ensureBucket(client);
      await client.send(
        new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: key,
          Body: params.buffer,
          ContentType: params.mimeType,
        })
      );
      return { storageKey: `s3:${key}` };
    } catch {
      // Fall back to local disk if MinIO/S3 is unavailable in local dev/test
    }
  }

  const targetPath = path.join(LOCAL_UPLOAD_DIR, key);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, params.buffer);
  return { storageKey: `local:${key}` };
}

export async function getObjectBuffer(storageKey: string): Promise<Buffer> {
  if (storageKey.startsWith('s3:')) {
    const client = getS3Client();
    if (!client) throw new Error('S3 storage is not configured');
    const key = storageKey.slice('s3:'.length);
    const out = await client.send(new GetObjectCommand({ Bucket: S3_BUCKET, Key: key }));
    if (!out.Body) throw new Error('Empty S3 object body');
    const bytes = await out.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  const key = storageKey.startsWith('local:') ? storageKey.slice('local:'.length) : storageKey;
  const targetPath = path.join(LOCAL_UPLOAD_DIR, key);
  return fs.readFile(targetPath);
}

export async function deleteObject(storageKey: string): Promise<void> {
  if (storageKey.startsWith('s3:')) {
    const client = getS3Client();
    if (!client) return;
    const key = storageKey.slice('s3:'.length);
    await client.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key })).catch(() => undefined);
    return;
  }

  const key = storageKey.startsWith('local:') ? storageKey.slice('local:'.length) : storageKey;
  const targetPath = path.join(LOCAL_UPLOAD_DIR, key);
  await fs.unlink(targetPath).catch(() => undefined);
}

