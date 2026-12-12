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

/**
 * The whole session is ONE record under ONE key, written by one call (SEC-01-R1). Two keys could be left half
 * written by a crash or a failed write; one key holds its old value or its new one. That is how the installed
 * storage behaves (an SQLite transaction on Android, atomic file writes on iOS); its documentation does not promise it.
 */
const SESSION_KEY = 'noetia_session';
const RECORD_VERSION = 1;

/** Where earlier versions kept the session, in three keys. Read once to carry a coherent session over, then removed. */
const LEGACY = {
  TOKEN: 'noetia_access_token',
  REFRESH: 'noetia_refresh_token',
  USER_TYPE: 'noetia_user_type',
} as const;

interface SessionRecord {
  v: typeof RECORD_VERSION;
  accessToken: string;
  refreshToken: string | null;
  userType: string | null;
  /** The account its access token names, written with it. A record whose token names another one is not used. */
  account: string | null;
}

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
/** Told, at once, whenever the generation changes (SEC-01-I2). Nothing else: no tokens, no account. */
const watchers = new Set<() => void>();
function generationChanged(): void {
  [...watchers].forEach((watcher) => {
    try { watcher(); } catch { /* one watcher cannot keep the others from hearing it */ }
  });
}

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

const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** The stored record, if it is whole and says one thing. Anything else is no session. */
function parse(raw: string | null): SessionRecord | null {
  if (raw === null) return null;
  try {
    const r = JSON.parse(raw) as Partial<SessionRecord>;
    const ok = r !== null && typeof r === 'object' && r.v === RECORD_VERSION && text(r.accessToken)
      && (r.refreshToken === null || text(r.refreshToken)) && (r.userType === null || text(r.userType))
      && (r.account ?? null) === accountOf(r.accessToken);
    return ok ? (r as SessionRecord) : null;
  } catch {
    return null;
  }
}

/**
 * A session kept by an earlier version, in three keys that may have been left half written. It is carried over only if
 * the refresh token belongs to the account of the access token: the server issues them as `<account>:<id>`. This is a
 * consistency check, nothing more. Otherwise there is no session, and the person signs in again.
 */
async function adoptLegacy(): Promise<SessionRecord | null> {
  const [accessToken, refreshToken, userType] = await Promise.all(Object.values(LEGACY).map((k) => AsyncStorage.getItem(k)));
  if (accessToken === null && refreshToken === null && userType === null) return null;
  const account = accountOf(accessToken);
  const coherent = text(accessToken) && account !== null && (refreshToken === null || refreshToken.split(':')[0] === account);
  const record: SessionRecord | null = coherent
    ? { v: RECORD_VERSION, accessToken, refreshToken, userType: text(userType) ? userType : null, account }
    : null;
  if (record) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(record)); // the record first: a crash now leaves it
  await removeLegacy();
  return record;
}

const removeLegacy = () => Promise.all(Object.values(LEGACY).map((k) => AsyncStorage.removeItem(k)));

async function load(): Promise<SessionRecord | null> {
  const raw = await AsyncStorage.getItem(SESSION_KEY);
  if (raw === null) return adoptLegacy();
  const record = parse(raw);
  // Unreadable, or a token of one account beside the name of another: not used, and not kept. It holds credentials and nothing of the person's work.
  if (record === null) await AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
  return record;
}

async function read(): Promise<Session> {
  if (stored !== generation) return { generation, ...NOBODY };
  const at = generation;
  const record = await load();
  return record
    ? { generation: at, accessToken: record.accessToken, refreshToken: record.refreshToken, account: record.account }
    : { generation: at, ...NOBODY };
}

export const readSession = (): Promise<Session> => inTurn(read);

/** Removes the session, all of it, also an earlier version's keys. A second try, after a failure, has less to do. */
async function erase(): Promise<void> {
  const results = await Promise.allSettled([AsyncStorage.removeItem(SESSION_KEY), removeLegacy()]);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
}

const write = (record: SessionRecord) => AsyncStorage.setItem(SESSION_KEY, JSON.stringify(record));

/**
 * Signs in. `attempt` is `sessionGeneration()` from before the credentials were sent: if the session changed
 * meanwhile, this answer is too late, nothing is stored, and the result is false.
 */
export function startSession(tokens: SessionTokens & { userType?: string | null }, attempt: number): Promise<boolean> {
  return inTurn(async () => {
    if (attempt !== generation) return false;
    const mine = (generation += 1);
    generationChanged();
    // One write replaces the person before, whole. If it fails, the record before is still whole: it is removed.
    try {
      await write({
        v: RECORD_VERSION, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? null,
        userType: tokens.userType ?? null, account: accountOf(tokens.accessToken),
      });
      await removeLegacy().catch(() => {}); // an earlier version's, if any were left: never read once a record exists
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
  generationChanged();
  return inTurn(async () => {
    // Whatever is stored when our turn comes is what ends now, including a renewal that was just being written.
    const record = await load().catch(() => null);
    await erase();
    stored = mine;
    const { accessToken = null, refreshToken = null } = record ?? {};
    return { generation: ended, accessToken, refreshToken, account: accountOf(accessToken) };
  });
}

/** Stores renewed tokens of exactly this session. False: it is over, or they are somebody else's. Nothing is stored then. */
export function renewSession(session: Session, tokens: SessionTokens): Promise<boolean> {
  return inTurn(async () => {
    if (session.generation !== generation || stored !== generation) return false;
    if (session.account !== null && accountOf(tokens.accessToken) !== session.account) return false;
    const record = await load();
    if (record === null || record.accessToken !== session.accessToken) return false; // not the session it renews
    // Both tokens in one write. The server has cancelled the old refresh token: if this write is lost, the next
    // renewal fails and the person signs in again. No mixture, and nothing of anybody else.
    await write({ ...record, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? record.refreshToken });
    return session.generation === generation; // if not, the sign-out waiting behind us erases them
  });
}

export const getToken = (): Promise<string | null> => readSession().then((s) => s.accessToken);
export const getUserType = (): Promise<string | null> =>
  inTurn(async () => (stored === generation ? (await load())?.userType ?? null : null));
export const isLoggedIn = (): Promise<boolean> => readSession().then((s) => s.accessToken !== null);

/** Who somebody is working for, fixed when their screen opens. It does not change with the session. */
export interface Owner {
  /** The account, or null if it could not be established. */
  account: Promise<string | null>;
  /** Is the session it was opened in still the one? */
  isCurrent: () => boolean;
  /**
   * Calls `ended` once, at the moment the session it was opened in ends or is replaced; at once if it already has.
   * Not when its token is renewed. Returns the way to stop listening.
   */
  onEnd: (ended: () => void) => () => void;
}

export function openOwner(): Owner {
  const at = generation;
  return {
    account: readSession().then((s) => (s.generation === at ? s.account : null)).catch(() => null),
    isCurrent: () => at === generation,
    onEnd: (ended) => {
      if (at !== generation) {
        ended();
        return () => {};
      }
      const watcher = () => {
        if (at === generation) return;
        watchers.delete(watcher);
        ended();
      };
      watchers.add(watcher);
      return () => { watchers.delete(watcher); };
    },
  };
}
