const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/**
 * Resolve upload / media URLs for img src.
 * Legacy `/uploads/...` → `/api/uploads/...` (Hostinger routes `/api` to Node).
 * When VITE_API_URL is set, prefixes absolute API origin.
 */
export function mediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('data:')) return url;

  // Absolute URLs that still use legacy /uploads/ must be rewritten for Hostinger.
  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      if (parsed.pathname.startsWith('/uploads/')) {
        parsed.pathname = `/api${parsed.pathname}`;
        return parsed.toString();
      }
      return url;
    } catch {
      return url;
    }
  }

  let path = url.startsWith('/') ? url : `/${url}`;
  if (path.startsWith('/uploads/')) {
    path = `/api${path}`;
  }
  return API_BASE ? `${API_BASE}${path}` : path;
}
