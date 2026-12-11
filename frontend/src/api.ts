export const maxBytes = 5 * 1024 * 1024;

export interface Photo {
  id: string;
  title: string;
  description: string;
  format: 'jpeg' | 'png' | 'webp';
  createdAt: string;
  status: 'processing' | 'ready' | 'failed' | 'deleting';
}

export function createApi(token: () => Promise<string>) {
  const base = (import.meta.env.VITE_API_URL || 'http://localhost:8080').replace(/\/$/, '');
  async function request(path: string, options: RequestInit = {}) {
    const response = await fetch(base + '/api/photos' + path, {
      ...options,
      headers: { Authorization: 'Bearer ' + (await token()) },
      cache: 'no-store',
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.error ?? 'The gallery is unavailable. Try again in a moment.');
    }
    return response;
  }
  return {
    list: async (): Promise<Photo[]> => (await request('')).json(),
    upload: async (body: FormData): Promise<Photo> =>
      (await request('', { method: 'POST', body })).json(),
    image: async (id: string, variant: 'original' | 'thumbnail') =>
      (await request('/' + id + '/' + variant)).blob(),
    remove: async (id: string) => {
      await request('/' + id, { method: 'DELETE' });
    },
  };
}

export type GalleryApi = ReturnType<typeof createApi>;
