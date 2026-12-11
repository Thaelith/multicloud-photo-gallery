import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../server/app.js';
import {
  HttpError,
  maxBytes,
  uploadSignature,
  type Objects,
  type Photo,
  type PhotoStore,
} from '../server/photos.js';
import { processUpload } from '../server/worker.js';

const owner = 'a'.repeat(64);
const other = 'b'.repeat(64);
const key = 'test-only-hmac-key'.repeat(4);
const bucket = 'originals';

function fixture() {
  const metadata = new Map<string, Photo>();
  const originals = new Map<string, Buffer>();
  const thumbs = new Map<string, Buffer>();
  const uploads = new Map<string, Record<string, string>>();
  const photos: PhotoStore = {
    list: async (owner) =>
      [...metadata.entries()]
        .filter(([path]) => path.startsWith(owner + '/'))
        .map(([, photo]) => photo),
    get: async (owner, id) => metadata.get(owner + '/' + id),
    create: async (owner, photo) => {
      metadata.set(owner + '/' + photo.id, photo);
    },
    beginDelete: async (owner, id) => {
      const photo = metadata.get(owner + '/' + id);
      if (!photo) return false;
      metadata.set(owner + '/' + id, { ...photo, status: 'deleting' });
      return true;
    },
    remove: async (owner, id) => {
      metadata.delete(owner + '/' + id);
    },
    finish: async (owner, id, status, sourceGeneration) => {
      const photo = metadata.get(owner + '/' + id);
      if (!photo || photo.status !== 'processing') return false;
      metadata.set(owner + '/' + id, { ...photo, status, sourceGeneration });
      return true;
    },
  };
  const objects: Objects = {
    original: {
      save: async (id, bytes, _type, metadata) => {
        originals.set(id, bytes);
        uploads.set(id, metadata);
      },
      read: async (id) => {
        if (!originals.has(id)) throw { code: 404 };
        return originals.get(id)!;
      },
      remove: async (id) => {
        originals.delete(id);
      },
    },
    thumbnail: {
      save: async (id, bytes) => {
        if (!thumbs.has(id)) thumbs.set(id, bytes);
      },
      read: async (id) => thumbs.get(id)!,
      remove: async (id) => {
        thumbs.delete(id);
      },
    },
  };
  const app = createApp({
    photos,
    objects,
    bucket,
    key,
    origins: ['https://gallery.azurestaticapps.net'],
    verify: async (auth) => {
      if (!auth) throw new HttpError(401, 'Sign in to continue.');
      return auth === 'Bearer owner' ? owner : other;
    },
  });
  return {
    app,
    photos,
    objects,
    originals,
    thumbs,
    metadata,
    uploads,
    process: processUpload({ photos, objects, bucket, key }),
  };
}

function sample() {
  return sharp({ create: { width: 720, height: 360, channels: 3, background: '#24503b' } })
    .png()
    .toBuffer();
}

function upload(app: ReturnType<typeof createApp>, bytes: Buffer) {
  return request(app)
    .post('/api/photos')
    .auth('owner', { type: 'bearer' })
    .field('title', 'Green hills')
    .field('description', 'Late afternoon')
    .attach('image', bytes, 'test.jpg');
}

