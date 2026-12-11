import { hasCode } from './cloud.js';
import {
  HttpError,
  logEvent,
  maxBytes,
  ownerPattern,
  photoIdPattern,
  thumbnail,
  uploadSignature,
  validSignature,
  type Objects,
  type PhotoStore,
} from './photos.js';

export interface FinalizedObject {
  bucket?: string;
  name?: string;
  size?: string;
  generation?: string;
  metadata?: Record<string, string>;
}

export function processUpload({
  bucket,
  key,
  photos,
  objects,
}: {
  bucket: string;
  key: string;
  photos: PhotoStore;
  objects: Objects;
}) {
  return async (eventId: string, data?: FinalizedObject) => {
    const { bucket: source, name: id, generation, size, metadata } = data ?? {};
    const owner = metadata?.owner;
    if (
      source !== bucket ||
      !id ||
      !photoIdPattern.test(id) ||
      !generation ||
      !/^\d+$/.test(generation) ||
      !owner ||
      !ownerPattern.test(owner) ||
      !validSignature(uploadSignature(key, bucket, id, owner), metadata?.signature)
    ) {
      logEvent('thumbnail_event_rejected', { eventId }, 'WARNING');
      return;
    }

    const photo = await photos.get(owner, id);
    if (!photo || photo.status === 'deleting' || photo.status === 'failed') {
      await objects.thumbnail.remove(id);
      return;
    }
    if (photo.status !== 'processing') return;
    const context = { eventId, photoId: id, generation };
    let sourceBytes: Buffer;
    try {
      if (!size || !/^\d+$/.test(size) || Number(size) !== photo.size || Number(size) > maxBytes) {
        throw new HttpError(422, 'Unexpected object size');
      }
      sourceBytes = await objects.original.read(id, generation);
    } catch (error) {
      if (!hasCode(error, 404) && !(error instanceof HttpError)) throw error;
      if (await photos.finish(owner, id, 'failed', generation)) {
        logEvent('thumbnail_source_unavailable', context, 'WARNING');
      }
      return;
    }
    let output: Buffer;
    try {
      output = await thumbnail(sourceBytes);
    } catch {
      if (await photos.finish(owner, id, 'failed', generation)) {
        logEvent('thumbnail_decode_failed', context, 'WARNING');
      }
      return;
    }

    // A conditional object write and Firestore transaction tolerate duplicate delivery.
    await objects.thumbnail.save(id, output);
    if (await photos.finish(owner, id, 'ready', generation)) {
      logEvent('thumbnail_ready', context);
      return;
    }
    const current = await photos.get(owner, id);
    if (!current || current.status === 'deleting' || current.status === 'failed') {
      await objects.thumbnail.remove(id);
    }
  };
}
