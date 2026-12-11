import type { Firestore } from '@google-cloud/firestore';
import { expect, it, vi } from 'vitest';
import { firestorePhotos } from '../server/cloud.js';
import type { Photo } from '../server/photos.js';

it('uses owner-scoped records and commits only valid Firestore status transitions', async () => {
  const photo: Photo = {
    id: 'photo-id',
    title: 'Test image',
    description: '',
    createdAt: '2026-12-11T10:00:00.000Z',
    size: 512,
    format: 'png',
    status: 'processing',
  };
  let status: Photo['status'] = 'processing';
  const snapshot = { exists: true, get: vi.fn(() => status) };
  const document = {
    create: vi.fn(),
    delete: vi.fn(),
    get: vi.fn(async () => ({ data: () => photo })),
  };
  const transaction = { get: vi.fn(async () => snapshot), update: vi.fn() };
  const nested = { doc: vi.fn(() => document) };
  const user = { collection: vi.fn(() => nested) };
  const users = { doc: vi.fn(() => user) };
  const database = {
    collection: vi.fn(() => users),
    runTransaction: vi.fn((run) => run(transaction)),
  };
  const photos = firestorePhotos(database as unknown as Firestore);
  await photos.create('verified-owner', photo);
  expect(database.collection).toHaveBeenCalledWith('users');
  expect(users.doc).toHaveBeenCalledWith('verified-owner');
  expect(user.collection).toHaveBeenCalledWith('photos');
  expect(nested.doc).toHaveBeenCalledWith(photo.id);
  expect(document.create).toHaveBeenCalledWith({
    ...photo,
    expiresAt: new Date('2027-01-25T10:00:00.000Z'),
  });
  expect(await photos.get('verified-owner', photo.id)).toEqual(photo);
  expect(await photos.finish('verified-owner', photo.id, 'ready', '2')).toBe(true);
  expect(transaction.update).toHaveBeenCalledWith(document, {
    status: 'ready',
    sourceGeneration: '2',
  });
  status = 'ready';
  expect(await photos.finish('verified-owner', photo.id, 'failed')).toBe(false);
  expect(await photos.beginDelete('verified-owner', photo.id)).toBe(true);
  expect(transaction.update).toHaveBeenLastCalledWith(document, { status: 'deleting' });
  await photos.remove('verified-owner', photo.id);
  expect(document.delete).toHaveBeenCalledOnce();
});
