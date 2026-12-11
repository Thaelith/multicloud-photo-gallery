import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, ImageSquare, Plus, SignOut, Trash, X } from '@phosphor-icons/react';
import { maxBytes, type GalleryApi, type Photo } from './api';
import { reportUpload } from './analytics';

const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const labels = {
  processing: 'Making thumbnail',
  ready: 'Ready',
  failed: 'Processing failed',
  deleting: 'Deletion pending',
};

function message(error: unknown) {
  if (error instanceof TypeError)
    return 'Could not reach the gallery. Check your connection and try again.';
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

function PhotoImage({
  api,
  photo,
  variant,
}: {
  api: GalleryApi;
  photo: Photo;
  variant: 'original' | 'thumbnail';
}) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl = '';
    let active = true;
    api.image(photo.id, variant).then(
      (blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [api, photo.id, variant]);
  return url ? (
    <img src={url} alt={photo.title} />
  ) : (
    <span className="image-placeholder">{failed ? 'Image unavailable' : 'Loading image…'}</span>
  );
}

function UploadForm({
  api,
  onUpload,
  close,
}: {
  api: GalleryApi;
  onUpload: (photo: Photo) => void;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filename, setFilename] = useState('');
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get('image');
    if (!(file instanceof File) || !file.size || file.size > maxBytes) {
      setError('Choose an image up to 5 MB.');
      return;
    }
    if (!String(data.get('title')).trim()) {
      setError('Enter a title.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const photo = await api.upload(data);
      reportUpload(photo.format);
      onUpload(photo);
      close();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={upload} className="upload-form">
      <label className="file-picker">
        <ImageSquare size={27} />
        <span>{filename || 'Choose a photo'}</span>
        <small>JPEG, PNG, or WebP · up to 5 MB</small>
        <input
          name="image"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          required
          onChange={(event) => setFilename(event.target.files?.[0]?.name ?? '')}
        />
      </label>
      <label>
        Title
        <input name="title" required maxLength={80} autoComplete="off" />
      </label>
      <label>
        Description <small>(optional)</small>
        <textarea name="description" maxLength={500} rows={3} />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="secondary" onClick={close} disabled={busy}>
          Cancel
        </button>
        <button type="submit" disabled={busy}>
          {busy ? 'Uploading…' : 'Upload photo'}
        </button>
      </div>
    </form>
  );
}

function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="modal-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="modal-header">
        <h2 id="modal-title">{title}</h2>
        <button className="icon-button" aria-label="Close" onClick={close}>
          <X size={21} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function PhotoDetails({
  api,
  photo,
  removed,
}: {
  api: GalleryApi;
  photo: Photo;
  removed: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove() {
    setBusy(true);
    try {
      await api.remove(photo.id);
      removed();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="details">
      {photo.status === 'ready' && <PhotoImage api={api} photo={photo} variant="original" />}
      <p className="caption">
        {dateLabel.format(new Date(photo.createdAt))} · {labels[photo.status]}
      </p>
      {photo.description && <p className="description">{photo.description}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {confirm ? (
        <div className="delete-confirm">
          <p>Delete this photo and its thumbnail?</p>
          <div className="actions">
            <button className="secondary" disabled={busy} onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button className="danger" disabled={busy} onClick={() => void remove()}>
              {busy ? 'Deleting…' : 'Delete photo'}
            </button>
          </div>
        </div>
      ) : (
        <button className="secondary" onClick={() => setConfirm(true)}>
          <Trash size={18} /> Delete photo
        </button>
      )}
    </div>
  );
}

function Gallery({ api }: { api: GalleryApi }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [upload, setUpload] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [notice, setNotice] = useState('');
  const pending = photos.some((photo) => photo.status === 'processing');
  const active = photos.find((photo) => photo.id === selected);
  const revision = useRef(0);
  const reload = useCallback(async () => {
    const request = ++revision.current;
    try {
      const result = await api.list();
      if (request !== revision.current) return;
      setPhotos(result);
      setError('');
    } catch (error) {
      if (request === revision.current) setError(message(error));
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void reload();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [pending, reload]);
  function uploaded(photo: Photo) {
    setPhotos((current) => [photo, ...current]);
    setNotice('Photo uploaded. The thumbnail is being generated.');
    void reload();
  }
  return (
    <main className="shell">
      <section className="gallery-heading">
        <div>
          <h1>Your photos</h1>
          <p>
            {loading
              ? 'Loading collection…'
              : `${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}`}
          </p>
        </div>
        <button onClick={() => setUpload(true)}>
          <Plus size={20} /> Upload photo
        </button>
      </section>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}{' '}
          <button className="secondary" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      )}
      {loading && <div className="skeleton tile-media" aria-label="Loading photos" />}
      {!loading && !error && !photos.length && (
        <section className="empty">
          <ImageSquare size={48} weight="light" />
          <h2>Add your first photo</h2>
          <p>Upload an image to start your collection.</p>
        </section>
      )}
      <ul className="photo-grid">
        {photos.map((photo) => (
          <li key={photo.id}>
            <button className="tile" onClick={() => setSelected(photo.id)}>
              <span className="tile-media">
                {photo.status === 'ready' ? (
                  <PhotoImage api={api} photo={photo} variant="thumbnail" />
                ) : (
                  <span className="image-placeholder">
                    <ImageSquare size={36} weight="light" />
                    {labels[photo.status]}
                  </span>
                )}
              </span>
              <span className="tile-title">{photo.title}</span>
              <span className="caption">{dateLabel.format(new Date(photo.createdAt))}</span>
            </button>
          </li>
        ))}
      </ul>
      {upload && (
        <Modal title="Upload photo" close={() => setUpload(false)}>
          <UploadForm api={api} onUpload={uploaded} close={() => setUpload(false)} />
        </Modal>
      )}
      {active && (
        <Modal title={active.title} close={() => setSelected(undefined)}>
          <PhotoDetails
            api={api}
            photo={active}
            removed={() => {
              setSelected(undefined);
              setPhotos((current) => current.filter((photo) => photo.id !== active.id));
              setNotice('Photo deleted.');
              void reload();
            }}
          />
        </Modal>
      )}
    </main>
  );
}

export function App({
  api,
  loading,
  initialError,
  signIn,
  signOut,
}: {
  api?: GalleryApi;
  loading?: boolean;
  initialError?: string;
  signIn: () => Promise<void>;
  signOut?: () => Promise<void>;
}) {
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  async function authenticate(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="site-header">
        <div className="shell header-content">
          <span className="brand">
            <ImageSquare weight="duotone" size={28} /> Multi-Cloud Gallery
          </span>
          {api && signOut && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void authenticate(signOut)}
            >
              <SignOut size={19} /> Sign out
            </button>
          )}
        </div>
      </header>
      {(error || initialError) && (
        <p className="shell error top-error" role="alert">
          {error ?? initialError}
        </p>
      )}
      {api ? (
        <Gallery api={api} />
      ) : (
        <main className="shell landing">
          <div className="landing-mark">
            <ImageSquare size={56} weight="light" />
          </div>
          <h1>
            Your private
            <br />
            photo gallery.
          </h1>
          <p>Sign in with Microsoft to upload and view your photos.</p>
          <button disabled={loading || busy} onClick={() => void authenticate(signIn)}>
            {loading ? 'Loading gallery…' : busy ? 'Connecting…' : 'Sign in with Microsoft'}
            <ArrowRight size={20} />
          </button>
        </main>
      )}
    </>
  );
}
