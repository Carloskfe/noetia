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

/**
 * What the key holds when nobody is signed in (SEC-01-R2). The key is written, never removed, once this version has used it:
 * an empty key means only that this version never ran here, and only then are an earlier version's keys read (PA-SEC-R1-02).
 */
const SIGNED_OUT = JSON.stringify({ v: RECORD_VERSION, state: 'signed-out' });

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
  /** The account as the server's answer names it, when it does. */
  user?: object | null;
}

/** The server's answer names more than one account, or none. Nothing was stored, and the session before is unchanged. */
export class InconsistentSessionError extends Error {
  constructor() {
    super('inconsistent session');
    this.name = 'InconsistentSessionError';
  }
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

const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/**
 * The ownership rule of a session (SEC-01-R2, PA-SEC-R1-01), the same at sign-in, renewal, in the stored record and when an
 * earlier version's keys are carried over. The access token must name an account (its `sub`, a UUID); the server issues the
 * refresh token as `<account>:<id>` (auth.controller.ts) and it must name the same one, or be absent; and if the server's
 * answer names the account (`user.id`), that too. The account, or null: then it does not become a session.
 * A consistency check of what the server issued, not authentication: the server decides who may do what.
 */
function ownerOf(accessToken: unknown, refreshToken: unknown, ...named: unknown[]): string | null {
  const account = accountOf(typeof accessToken === 'string' ? accessToken : null);
  if (account === null) return null;
  if (refreshToken !== null && refreshToken !== undefined) {
    const parts = typeof refreshToken === 'string' ? refreshToken.split(':') : [];
    if (parts.length !== 2 || parts[0] !== account || !parts[1]) return null;
  }
  return named.every((n) => n === undefined || n === account) ? account : null;
}

type Stored = { kind: 'session'; record: SessionRecord } | { kind: 'signed-out' } | { kind: 'invalid' };

/** What the key holds: a whole session that keeps the ownership rule, an explicit "nobody", or anything else. */
function parse(raw: string): Stored {
  try {
    const r = JSON.parse(raw) as Partial<SessionRecord> & { state?: unknown };
    if (r === null || typeof r !== 'object' || r.v !== RECORD_VERSION) return { kind: 'invalid' };
    if (r.state === 'signed-out' && Object.keys(r).length === 2) return { kind: 'signed-out' };
    const ok = text(r.accessToken) && (r.refreshToken === null || text(r.refreshToken)) && (r.userType === null || text(r.userType))
      && text(r.account) && ownerOf(r.accessToken, r.refreshToken, r.account) === r.account;
    return ok ? { kind: 'session', record: r as SessionRecord } : { kind: 'invalid' };
  } catch {
    return { kind: 'invalid' };
  }
}

/**
 * The first start of this version on a phone: a session kept by an earlier version, in three keys that may have been left half
 * written, is carried over only if it keeps the ownership rule. Either way the key is then written (the session, or "nobody"):
 * from that moment the earlier keys are never read again, whatever happens to them. If that write fails, nothing was carried
 * over, and the next start tries again: the migration did not happen.
 */
async function adoptLegacy(): Promise<SessionRecord | null> {
  const [accessToken, refreshToken, userType] = await Promise.all(Object.values(LEGACY).map((k) => AsyncStorage.getItem(k)));
  const account = ownerOf(accessToken, refreshToken);
  const record: SessionRecord | null = account !== null && text(accessToken)
    ? { v: RECORD_VERSION, accessToken, refreshToken: refreshToken ?? null, userType: text(userType) ? userType : null, account }
    : null;
  await AsyncStorage.setItem(SESSION_KEY, record ? JSON.stringify(record) : SIGNED_OUT);
  await removeLegacy().catch(() => {}); // left over: never read again
  return record;
}

const removeLegacy = () => Promise.all(Object.values(LEGACY).map((k) => AsyncStorage.removeItem(k)));

async function load(): Promise<SessionRecord | null> {
  const raw = await AsyncStorage.getItem(SESSION_KEY);
  if (raw === null) return adoptLegacy();
  const stored = parse(raw);
  if (stored.kind === 'session') return stored.record;
  // Unreadable, or not one owner: not used, and replaced by "nobody". Never removed, so that no earlier session comes back.
  // It holds credentials and nothing of the person's work. If the replacement fails it stays, unused.
  if (stored.kind === 'invalid') await AsyncStorage.setItem(SESSION_KEY, SIGNED_OUT).catch(() => {});
  return null;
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

/**
 * Forgets the session: the key says "nobody" (one write). If that write fails, the earlier version's keys are removed and then
 * the key itself, in that order, so that an empty key never finds an earlier session to carry over. Rejects if neither way
 * succeeded: the session may still be stored.
 */
async function erase(): Promise<void> {
  try {
    await AsyncStorage.setItem(SESSION_KEY, SIGNED_OUT);
  } catch (error) {
    try {
      await removeLegacy();
      await AsyncStorage.removeItem(SESSION_KEY);
    } catch {
      throw error;
    }
    return;
  }
  await removeLegacy().catch(() => {}); // never read again once the key is written
}

/** The account the server's answer names: undefined if it names none, so that only a different one is a contradiction. */
const userIdOf = (tokens: SessionTokens): unknown => (tokens.user && 'id' in tokens.user ? (tokens.user as { id: unknown }).id : undefined);

const write = (record: SessionRecord) => AsyncStorage.setItem(SESSION_KEY, JSON.stringify(record));

/**
 * Signs in. `attempt` is `sessionGeneration()` from before the credentials were sent: if the session changed
 * meanwhile, this answer is too late, nothing is stored, and the result is false.
 */
export function startSession(tokens: SessionTokens & { userType?: string | null }, attempt: number): Promise<boolean> {
  return inTurn(async () => {
    if (attempt !== generation) return false;
    const account = ownerOf(tokens.accessToken, tokens.refreshToken, userIdOf(tokens));
    if (account === null) throw new InconsistentSessionError(); // before anything changes: the session before stays as it was
    const mine = (generation += 1);
    // One write replaces the person before, whole. If it fails, the record before is still whole: it is removed.
    try {
      await write({
        v: RECORD_VERSION, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? null,
        userType: tokens.userType ?? null, account,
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
    const record = await load();
    if (record === null || record.accessToken !== session.accessToken) return false; // not the session it renews
    // The renewed tokens keep the ownership rule, and belong to the account of the session they renew.
    if (ownerOf(tokens.accessToken, tokens.refreshToken ?? record.refreshToken, userIdOf(tokens), record.account) === null) return false;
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
}

export function openOwner(): Owner {
  const at = generation;
  return {
    account: readSession().then((s) => (s.generation === at ? s.account : null)).catch(() => null),
    isCurrent: () => at === generation,
  };
}
