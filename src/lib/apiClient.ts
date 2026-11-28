import { auth } from './firebase.ts';

let inMemoryIdToken: string | null = null;

export function setInMemoryToken(token: string | null) {
  inMemoryIdToken = token;
}

export async function getFreshToken(): Promise<string> {
  const user = auth.currentUser;
  if (user) {
    const fresh = await user.getIdToken();
    inMemoryIdToken = fresh;
    return fresh;
  }
  if (inMemoryIdToken) return inMemoryIdToken;
  throw new Error('Not authenticated');
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await getFreshToken();
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errBody: { error?: string; pendingActivation?: boolean } = {};
    try {
      errBody = await res.json();
    } catch {
      errBody = { error: `Request failed with status ${res.status}` };
    }
    const err = new Error(errBody.error || `HTTP ${res.status}`) as Error & {
      status?: number;
      pendingActivation?: boolean;
    };
    err.status = res.status;
    err.pendingActivation = errBody.pendingActivation;
    throw err;
  }

  return (await res.json()) as T;
}

export async function apiDownload(url: string, filename: string) {
  const token = await getFreshToken();
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Failed to download file');
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}
