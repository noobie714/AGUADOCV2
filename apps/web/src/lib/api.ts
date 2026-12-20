const API_BASE = import.meta.env.VITE_API_URL ?? '';

let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
  });

  if (res.status === 401 && !path.includes('/auth/login') && !path.includes('/auth/refresh')) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${accessToken}`);
      const retry = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: 'include',
        body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
      });
      return parseResponse<T>(retry);
    }
  }

  return parseResponse<T>(res);
}

function humanizeZodIssues(
  issues: Array<{ path?: (string | number)[]; message?: string; code?: string }>,
): string | null {
  if (!issues.length) return null;
  const labels: Record<string, string> = {
    otpCode: 'SMS verification code',
    phone: 'Phone',
    email: 'Email',
    username: 'Username',
    password: 'Password',
    fullName: 'Full name',
    address: 'Address',
    acceptTerms: 'Terms & Agreement',
  };
  const parts = issues.map((issue) => {
    const key = issue.path?.map(String).join('.') || '';
    let msg = issue.message || 'Invalid';
    if (key === 'otpCode' && (/required|undefined|invalid_type/i.test(msg) || issue.code === 'invalid_type')) {
      return 'Please verify your phone with the SMS code first';
    }
    if (/required|undefined|invalid_type/i.test(msg) && key) {
      msg = `${labels[key] || key} is required`;
    } else if (key) {
      msg = `${labels[key] || key}: ${msg}`;
    }
    return msg;
  });
  return parts.filter(Boolean).join(' · ') || null;
}

function formatApiErrorMessage(
  data: { error?: unknown; message?: unknown; details?: unknown },
  statusText: string,
) {
  const fromDetails = (() => {
    const d = data.details as
      | { formErrors?: string[]; fieldErrors?: Record<string, string[] | undefined> }
      | undefined;
    if (!d || typeof d !== 'object') return null;
    const parts: string[] = [];
    if (Array.isArray(d.formErrors)) parts.push(...d.formErrors.filter(Boolean));
    if (d.fieldErrors && typeof d.fieldErrors === 'object') {
      for (const [field, msgs] of Object.entries(d.fieldErrors)) {
        if (!msgs?.length) continue;
        const label =
          field === 'otpCode'
            ? 'SMS verification code'
            : field;
        parts.push(`${label}: ${msgs.join(', ')}`);
      }
    }
    return parts.length ? parts.join(' · ') : null;
  })();

  const looksLikeZodJson = (s: string) => /^\s*\[\s*\{/.test(s) && s.includes('"code"');

  const fromZodJson = (() => {
    for (const raw of [data.message, data.error]) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!looksLikeZodJson(trimmed)) continue;
      try {
        const parsed = JSON.parse(trimmed) as Array<{
          path?: (string | number)[];
          message?: string;
          code?: string;
          validation?: string;
        }>;
        if (Array.isArray(parsed)) {
          const humanized = humanizeZodIssues(parsed);
          if (humanized) {
            // Replace vague "Invalid" regex failures with clearer copy
            return humanized.replace(
              /Username:\s*Invalid/i,
              'Username: letters, numbers, and underscore only (no email)',
            );
          }
        }
      } catch {
        /* ignore */
      }
    }
    return null;
  })();

  const candidates = [fromZodJson, data.message, data.error, fromDetails, statusText]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim())
    .filter((v) => !looksLikeZodJson(v));

  // Fastify often sets error="Bad Request" and puts the real reason in message/details
  const specific = candidates.find((v) => !/^bad request$/i.test(v) && v !== 'Validation failed');
  if (specific) return specific;
  if (fromDetails) return fromDetails;
  if (fromZodJson) return fromZodJson;
  const validation = candidates.find((v) => v === 'Validation failed');
  if (validation) return fromDetails ? `${validation}: ${fromDetails}` : validation;
  return candidates[0] || statusText || 'Request failed';
}

async function parseResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') ?? '';
  const raw = await res.text();
  if (contentType.includes('text/html') || raw.trimStart().startsWith('<!DOCTYPE') || raw.trimStart().startsWith('<html')) {
    const hostinger404 = /This Page Does Not Exist|page_not_found/i.test(raw);
    throw new ApiError(
      res.status,
      hostinger404 || res.status === 503
        ? 'Node app is down or misconfigured. hPanel: type=other, Root directory=/, Build=build, Entry=server.js, then Redeploy + Restart. Check Runtime Logs.'
        : 'API is not running. On Hostinger use Node.js (not static React): type=other, root=/, build=build, entry=server.js.',
    );
  }
  let data: { error?: unknown; message?: unknown; details?: unknown } = {};
  try {
    data = raw ? (JSON.parse(raw) as { error?: unknown; message?: unknown; details?: unknown }) : {};
  } catch {
    throw new ApiError(res.status, 'Invalid API response (expected JSON).');
  }
  if (!res.ok) {
    throw new ApiError(res.status, formatApiErrorMessage(data, res.statusText), data.details);
  }
  return data as T;
}

async function tryRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { accessToken?: string };
    if (data.accessToken) {
      setAccessToken(data.accessToken);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function apiForm<T>(path: string, form: FormData): Promise<T> {
  const headers = new Headers();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: form,
  });
  return parseResponse<T>(res);
}
