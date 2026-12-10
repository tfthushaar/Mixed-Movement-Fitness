import * as SecureStore from '../../core/secureStore';

/**
 * The gym account: sign-in and calls to the gym's Supabase project over plain HTTPS (auth, the REST
 * API, database functions and edge functions). A small client of our own keeps the app light and
 * works the same on phones and the web. Values in app/.env are public by design; access is decided
 * by row level security on the server.
 */
export const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';
/** Where the member web app is published, for links people share. */
export const MEMBER_APP_URL = (process.env.EXPO_PUBLIC_MEMBER_APP_URL ?? '').replace(/\/+$/, '');

/** False in builds without a gym server configured: gym features stay out of sight. */
export const gymCloud = SUPABASE_URL !== '' && SUPABASE_KEY !== '';

const SESSION_KEY = 'metakai.gymSession';
const TIMEOUT_MS = 20_000;

export interface Session {
  accessToken: string;
  refreshToken: string;
  /** Milliseconds since 1970 when the access token stops working. */
  expiresAt: number;
  userId: string;
  email: string;
}

/** A failure with a message fit to show the person. */
export class GymError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

let session: Session | null = (() => {
  try {
    const raw = SecureStore.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
})();

export const currentSession = () => session;

async function saveSession(next: Session | null) {
  session = next;
  if (next) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(next));
  else await SecureStore.deleteItemAsync(SESSION_KEY);
}

async function request(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch {
    throw new GymError('No connection. Your changes are saved and will sync when you’re back online.');
  } finally {
    clearTimeout(timer);
  }
}

/** Turns an error reply from any part of Supabase into one plain sentence. */
async function failure(res: Response): Promise<GymError> {
  const body = await res.json().catch(() => null);
  const raw: string = body?.error_description ?? body?.msg ?? body?.message ?? body?.error ?? '';
  let message = typeof raw === 'string' ? raw : '';
  if (/invalid login credentials/i.test(message)) message = 'That phone number, email or password isn’t right.';
  else if (res.status === 401 || /jwt/i.test(message)) message = 'Please sign in again.';
  else if (res.status === 429 && !message) message = 'Too many tries. Wait a minute and try again.';
  else if (!message || res.status >= 500) message = message && res.status < 500 ? message : 'The gym server had a problem. Try again shortly.';
  return new GymError(message, res.status);
}

function sessionFrom(data: { access_token: string; refresh_token: string; expires_in: number; user: { id: string; email?: string } }): Session {
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    userId: data.user.id,
    email: data.user.email ?? '',
  };
}

/** Signs in with the address the server knows the person by (see signInName). */
export async function signIn(email: string, password: string): Promise<Session> {
  const res = await request(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw await failure(res);
  const next = sessionFrom(await res.json());
  await saveSession(next);
  return next;
}

/** Starts a sign-in from tokens the server issued (the one-tap demo). */
export async function adoptSession(data: { access_token: string; refresh_token: string; expires_in: number; user: { id: string; email?: string } }): Promise<Session> {
  const next = sessionFrom(data);
  await saveSession(next);
  return next;
}

let refreshing: Promise<Session | null> | null = null;

/** A valid access token, refreshed when it is about to expire. Null when signed out. */
async function token(): Promise<string | null> {
  if (!session) return null;
  if (session.expiresAt - Date.now() > 60_000) return session.accessToken;
  // Several calls at once share one refresh, since a refresh token can only be used once.
  refreshing ??= (async () => {
    try {
      const res = await request(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session!.refreshToken }),
      });
      if (res.status === 400 || res.status === 401) {
        // The sign-in was revoked or expired for good.
        await saveSession(null);
        onSignedOut?.();
        return null;
      }
      if (!res.ok) return session;
      const next = sessionFrom(await res.json());
      await saveSession(next);
      return next;
    } finally {
      refreshing = null;
    }
  })();
  return (await refreshing)?.accessToken ?? null;
}

/** Called when the server ends the sign-in, so the app can show the welcome screen again. */
let onSignedOut: (() => void) | null = null;
export const whenSignedOut = (fn: () => void) => {
  onSignedOut = fn;
};

/** Ends the sign-in. `remote: false` when the account is already gone and the server can't sign it out. */
export async function signOut(remote = true) {
  const t = session?.accessToken;
  await saveSession(null);
  if (t && remote) await request(`${SUPABASE_URL}/auth/v1/logout`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${t}` } }).catch(() => {});
}

async function headers(extra: Record<string, string> = {}, anonymous = false): Promise<Record<string, string>> {
  const t = anonymous ? null : await token();
  if (!anonymous && !t) throw new GymError('Please sign in again.', 401);
  return { apikey: SUPABASE_KEY, Authorization: `Bearer ${t ?? SUPABASE_KEY}`, 'Content-Type': 'application/json', ...extra };
}

/** GET from the REST API, e.g. rest('messages?select=*&order=created_at.desc'). */
export async function rest<T>(path: string): Promise<T> {
  const res = await request(`${SUPABASE_URL}/rest/v1/${path}`, { headers: await headers() });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

/**
 * POST, PATCH or DELETE on the REST API. `upsertOn` merges rows that already exist, or with
 * `ignoreExisting` leaves them as they are.
 */
export async function write(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, upsertOn?: string, ignoreExisting = false): Promise<void> {
  const url = `${SUPABASE_URL}/rest/v1/${path}${upsertOn ? `${path.includes('?') ? '&' : '?'}on_conflict=${upsertOn}` : ''}`;
  const prefer = ['return=minimal', ...(upsertOn ? [ignoreExisting ? 'resolution=ignore-duplicates' : 'resolution=merge-duplicates'] : [])].join(',');
  const res = await request(url, { method, headers: await headers({ Prefer: prefer }), body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw await failure(res);
}

/** Calls a database function. `anonymous` is for the join screen, before anyone signs in. */
export async function rpc<T>(name: string, args: Record<string, unknown> = {}, anonymous = false): Promise<T> {
  const res = await request(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: await headers({}, anonymous), body: JSON.stringify(args) });
  if (!res.ok) throw await failure(res);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Calls an edge function. */
export async function fn<T>(name: string, body: Record<string, unknown>, anonymous = false): Promise<T> {
  const res = await request(`${SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', headers: await headers({}, anonymous), body: JSON.stringify(body) });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

/**
 * The address the server knows a member by: their email, or their phone number written as an
 * address (the join function does the same), so people can sign in with whichever they joined with.
 */
export function signInName(identifier: string): string {
  const id = identifier.trim().toLowerCase();
  if (id.includes('@')) return id;
  const digits = id.replace(/[^\d]/g, '');
  return `${digits.length === 10 ? `91${digits}` : digits}@phone.metakai.app`;
}

/** A public URL for a file in the gym's storage, such as its logo. */
export const publicFile = (path: string) => `${SUPABASE_URL}/storage/v1/object/public/${path}`;
