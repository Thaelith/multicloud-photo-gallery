import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import multer from 'multer';
import { hasCode } from './cloud.js';
import {
  HttpError,
  logEvent,
  maxBytes,
  mediaTypes,
  photoIdPattern,
  uploadSignature,
  validateImage,
  type Objects,
  type Photo,
  type PhotoStore,
} from './photos.js';

interface Options {
  photos: PhotoStore;
  objects: Objects;
  bucket: string;
  key: string;
  origins: string[];
  verify: (auth?: string) => Promise<string>;
}

function field(value: unknown, max: number, label: string, required = false) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (
    (required && !normalized) ||
    normalized.length > max ||
    (value !== undefined && typeof value !== 'string')
  ) {
    throw new HttpError(400, `${label} must be ${required ? '1–' : 'at most '}${max} characters.`);
  }
  return normalized;
}

export function createApp({ photos, objects, bucket, key, origins, verify }: Options) {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !!origin && origins.includes(origin)),
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type'],
      maxAge: 600,
    }),
  );
  app.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/api', async (req, res, next) => {
    res.locals.owner = await verify(req.get('authorization'));
    next();
  });
  app.param('id', (_req, _res, next, id: string) => {
    next(photoIdPattern.test(id) ? undefined : new HttpError(404, 'Photo not found.'));
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes + 1, files: 1, fields: 2, parts: 4, fieldSize: 2048 },
  });

  app.get('/api/photos', async (_req, res) => {
    res.json(await photos.list(res.locals.owner));
  });

  app.post('/api/photos', upload.single('image'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a photo to upload.');
    const title = field(req.body.title, 80, 'Title', true);
    const description = field(req.body.description, 500, 'Description');
    const format = await validateImage(req.file.buffer);
    const owner: string = res.locals.owner;
    const photo: Photo = {
      id: randomUUID(),
      title,
      description,
      format,
      size: req.file.size,
      createdAt: new Date().toISOString(),
      status: 'processing',
    };
    await photos.create(owner, photo);
    try {
      await objects.original.save(photo.id, req.file.buffer, mediaTypes[format], {
        owner,
        signature: uploadSignature(key, bucket, photo.id, owner),
      });
    } catch (error) {
      // A create-only write can return 412 after an earlier attempt already committed it.
      if (!hasCode(error, 412)) {
        await photos.finish(owner, photo.id, 'failed');
        throw error;
      }
    }
    const current = await photos.get(owner, photo.id);
    if (!current || current.status === 'deleting') {
      await objects.original.remove(photo.id);
      throw new HttpError(409, 'This photo was deleted during upload.');
    }
    logEvent('photo_uploaded', { photoId: photo.id, format });
    res.status(202).json(photo);
  });

  for (const variant of ['original', 'thumbnail'] as const) {
    app.get('/api/photos/:id/' + variant, async (req, res) => {
      const photo = await photos.get(res.locals.owner, String(req.params.id));
      if (!photo || photo.status !== 'ready') throw new HttpError(404, 'Photo not found.');
      const bytes =
        variant === 'thumbnail'
          ? await objects.thumbnail.read(photo.id)
          : await objects.original.read(photo.id, photo.sourceGeneration);
      res.type(variant === 'thumbnail' ? 'image/webp' : mediaTypes[photo.format]).send(bytes);
    });
  }

  app.delete('/api/photos/:id', async (req, res) => {
    const owner: string = res.locals.owner;
    const id = req.params.id;
    if (!(await photos.beginDelete(owner, id))) throw new HttpError(404, 'Photo not found.');
    await Promise.all([objects.original.remove(id), objects.thumbnail.remove(id)]);
    await photos.remove(owner, id);
    res.sendStatus(204);
  });
  app.use((_req, _res, next) => {
    next(new HttpError(404, 'Endpoint not found.'));
  });
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) {
      _next(error);
      return;
    }
    let response = error;
    if (error instanceof multer.MulterError) {
      response =
        error.code === 'LIMIT_FILE_SIZE'
          ? new HttpError(413, 'Choose an image up to 5 MB.')
          : new HttpError(400, 'Upload one photo with a title and optional description.');
    } else if (hasCode(error, 404)) {
      response = new HttpError(404, 'Photo not found.');
    }
    if (!(response instanceof HttpError)) {
      logEvent('api_operation_failed', {}, 'ERROR');
      response = new HttpError(500, 'Could not complete the request. Please try again.');
    }
    res.status(response.status).json({ error: response.message });
  };
  app.use(handleError);
  return app;
}
