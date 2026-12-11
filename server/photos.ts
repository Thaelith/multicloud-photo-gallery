import { createHmac, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';

export const maxBytes = 5 * 1024 * 1024;
const maxPixels = 16_000_000;
const imageOptions = { limitInputPixels: maxPixels, failOn: 'warning' } as const;
export const photoIdPattern = /^[a-f0-9-]{36}$/;
export const ownerPattern = /^[a-f0-9]{64}$/;
export const mediaTypes = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export type Format = keyof typeof mediaTypes;

export interface Photo {
  id: string;
  title: string;
  description: string;
  format: Format;
  size: number;
  createdAt: string;
  status: 'processing' | 'ready' | 'failed' | 'deleting';
  sourceGeneration?: string;
}

export interface PhotoStore {
  list(owner: string): Promise<Photo[]>;
  get(owner: string, id: string): Promise<Photo | undefined>;
  create(owner: string, photo: Photo): Promise<void>;
  beginDelete(owner: string, id: string): Promise<boolean>;
  remove(owner: string, id: string): Promise<void>;
  finish(
    owner: string,
    id: string,
    status: 'ready' | 'failed',
    generation?: string,
  ): Promise<boolean>;
}

export interface Objects {
  original: {
    save(id: string, bytes: Buffer, type: string, metadata: Record<string, string>): Promise<void>;
    read(id: string, generation?: string): Promise<Buffer>;
    remove(id: string): Promise<void>;
  };
  thumbnail: {
    save(id: string, bytes: Buffer): Promise<void>;
    read(id: string): Promise<Buffer>;
    remove(id: string): Promise<void>;
  };
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function validateImage(bytes: Buffer): Promise<Format> {
  if (!bytes.length || bytes.length > maxBytes) {
    throw new HttpError(413, 'Choose an image up to 5 MB.');
  }
  try {
    const image = sharp(bytes, imageOptions);
    const { format, pages, width, height } = await image.metadata();
    if (
      (format !== 'jpeg' && format !== 'png' && format !== 'webp') ||
      (pages ?? 1) !== 1 ||
      !width ||
      !height ||
      width > 6000 ||
      height > 6000
    ) {
      throw new Error('Unsupported image');
    }
    // Reading metadata alone does not detect truncated or undecodable pixels.
    await image.stats();
    return format;
  } catch {
    throw new HttpError(422, 'Choose a valid, still JPEG, PNG, or WebP up to 16 megapixels.');
  }
}

export function thumbnail(bytes: Buffer) {
  return sharp(bytes, imageOptions)
    .autoOrient()
    .resize(600, 600, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
}

export function uploadSignature(key: string, bucket: string, id: string, owner: string) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['v1', bucket, id, owner]))
    .digest('hex');
}

export function validSignature(expected: string, signature: string | undefined) {
  return (
    !!signature &&
    /^[a-f0-9]{64}$/.test(signature) &&
    timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'))
  );
}

export function logEvent(event: string, fields: Record<string, string> = {}, severity = 'INFO') {
  console.log(JSON.stringify({ severity, message: event, ...fields }));
}
