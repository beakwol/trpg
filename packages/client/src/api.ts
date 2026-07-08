/** REST API 클라이언트 (인증/룸 메타/에셋 업로드, 기획서 §3.2) */
import type { ViewMode } from '@trpg/shared';

export const SERVER_URL: string = import.meta.env.VITE_SERVER_URL ?? 'http://localhost:2567';

export function assetUrl(path: string | null): string | null {
  if (!path) return null;
  return path.startsWith('/uploads') ? SERVER_URL + path : path;
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(SERVER_URL + path, {
    ...init,
    headers: {
      ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `http_${res.status}`);
  }
  return (await res.json()) as T;
}

export interface AuthResult {
  token: string;
  user?: { id: string; email: string; displayName: string };
  guestId?: string;
  nickname?: string;
}

export const api = {
  guest: (nickname: string) =>
    request<AuthResult>('/api/auth/guest', { method: 'POST', body: JSON.stringify({ nickname }) }),
  register: (email: string, password: string, displayName: string) =>
    request<AuthResult>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName }),
    }),
  login: (email: string, password: string) =>
    request<AuthResult>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  createRoom: (name: string, token: string, viewMode: ViewMode = 'top2d') =>
    request<{ id: string; code: string; name: string; viewMode: ViewMode }>(
      '/api/rooms',
      { method: 'POST', body: JSON.stringify({ name, viewMode }) },
      token,
    ),
  roomByCode: (code: string, token: string) =>
    request<{ id: string; code: string; name: string }>(`/api/rooms/code/${encodeURIComponent(code)}`, {}, token),
  myRooms: (token: string) =>
    request<{ id: string; code: string; name: string; createdAt: number }[]>('/api/rooms/mine', {}, token),
  uploadAsset: async (file: File, token: string) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ url: string }>('/api/assets', { method: 'POST', body: form }, token);
  },
};

/* ── 로컬 세션 (토큰 보관) ── */

export interface Session {
  token: string;
  name: string;
  kind: 'user' | 'guest';
}

export const session = {
  get(): Session | null {
    const token = localStorage.getItem('trpg.token');
    const name = localStorage.getItem('trpg.name');
    const kind = localStorage.getItem('trpg.kind') as 'user' | 'guest' | null;
    return token && name && kind ? { token, name, kind } : null;
  },
  set(s: Session) {
    localStorage.setItem('trpg.token', s.token);
    localStorage.setItem('trpg.name', s.name);
    localStorage.setItem('trpg.kind', s.kind);
  },
  clear() {
    localStorage.removeItem('trpg.token');
    localStorage.removeItem('trpg.name');
    localStorage.removeItem('trpg.kind');
  },
};
