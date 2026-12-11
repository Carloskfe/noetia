/**
 * NEM-027 E-1A-I1-R1 (PA-I1-03), SIMULATED: the reader's session, the stored queue, the reconnection hook
 * and the API client together, over in-memory storage and a server that keeps the last write it processes.
 */
jest.mock('@react-native-async-storage/async-storage');

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { useNetworkSync } from '../../../src/hooks/useNetworkSync';
import { endSession, readSession, renewSession, sessionGeneration, startSession } from '../../../src/auth/token-storage';
import { HookHost } from '../../helpers/hook-host';

const ANA = 'a0000000-0000-4000-8000-00000000000a';
const BEN = 'b0000000-0000-4000-8000-00000000000b';
type Sync = typeof import('../../../src/offline/progress-sync');

let store: Record<string, string>;
let server: { values: Record<string, number>; log: string[]; online: boolean; held: Array<() => void> | null };
let reconnect: () => void;
let disconnect: () => void;
let host: HookHost<any>;
let openProgress: Sync['openProgress'];
let test = 0;
let book = '';
const jwt = (sub: string, iat = 0) => `h.${Buffer.from(JSON.stringify({ sub, iat })).toString('base64url')}.s`;
/**
 * As the app does it, through the session of SEC-01 (integration, SEC-01-I1): a sign-in, a sign-out, or, when the same
 * account is already signed in and the token is a later one, a renewal.
 */
const signIn = async (account: string | null, iat = 0, refreshToken?: string) => {
  if (account === null) return void (await endSession());
  const now = await readSession();
  if (iat > 0 && now.account === account) return void (await renewSession(now, { accessToken: jwt(account, iat) }));
  await startSession({ accessToken: jwt(account, iat), refreshToken }, sessionGeneration());
};
/** A session whose token names nobody, as an earlier version might have stored it. */
const signInAs = (accessToken: string) => startSession({ accessToken }, sessionGeneration());
const settle = async (ms = 0) => { for (let i = 0; i < 8; i += 1) await jest.advanceTimersByTimeAsync(ms / 8); };
const unsent = (account: string) => JSON.parse(store[`noetia_unsynced_progress_${account}`] ?? '[]');

beforeEach(async () => {
  jest.useFakeTimers();
  store = {};
  book = `book-${(test += 1)}`; // writers live as long as the app
  (AsyncStorage.getItem as jest.Mock).mockImplementation(async (k: string) => store[k] ?? null);
  (AsyncStorage.setItem as jest.Mock).mockImplementation(async (k: string, v: string) => { store[k] = v; });
  (AsyncStorage.removeItem as jest.Mock).mockImplementation(async (k: string) => { delete store[k]; });
  await signIn(ANA);
  server = { values: {}, log: [], online: true, held: null };
  global.fetch = jest.fn(async (url: string, init: any) => {
    if (!server.online) throw new Error('Network request failed');
    const account = JSON.parse(Buffer.from(init.headers.Authorization.split('.')[1], 'base64url').toString()).sub;
    const key = `${account}:${url.split('/books/')[1].split('/')[0]}`;
    const index = JSON.parse(init.body).phraseIndex;
    if (server.held) await new Promise<void>((r) => server.held!.push(r));
    server.values[key] = index;
    server.log.push(`${key}=${index}`);
    return { ok: true, status: 201, json: async () => ({}) };
  }) as any;
  let listener: (s: any) => void = () => {};
  (NetInfo.addEventListener as jest.Mock).mockImplementation((l: any) => { listener = l; return () => {}; });
  disconnect = () => { server.online = false; listener({ isConnected: false, isInternetReachable: false }); };
  reconnect = () => { server.online = true; listener({ isConnected: true, isInternetReachable: true }); };
  ({ openProgress } = require('../../../src/offline/progress-sync'));
  host = new HookHost(() => { useNetworkSync(); return null; }, {});
});
afterEach(() => {
  host.unmount();
  jest.useRealTimers();
});

it('stores a position before it is sent, and clears it once confirmed', async () => {
  const reader = openProgress(book);
  reader.record(5, 3000);
  await settle();
  expect(unsent(ANA)).toEqual([book]);
  expect(server.log).toEqual([]);
  await settle(3000);
  expect(server.values[`${ANA}:${book}`]).toBe(5);
  expect(unsent(ANA)).toEqual([]);
});

