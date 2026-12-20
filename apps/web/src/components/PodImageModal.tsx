import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ZoomIn, ZoomOut } from 'lucide-react';

export function PodImageModal({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    setStatus('loading');
  }, [src]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
      if (e.key === '-' || e.key === '_') setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))));
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const modal = (
    <div
      className="fixed inset-0 z-[2000] flex flex-col bg-[#0a2540]/92"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
    >
      <div
        className="relative z-10 flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-5"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="truncate text-sm font-semibold text-white">{alt}</p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-40"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            disabled={zoom <= 0.5 || status !== 'ready'}
            aria-label="Zoom out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-[3.5rem] text-center text-xs font-semibold text-white/80">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-40"
            onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
            disabled={zoom >= 4 || status !== 'ready'}
            aria-label="Zoom in"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="ml-1 grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div
        className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-auto p-4"
        onClick={(e) => e.stopPropagation()}
      >
        {status === 'loading' ? <p className="text-sm text-white/70">Loading photo…</p> : null}
        {status === 'error' ? (
          <div className="max-w-md space-y-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-5 text-center">
            <p className="text-sm font-semibold text-white">Could not load proof photo</p>
            <p className="break-all text-xs text-white/60">{src}</p>
            <a
              href={src}
              target="_blank"
              rel="noreferrer"
              className="inline-flex rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#0d3d82]"
            >
              Open image in new tab
            </a>
          </div>
        ) : null}
        <img
          src={src}
          alt={alt}
          className={`rounded-lg bg-black/20 object-contain shadow-2xl transition-[width] duration-150 ${
            status === 'ready' ? 'block' : 'pointer-events-none absolute opacity-0'
          }`}
          style={{
            width: `${Math.round(zoom * 100)}%`,
            maxWidth: 'min(960px, 100%)',
            maxHeight: 'calc(100dvh - 5.5rem)',
          }}
          draggable={false}
          onLoad={() => setStatus('ready')}
          onError={() => setStatus('error')}
        />
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
