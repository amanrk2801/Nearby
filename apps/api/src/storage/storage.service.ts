import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

const UPLOAD_LINK_SECONDS = 600;
const VIEW_LINK_SECONDS = 900;
/** Signing is most of the work of a deck, and phones keep a picture only while its link is the same. */
const REUSE_LINK_MS = 300_000;
const LINKS_KEPT = 50_000;

export type Bucket = 'incoming' | 'photos';

/** File storage. Both buckets are private: phones only ever get short-lived signed links. */
@Injectable()
export class StorageService implements OnApplicationShutdown {
  private readonly client: S3Client;
  /** Signs links for the address phones use, which differs only in local development. */
  private readonly signer: S3Client;
  private readonly buckets: Record<Bucket, string>;
  /** Oldest first. */
  private readonly links = new Map<string, { url: Promise<string>; until: number }>();

  constructor(@Inject(ENV) env: Env) {
    const connect = (endpoint: string | undefined) =>
      new S3Client({
        region: env.S3_REGION,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        ...(endpoint && { endpoint, forcePathStyle: true }),
        // Without keys the SDK uses the container's own AWS role.
        ...(env.S3_ACCESS_KEY_ID &&
          env.S3_SECRET_ACCESS_KEY && {
            credentials: {
              accessKeyId: env.S3_ACCESS_KEY_ID,
              secretAccessKey: env.S3_SECRET_ACCESS_KEY,
            },
          }),
      });
    this.client = connect(env.S3_ENDPOINT);
    this.signer = connect(env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT);
    this.buckets = { incoming: env.S3_INCOMING_BUCKET, photos: env.S3_PHOTOS_BUCKET };
  }

  onApplicationShutdown(): void {
    this.client.destroy();
    this.signer.destroy();
  }

  /** A link that accepts one file of exactly this type and size. */
  async uploadLink(bucket: Bucket, key: string, contentType: string, bytes: number) {
    const url = await getSignedUrl(
      this.signer,
      new PutObjectCommand({
        Bucket: this.buckets[bucket],
        Key: key,
        ContentType: contentType,
        ContentLength: bytes,
      }),
      {
        expiresIn: UPLOAD_LINK_SECONDS,
        signableHeaders: new Set(['host', 'content-type', 'content-length']),
      },
    );
    return { url, headers: { 'Content-Type': contentType } };
  }

  /** Works for 10 to 15 minutes, because a link is given out again for the first five. */
  viewLink(bucket: Bucket, key: string): Promise<string> {
    const id = `${bucket}/${key}`;
    const kept = this.links.get(id);
    if (kept && kept.until > Date.now()) return kept.url;
    const url = getSignedUrl(
      this.signer,
      new GetObjectCommand({ Bucket: this.buckets[bucket], Key: key }),
      { expiresIn: VIEW_LINK_SECONDS },
    );
    this.links.delete(id);
    this.links.set(id, { url, until: Date.now() + REUSE_LINK_MS });
    url.catch(() => this.links.delete(id));
    const [oldest] = this.links.keys();
    if (oldest !== undefined && this.links.size > LINKS_KEPT) this.links.delete(oldest);
    return url;
  }

  /** Size in bytes, or null when there is no such file. */
  async size(bucket: Bucket, key: string): Promise<number | null> {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({ Bucket: this.buckets[bucket], Key: key }),
      );
      return head.ContentLength ?? null;
    } catch (error) {
      if (error instanceof NotFound || error instanceof NoSuchKey) return null;
      throw error;
    }
  }

  /** The file, or null when it is missing or larger than allowed. */
  async read(bucket: Bucket, key: string, maxBytes: number): Promise<Buffer | null> {
    const size = await this.size(bucket, key);
    if (size === null || size > maxBytes) return null;
    const object = await this.client.send(
      new GetObjectCommand({
        Bucket: this.buckets[bucket],
        Key: key,
        // The file could be replaced by a larger one between the two calls.
        Range: `bytes=0-${maxBytes - 1}`,
      }),
    );
    return object.Body ? Buffer.from(await object.Body.transformToByteArray()) : null;
  }

  async write(bucket: Bucket, key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.buckets[bucket],
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'private, max-age=604800, immutable',
      }),
    );
  }

  async copy(bucket: Bucket, from: string, to: string): Promise<void> {
    await this.client.send(
      new CopyObjectCommand({
        Bucket: this.buckets[bucket],
        CopySource: `${this.buckets[bucket]}/${from}`,
        Key: to,
      }),
    );
  }

  /** Files that do not exist are fine. */
  async erase(bucket: Bucket, keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    const result = await this.client.send(
      new DeleteObjectsCommand({
        Bucket: this.buckets[bucket],
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    const [failure] = result.Errors ?? [];
    if (failure) throw new Error(`Storage refused to erase files: ${failure.Code}`);
  }
}