it('offline, then reconnected: the latest position is sent, once', async () => {
  disconnect();
  const reader = openProgress(book);
  reader.record(5, 0);
  await settle();
  reader.record(3, 0); // backward
  await settle();
  expect(unsent(ANA)).toEqual([book]);
  reconnect();
  await settle(100);
  expect(server.log).toEqual([`${ANA}:${book}=3`]);
  disconnect(); reconnect(); disconnect(); reconnect();
  await settle(100);
  expect(server.log).toHaveLength(1); // confirmed, so never replayed
  expect(unsent(ANA)).toEqual([]);
});

it('reconnecting repeatedly while the replay is under way sends once', async () => {
  disconnect();
  openProgress(book).record(5, 0);
  await settle();
  server.held = [];
  reconnect(); disconnect(); reconnect(); disconnect(); reconnect();
  await settle(100);
  expect(server.held).toHaveLength(1);
  server.held[0]();
  server.held = null;
  await settle(100);
  expect(server.log).toEqual([`${ANA}:${book}=5`]);
});

it('a position left by an earlier run of the app does not replace one of this run', async () => {
  const old = { account: ANA, bookId: book, chapterIndex: 0, phraseIndex: 4, updatedAt: 1, synced: false, intentId: 'old' };
  const { replayProgress } = require('../../../src/offline/progress-sync') as Sync;
  const reader = openProgress(book);
  reader.record(9, 3000);
  await settle();
  await replayProgress(old);
  expect(server.log).toEqual([`${ANA}:${book}=9`]);
});

it('an old confirmation arriving after a newer position leaves the newer one stored and unsent', async () => {
  server.held = [];
  const reader = openProgress(book);
  reader.record(5, 0);
  await settle();
  reader.record(6, 3000);
  await settle();
  server.held[0]();
  await settle();
  expect(unsent(ANA)).toEqual([book]);
  expect(JSON.parse(store[`noetia_progress_${ANA}_${book}`])).toMatchObject({ phraseIndex: 6, synced: false });
  await settle(3000);
  server.held[1]();
  await settle();
  expect(server.log).toEqual([`${ANA}:${book}=5`, `${ANA}:${book}=6`]);
  expect(unsent(ANA)).toEqual([]);
});

it('leaving the reader sends what is left, in order, and nothing can be added afterwards', async () => {
  server.held = [];
  const reader = openProgress(book);
  reader.record(5, 0);
  await settle();
  reader.record(6, 3000);
  reader.close();
  reader.record(99, 0);
  await settle(10000);
  expect(server.held).toHaveLength(1); // 6 waits for 5
  server.held[0]();
  await settle();
  server.held[1]();
  await settle();
  expect(server.log).toEqual([`${ANA}:${book}=5`, `${ANA}:${book}=6`]);
});

it('the same book opened again goes on in the same order', async () => {
  server.held = [];
  const first = openProgress(book);
  first.record(5, 0);
  await settle();
  first.close();
  openProgress(book).record(2, 0);
  await settle();
  expect(server.held).toHaveLength(1);
});

it('another account never receives the position, and it is still there when the first returns', async () => {
  disconnect();
  const reader = openProgress(book);
  reader.record(5, 0);
  await settle();
  await signIn(BEN);
  reader.record(6, 0); // the old reader is still on screen, and has lost its authority
  reconnect();
  await settle(100);
  expect(server.log).toEqual([]);
  expect(unsent(ANA)).toEqual([book]);
  expect(unsent(BEN)).toEqual([]);
  disconnect();
  await signIn(ANA); // signed in again
  reconnect();
  await settle(100);
  expect(server.log).toEqual([`${ANA}:${book}=5`]);
});

it('signing out during a request: it is finished for its own account, and the next one waits', async () => {
  server.held = [];
  const reader = openProgress(book);
  reader.record(5, 0);
  await settle();
  reader.record(6, 0);
  await signIn(null);
  server.held[0]();
  server.held = null;
  await settle(100);
  expect(server.log).toEqual([`${ANA}:${book}=5`]);
  expect(unsent(ANA)).toEqual([book]);
});

it('a token renewed for somebody else is not used', async () => {
  const real = global.fetch as jest.Mock;
  await signIn(ANA, 0, 'r');
  global.fetch = jest.fn(async (url: string, init: any) => {
    if (url.includes('/auth/refresh')) return { ok: true, json: async () => ({ accessToken: jwt(BEN) }) };
    if ((global.fetch as jest.Mock).mock.calls.length === 1) return { ok: false, status: 401, json: async () => ({}) };
    return real(url, init);
  }) as any;
  openProgress(book).record(5, 0);
  await settle(100);
  expect(server.log).toEqual([]);
  expect(unsent(ANA)).toEqual([book]);
});