describe('Photo workflow', () => {
  it('reports API health without requiring sign-in', async () => {
    await request(fixture().app).get('/api/health').expect(200, { status: 'ok' });
  });

  it('checks upload content and size before writing data', async () => {
    const { app, metadata } = fixture();
    await upload(app, Buffer.from('not an image')).expect(422);
    await upload(app, Buffer.alloc(maxBytes + 1)).expect(413);
    const tooWide = await sharp({
      create: { width: 6001, height: 1, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    await upload(app, tooWide).expect(422);
    expect(metadata.size).toBe(0);
  });

  it('persists metadata, generates a thumbnail once, enforces ownership, and deletes both files', async () => {
    const gallery = fixture();
    const bytes = await sample();
    const { body } = await upload(gallery.app, bytes).expect(202);
    const id = body.id;
    expect(body).toMatchObject({ format: 'png', status: 'processing', title: 'Green hills' });
    const event = {
      bucket,
      name: id,
      size: String(bytes.length),
      generation: '1464445341947492',
      metadata: gallery.uploads.get(id),
    };
    const save = vi.spyOn(gallery.objects.thumbnail, 'save');
    await gallery.process('test-1', event);
    await gallery.process('test-1-duplicate', event);
    expect(save).toHaveBeenCalledTimes(1);
    expect(await sharp(gallery.thumbs.get(id)!).metadata()).toMatchObject({
      width: 600,
      height: 300,
      format: 'webp',
    });
    const ownerToken = { type: 'bearer' } as const;
    await request(gallery.app)
      .get('/api/photos')
      .auth('owner', ownerToken)
      .expect(200)
      .expect((res) => {
        expect(res.body[0].status).toBe('ready');
      });
    await request(gallery.app).get('/api/photos').expect(401);
    await request(gallery.app).get('/api/photos').auth('other', ownerToken).expect(200, []);
    await request(gallery.app)
      .get('/api/photos/' + id + '/original')
      .auth('other', ownerToken)
      .expect(404);
    await request(gallery.app)
      .delete('/api/photos/' + id)
      .auth('other', ownerToken)
      .expect(404);
    await request(gallery.app)
      .get('/api/photos/' + id + '/original')
      .auth('owner', ownerToken)
      .expect(200)
      .expect('Content-Type', /image\/png/);
    await request(gallery.app)
      .get('/api/photos/' + id + '/thumbnail')
      .auth('owner', ownerToken)
      .expect(200)
      .expect('Content-Type', /image\/webp/);
    await request(gallery.app)
      .delete('/api/photos/' + id)
      .auth('owner', ownerToken)
      .expect(204);
    await gallery.process('after-delete', event);
    expect(gallery.thumbs.size).toBe(0);
    expect(gallery.originals.size).toBe(0);
    expect(gallery.metadata.size).toBe(0);
  });

  it('refuses unsigned metadata and marks a bad or missing source failed', async () => {
    const gallery = fixture();
    const bytes = await sample();
    const { body } = await upload(gallery.app, bytes).expect(202);
    const event = {
      bucket,
      name: body.id,
      size: String(bytes.length),
      generation: '1',
      metadata: { owner },
    };
    await gallery.process('unsigned', event);
    expect(await gallery.photos.get(owner, body.id)).toMatchObject({ status: 'processing' });
    gallery.originals.delete(body.id);
    await gallery.process('missing', {
      ...event,
      metadata: { owner, signature: uploadSignature(key, bucket, body.id, owner) },
    });
    expect(await gallery.photos.get(owner, body.id)).toMatchObject({ status: 'failed' });
  });

  it('cleans up a thumbnail written during deletion', async () => {
    const gallery = fixture();
    const bytes = await sample();
    const { body } = await upload(gallery.app, bytes).expect(202);
    const save = gallery.objects.thumbnail.save;
    vi.spyOn(gallery.objects.thumbnail, 'save').mockImplementation(async (id, image) => {
      await gallery.photos.beginDelete(owner, id);
      await gallery.photos.remove(owner, id);
      await save(id, image);
    });
    await gallery.process('race', {
      bucket,
      name: body.id,
      size: String(bytes.length),
      generation: '1',
      metadata: gallery.uploads.get(body.id),
    });
    expect(gallery.thumbs.size).toBe(0);
  });

  it('marks hard upload failures and returns a safe error', async () => {
    const gallery = fixture();
    vi.spyOn(gallery.objects.original, 'save').mockRejectedValue(new Error('internal details'));
    const { body } = await upload(gallery.app, await sample()).expect(500);
    expect(body.error).not.toContain('internal details');
    expect([...gallery.metadata.values()][0].status).toBe('failed');
  });

  it('only returns CORS headers for configured frontend origins', async () => {
    const { app } = fixture();
    const allowed = await request(app)
      .options('/api/photos')
      .set('Origin', 'https://gallery.azurestaticapps.net')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(allowed.get('Access-Control-Allow-Origin')).toBe('https://gallery.azurestaticapps.net');
    const denied = await request(app)
      .options('/api/photos')
      .set('Origin', 'https://other.invalid')
      .set('Access-Control-Request-Method', 'POST');
    expect(denied.get('Access-Control-Allow-Origin')).toBeUndefined();
  });
});
