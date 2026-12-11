import { accountOf } from '../lib/account';
import { readSession, renewSession, Session, sessionGeneration, SessionTokens } from '../auth/token-storage';

const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

export interface RequestOptions {
  /** Send only while this account is signed in. Checked on the very token that is sent, also after a renewal. */
  account?: string;
}

const sessionChanged = () => Object.assign(new Error('account changed'), { code: 'SESSION_CHANGED' });

function buildHeaders(token: string | null, withBody = false): Record<string, string> {
  return {
    // Identifies this as a native client so the API returns the (rotating)
    // refresh token in the body instead of an httpOnly cookie.
    'X-Client-Type': 'mobile',
    ...(withBody ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function exchange(refreshToken: string): Promise<SessionTokens | null> {
  const res = await fetch(`${BASE_URL}/auth/refresh`, {
    method: 'POST',
    headers: buildHeaders(null, true),
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as Partial<SessionTokens> | null;
  return data?.accessToken ? { accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user } : null;
}

/**
 * Tells the server that a session which has already ended here is over, so that its refresh token is worth nothing.
 * It works with the tokens given to it, and never reads or changes what is stored. Best effort.
 */
export async function revokeSession({ accessToken, refreshToken }: Pick<Session, 'accessToken' | 'refreshToken'>): Promise<void> {
  if (!accessToken) return;
  const tell = (access: string, refresh?: string | null) => fetch(`${BASE_URL}/auth/logout`, {
    method: 'POST',
    headers: buildHeaders(access, true),
    body: JSON.stringify(refresh ? { refreshToken: refresh } : {}),
  });
  try {
    const res = await tell(accessToken, refreshToken);
    if (res.status !== 401 || !refreshToken) return;
    const renewed = await exchange(refreshToken); // the access token had expired: renewed only to say goodbye
    if (renewed) await tell(renewed.accessToken, renewed.refreshToken);
  } catch {
    // no connection: the token expires on the server by itself
  }
}

// De-dupe concurrent refreshes: on launch several requests can 401 at once with
// the expired access token; the refresh token rotates on use, so independent
// refreshes would invalidate each other — share one in-flight refresh instead.
// Only within one session: somebody who signs in meanwhile must not wait for, or receive, another person's.
let refreshInFlight: { generation: number; result: Promise<string | null> } | null = null;

/** A newer access token of the same session, or null. */
function renew(used: Session): Promise<string | null> {
  if (refreshInFlight?.generation === used.generation) return refreshInFlight.result;
  const flight = {
    generation: used.generation,
    result: (async () => {
      const now = await readSession();
      if (now.generation !== used.generation) return null;
      if (now.accessToken !== used.accessToken) return now.accessToken; // renewed while this answer was on its way
      if (!now.refreshToken) return null;
      const tokens = await exchange(now.refreshToken);
      if (!tokens) return null;
      if (await renewSession(now, tokens)) return tokens.accessToken;
      void revokeSession({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? null }); // nobody will use it
      return null;
    })()
      .catch(() => null)
      .finally(() => { if (refreshInFlight === flight) refreshInFlight = null; }),
  };
  refreshInFlight = flight;
  return flight.result;
}

async function handle<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) {
    throw Object.assign(new Error((data['message'] as string) ?? 'Request failed'), {
      status: res.status,
      data,
    });
  }
  return data as T;
}

/** A request belongs to the session it was made in, from the first attempt to the last. It is never sent for another one. */
async function request<T>(path: string, method: string, body?: unknown, withBody = false, { account }: RequestOptions = {}): Promise<T> {
  const session = await readSession();
  const send = (token: string | null) => {
    if (token !== null && session.generation !== sessionGeneration()) throw sessionChanged();
    if (account !== undefined && accountOf(token) !== account) throw sessionChanged();
    return fetch(`${BASE_URL}${path}`, {
      method,
      headers: buildHeaders(token, withBody),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  };

  let res = await send(session.accessToken);
  // Access token expired but the session is still valid → silently refresh once
  // and retry, so the user stays signed in without being bounced to login.
  if (res.status === 401 && !path.startsWith('/auth/') && session.accessToken !== null) {
    const token = await renew(session);
    if (token !== null) res = await send(token);
  }
  return handle<T>(res);
}

export const apiClient = {
  get<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return request<T>(path, 'GET', undefined, false, options);
  },

  post<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return request<T>(path, 'POST', body, true, options);
  },

  patch<T = unknown>(path: string, body: unknown, options?: RequestOptions): Promise<T> {
    return request<T>(path, 'PATCH', body, true, options);
  },

  delete<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return request<T>(path, 'DELETE', undefined, false, options);
  },
};
