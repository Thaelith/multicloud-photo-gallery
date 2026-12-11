import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { App } from './App';
import type { GalleryApi, Photo } from './api';
import { reportUpload } from './analytics';

vi.mock('./analytics', () => ({ reportUpload: vi.fn() }));
const signIn = vi.fn(async () => {});
const signOut = vi.fn(async () => {});
const photo: Photo = {
  id: 'demo',
  title: 'Green hills',
  description: '',
  format: 'png',
  status: 'processing',
  createdAt: '2026-12-11T10:00:00Z',
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('offers interactive Microsoft sign-in to a signed-out visitor', () => {
  render(<App signIn={signIn} />);
  fireEvent.click(screen.getByRole('button', { name: /sign in with microsoft/i }));
  expect(signIn).toHaveBeenCalledOnce();
});

it('shows an empty collection and submits a valid upload, then reports its format', async () => {
  const api: GalleryApi = {
    list: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([photo]),
    image: vi.fn(),
    upload: vi.fn().mockResolvedValue(photo),
    remove: vi.fn(),
  };
  render(<App signIn={signIn} signOut={signOut} api={api} />);
  await screen.findByText('Add your first photo');
  fireEvent.click(screen.getByRole('button', { name: /upload photo/i }));
  const modal = within(screen.getByRole('dialog'));
  fireEvent.change(modal.getByLabelText('Title'), { target: { value: 'Green hills' } });
  const input = modal.getByLabelText(/choose a photo/i) as HTMLInputElement;
  const file = new File(['test-photo'], 'private-name.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file] });
  // jsdom does not populate a FormData entry from an overridden input.files property.
  const OriginalFormData = FormData;
  const data = new OriginalFormData();
  data.set('title', 'Green hills');
  data.set('image', file);
  vi.stubGlobal(
    'FormData',
    vi.fn(function () {
      return data;
    }),
  );
  try {
    fireEvent.submit(modal.getByRole('button', { name: /upload photo/i }).closest('form')!);
    await screen.findByText('Green hills');
    expect(screen.getByText('Making thumbnail')).toBeTruthy();
    expect(api.upload).toHaveBeenCalledWith(data);
    expect(reportUpload).toHaveBeenCalledExactlyOnceWith('png');
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  } finally {
    vi.unstubAllGlobals();
  }
});