const unresolved = () => JSON.parse(store.noetia_unresolved_progress ?? '[]').map((e: any) => [e.bookId, e.phraseIndex]);

it.each([['nobody signed in', null], ['a malformed token', 'opaque'], ['a token without a valid account id', jwt('ana')]])(
  '%s: the position is kept apart, never sent, and never given to whoever signs in next', async (_n, token) => {
    await endSession();
    if (token) await signInAs(token);
    disconnect();
    const reader = openProgress(book);
    reader.record(5, 0);
    reader.record(6, 0);
    await settle(100);
    expect(unresolved()).toEqual([[book, 6]]);
    await signIn(BEN);
    reader.record(7, 0); // this reader was not BEN's
    reader.close();
    reconnect(); disconnect(); reconnect();
    await settle(100);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(unresolved()).toEqual([[book, 6]]);
    expect(unsent(BEN)).toEqual([]);
    expect(JSON.stringify(store.noetia_unresolved_progress)).not.toContain('opaque');
  });

it('a position recorded while A was signed in stays A’s when B signs in before it was sent (SEC-01-I1)', async () => {
  const reader = openProgress(book);
  reader.record(5, 0); // accepted while A is signed in; the session of SEC-01 reads A's account before B's turn comes
  (AsyncStorage.getItem as jest.Mock).mockClear();
  await signIn(BEN);
  await settle(100);
  expect(server.log).toEqual([]); // not sent as B
  expect(unsent(BEN)).toEqual([]);
  expect(unsent(ANA)).toEqual([book]); // it waits for A
  expect(unresolved()).toEqual([]);
});

it('a renewed token of the same account keeps the reader going', async () => {
  const reader = openProgress(book);
  await settle();
  await signIn(ANA, 2);
  reader.record(5, 0);
  await settle(100);
  expect(server.log).toEqual([`${ANA}:${book}=5`]);
});

it('a confirmation that arrives after another account signed in clears only the entry it names', async () => {
  server.held = [];
  openProgress(book).record(5, 0);
  await settle();
  await signIn(null);
  await signIn(BEN);
  const ben = openProgress(book);
  ben.record(8, 5000);
  await settle();
  server.held[0]();
  await settle();
  expect(server.log).toEqual([`${ANA}:${book}=5`]);
  expect(unsent(ANA)).toEqual([]);
  expect(unsent(BEN)).toEqual([book]);
  expect(JSON.parse(store[`noetia_progress_${BEN}_${book}`])).toMatchObject({ account: BEN, phraseIndex: 8, synced: false });
});

it('offline, signed out, another account in and online: the first one keeps its place, and gets it later', async () => {
  disconnect();
  openProgress(book).record(5, 0);
  await settle();
  await signIn(null);
  await signIn(BEN);
  reconnect();
  await settle(100);
  expect(server.log).toEqual([]);
  expect(unsent(ANA)).toEqual([book]);
  disconnect();
  await signIn(null);
  await signIn(ANA, 9);
  reconnect();
  await settle(100);
  expect(server.log).toEqual([`${ANA}:${book}=5`]);
});

it('no token reaches a storage key or a progress entry', async () => {
  openProgress(book).record(5, 5000);
  await settle();
  const { noetia_session: session, ...rest } = store;
  const token: string = JSON.parse(session).accessToken;
  expect(token).toBeTruthy();
  token.split('.').slice(1, 2).forEach((part) => expect(JSON.stringify(rest)).not.toContain(part));
});

it('a full storage does not stop sending', async () => {
  (AsyncStorage.setItem as jest.Mock).mockRejectedValue(new Error('full'));
  openProgress(book).record(5, 0);
  await settle(100);
  expect(server.log).toEqual([`${ANA}:${book}=5`]);
});

it('a slow storage is waited for: what is sent is always stored first', async () => {
  let storeIt: () => void = () => {};
  (AsyncStorage.setItem as jest.Mock).mockImplementationOnce((k: string, v: string) => new Promise<void>((r) => { storeIt = () => { store[k] = v; r(); }; }));
  openProgress(book).record(5, 0);
  await settle(100);
  expect(global.fetch).not.toHaveBeenCalled();
  storeIt();
  await settle(100);
  expect(server.log).toEqual([`${ANA}:${book}=5`]);
});
