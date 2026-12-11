import { Firestore } from '@google-cloud/firestore';
import { Storage } from '@google-cloud/storage';
import type { Objects, Photo, PhotoStore } from './photos.js';

export function firestorePhotos(db = new Firestore()): PhotoStore {
  const collection = (owner: string) => db.collection('users').doc(owner).collection('photos');
  const ref = (owner: string, id: string) => collection(owner).doc(id);
  return {
    async list(owner) {
      const result = await collection(owner).orderBy('createdAt', 'desc').limit(100).get();
      return result.docs.map((doc) => {
        const photo = doc.data() as Photo;
        return {
          id: photo.id,
          title: photo.title,
          description: photo.description,
          format: photo.format,
          size: photo.size,
          createdAt: photo.createdAt,
          status: photo.status,
        };
      });
    },
    async get(owner, id) {
      return (await ref(owner, id).get()).data() as Photo | undefined;
    },
    async create(owner, photo) {
      const expiresAt = new Date(Date.parse(photo.createdAt) + 45 * 24 * 60 * 60 * 1000);
      await ref(owner, photo.id).create({ ...photo, expiresAt });
    },
    async beginDelete(owner, id) {
      const doc = ref(owner, id);
      return db.runTransaction(async (tx) => {
        const snapshot = await tx.get(doc);
        if (!snapshot.exists) return false;
        if (snapshot.get('status') !== 'deleting') tx.update(doc, { status: 'deleting' });
        return true;
      });
    },
    async remove(owner, id) {
      await ref(owner, id).delete();
    },
    async finish(owner, id, status, generation) {
      const doc = ref(owner, id);
      return db.runTransaction(async (tx) => {
        const snapshot = await tx.get(doc);
        if (snapshot.get('status') !== 'processing') return false;
        tx.update(doc, generation ? { status, sourceGeneration: generation } : { status });
        return true;
      });
    },
  };
}

export function hasCode(error: unknown, code: number) {
  return (
    typeof error === 'object' && error !== null && 'code' in error && Number(error.code) === code
  );
}

export function storageObjects(
  originalBucket: string,
  thumbnailBucket: string,
  storage = new Storage(),
): Objects {
  const original = (id: string, generation?: string) =>
    storage.bucket(originalBucket).file(id, { generation });
  const thumb = (id: string) => storage.bucket(thumbnailBucket).file(id + '.webp');
  return {
    original: {
      save: (id, bytes, contentType, metadata) =>
        original(id).save(bytes, {
          resumable: false,
          metadata: { contentType, metadata },
          preconditionOpts: { ifGenerationMatch: 0 },
        }),
      read: async (id, generation) => (await original(id, generation).download())[0],
      remove: async (id) => {
        await original(id).delete({ ignoreNotFound: true });
      },
    },
    thumbnail: {
      async save(id, bytes) {
        try {
          await thumb(id).save(bytes, {
            resumable: false,
            contentType: 'image/webp',
            preconditionOpts: { ifGenerationMatch: 0 },
          });
        } catch (error) {
          if (!hasCode(error, 412)) throw error;
        }
      },
      read: async (id) => (await thumb(id).download())[0],
      remove: async (id) => {
        await thumb(id).delete({ ignoreNotFound: true });
      },
    },
  };
}

export function runtimeConfig() {
  const { ORIGINAL_BUCKET, THUMBNAIL_BUCKET, UPLOAD_HMAC_KEY } = process.env;
  if (!ORIGINAL_BUCKET || !THUMBNAIL_BUCKET || !UPLOAD_HMAC_KEY || UPLOAD_HMAC_KEY.length < 43) {
    throw new Error('Set both bucket names and inject the upload HMAC secret from Secret Manager.');
  }
  return {
    photos: firestorePhotos(),
    objects: storageObjects(ORIGINAL_BUCKET, THUMBNAIL_BUCKET),
    bucket: ORIGINAL_BUCKET,
    key: UPLOAD_HMAC_KEY,
  };
}
