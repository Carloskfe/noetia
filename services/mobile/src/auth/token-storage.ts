/**
 * The session on this phone: who is signed in, and the only place that may change it (SEC-01).
 *
 * Two things decide, together:
 *  - the generation, in memory. It changes the moment a session begins or ends, and not when its token is renewed.
 *    Whoever holds an older one has lost every right to change the session.
 *  - one queue. Every change, and every read, waits for the change before it. Nobody sees half a session.
 *
 * Everything else asks through here. Nothing writes the keys below on its own.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { accountOf } from '../lib/account';

const KEYS = {
  TOKEN: 'noetia_access_token',
  REFRESH: 'noetia_refresh_token',
  USER_TYPE: 'noetia_user_type',
} as const;

export interface SessionTokens {
  accessToken: string;
  refreshToken?: string;
}

/** A session as it was at one moment. It keeps its generation, so it can be told when it is over. */
export interface Session {
  generation: number;
  accessToken: string | null;
  refreshToken: string | null;
  /** null: nobody is signed in, or the token does not say who. */
  account: string | null;
}

let generation = 0;
/** The generation whose tokens are in the storage. While it differs, what is stored belongs to nobody. */
let stored = 0;
let turn: Promise<unknown> = Promise.resolve();

function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const result = turn.then(run);
  turn = result.catch(() => {});
  return result;
}

/**
 * Changes whenever the signed-in account ends or is replaced, and not when its token is renewed.
 * Whatever was opened under another value has lost its authority.
 */
export const sessionGeneration = (): number => generation;

const NOBODY = { accessToken: null, refreshToken: null, account: null };

async function read(): Promise<Session> {
  if (stored !== generation) return { generation, ...NOBODY };
  const at = generation;
  const accessToken = await AsyncStorage.getItem(KEYS.TOKEN);
  const refreshToken = await AsyncStorage.getItem(KEYS.REFRESH);
  return { generation: at, accessToken, refreshToken, account: accountOf(accessToken) };
}

export const readSession = (): Promise<Session> => inTurn(read);

async function erase(): Promise<void> {
  // All of them, even if one fails: a second try has less to do.
  const results = await Promise.allSettled(Object.values(KEYS).map((key) => AsyncStorage.removeItem(key)));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
}

/**
 * Signs in. `attempt` is `sessionGeneration()` from before the credentials were sent: if the session changed
 * meanwhile, this answer is too late, nothing is stored, and the result is false.
 */
export function startSession(tokens: SessionTokens & { userType?: string | null }, attempt: number): Promise<boolean> {
  return inTurn(async () => {
    if (attempt !== generation) return false;
    const mine = (generation += 1);
    try {
      // The earlier person's keys go first. One person's access is never stored beside another's renewal.
      await erase();
      await AsyncStorage.setItem(KEYS.TOKEN, tokens.accessToken);
      if (tokens.refreshToken) await AsyncStorage.setItem(KEYS.REFRESH, tokens.refreshToken);
      if (tokens.userType) await AsyncStorage.setItem(KEYS.USER_TYPE, tokens.userType);
    } catch (error) {
      await erase().catch(() => {});
      throw error;
    }
    stored = mine;
    return generation === mine;
  });
}

/**
 * Signs out. From this call on nothing that belonged to the session has any effect, although the storage is
 * emptied a moment later. Returns the session that ended, so that the server can be told. Rejects if the phone
 * could not forget it: it would be back after a restart, so the caller must not pretend.
 */
export function endSession(): Promise<Session> {
  const ended = generation;
  const mine = (generation += 1);
  return inTurn(async () => {
    // Whatever is stored when our turn comes is what ends now, including a renewal that was just being written.
    const accessToken = await AsyncStorage.getItem(KEYS.TOKEN).catch(() => null);
    const refreshToken = await AsyncStorage.getItem(KEYS.REFRESH).catch(() => null);
    await erase();
    stored = mine;
    return { generation: ended, accessToken, refreshToken, account: accountOf(accessToken) };
  });
}

/** Stores renewed tokens of exactly this session. False: it is over, or they are somebody else's. Nothing is stored then. */
export function renewSession(session: Session, tokens: SessionTokens): Promise<boolean> {
  return inTurn(async () => {
    if (session.generation !== generation || stored !== generation) return false;
    if (session.account !== null && accountOf(tokens.accessToken) !== session.account) return false;
    // The server has already cancelled the old refresh token, so the new one goes first.
    if (tokens.refreshToken) await AsyncStorage.setItem(KEYS.REFRESH, tokens.refreshToken);
    await AsyncStorage.setItem(KEYS.TOKEN, tokens.accessToken);
    return session.generation === generation; // if not, the sign-out waiting behind us erases them
  });
}

export const getToken = (): Promise<string | null> => readSession().then((s) => s.accessToken);
export const getUserType = (): Promise<string | null> =>
  inTurn(async () => (stored === generation ? AsyncStorage.getItem(KEYS.USER_TYPE) : null));
export const isLoggedIn = (): Promise<boolean> => readSession().then((s) => s.accessToken !== null);

/** Who somebody is working for, fixed when their screen opens. It does not change with the session. */
export interface Owner {
  /** The account, or null if it could not be established. */
  account: Promise<string | null>;
  /** Is the session it was opened in still the one? */
  isCurrent: () => boolean;
}

export function openOwner(): Owner {
  const at = generation;
  return {
    account: readSession().then((s) => (s.generation === at ? s.account : null)).catch(() => null),
    isCurrent: () => at === generation,
  };
}
