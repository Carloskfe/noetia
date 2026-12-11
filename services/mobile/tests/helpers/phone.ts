/**
 * SEC-01: a phone and a server for tests. Storage outlives a restart of the app, program memory does not. Any storage or
 * network step can be held at a barrier and released in the order a test wants. Nothing here waits for time to pass.
 * All people, tokens and texts are made up.
 */
import * as React from 'react';

export const ANA = 'a0000000-0000-4000-8000-00000000000a';
export const BEN = 'b0000000-0000-4000-8000-00000000000b';
export const jwt = (sub: unknown, n = 0) => `h.${Buffer.from(JSON.stringify({ sub, n })).toString('base64url')}.s`;
export const who = (token: string | undefined | null): string => {
  try { return JSON.parse(Buffer.from(token!.split('.')[1], 'base64url').toString()).sub; } catch { return 'nobody'; }
};
export const settle = async (rounds = 80) => { for (let i = 0; i < rounds; i += 1) await Promise.resolve(); };

export interface Gate { open: () => void; reached: () => boolean }
interface Barrier extends Gate { matches: (step: string) => boolean; wait: Promise<void>; used: boolean }

export interface Sent { method: string; path: string; as: string; token: string; body: any }

export class Phone {
  store: Record<string, string> = {};
  sent: Sent[] = [];
  failing: (step: string) => boolean = () => false;
  /** Access tokens the server no longer accepts. */
  expired = new Set<string>();
  /** Refresh tokens it would accept, and whose they are. */
  refresh = new Map<string, string>();
  fragments: Array<{ id: string; owner: string; text: string }> = [];
  private barriers: Barrier[] = [];
  private issued = 0;
  /** Replaces the order of the steps by one of the test's own. */
  step: ((name: string) => Promise<void>) | null = null;

  /** The next step whose name contains `part` stops there until the gate is opened. Names: `get key`, `set key`, `remove key`, `POST /path` (arrives), `answer POST /path`. */
  /** `skip`: let that many matching steps pass first. */
  hold(part: string, skip = 0): Gate {
    let open!: () => void;
    let left = skip;
    const b: Barrier = { matches: (s) => s.includes(part) && left-- <= 0, wait: new Promise((r) => { open = r; }), used: false, open: () => open(), reached: () => b.used };
    this.barriers.push(b);
    return b;
  }
  private async pass(name: string) {
    const b = this.barriers.find((x) => !x.used && x.matches(name));
    if (b) { b.used = true; await b.wait; }
    if (this.step) await this.step(name);
    if (this.failing(name)) throw new Error(`storage failed: ${name}`);
  }

  storage = {
    getItem: async (k: string) => { await this.pass(`get ${k}`); return this.store[k] ?? null; },
    setItem: async (k: string, v: string) => { await this.pass(`set ${k}`); this.store[k] = v; },
    removeItem: async (k: string) => { await this.pass(`remove ${k}`); delete this.store[k]; },
  };

  issue(account: string) {
    const n = (this.issued += 1);
    const pair = { accessToken: jwt(account, n), refreshToken: `${account}:r${n}` };
    this.refresh.set(pair.refreshToken, account);
    return pair;
  }

  fetch = async (url: string, init: any) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    const token = init.headers.Authorization?.slice(7) ?? '';
    const name = `${init.method} ${path}`;
    this.sent.push({ method: init.method, path, as: who(token), token, body });
    const reply = (status: number, data: object = {}) => ({ ok: status < 400, status, json: async () => data });
    await this.pass(name);
    const result = this.answer(init.method, path, token, body, reply);
    await this.pass(`answer ${name}`);
    return result;
  };
  private answer(method: string, path: string, token: string, body: any, reply: (s: number, d?: object) => any) {
    if (path === '/auth/login') return reply(200, this.issue(body.email));
    if (path === '/auth/refresh') {
      const owner = this.refresh.get(body.refreshToken);
      if (!owner) return reply(401);
      this.refresh.delete(body.refreshToken);
      return reply(200, this.issue(owner));
    }
    if (!token || this.expired.has(token)) return reply(401);
    if (path === '/auth/logout') { this.refresh.delete(body?.refreshToken); return reply(200); }
    if (path === '/fragments' && method === 'POST') {
      const f = { id: `s${this.fragments.length + 1}`, owner: who(token), text: body.text };
      this.fragments.push(f);
      return reply(201, f);
    }
    if (path.startsWith('/fragments/') && method === 'DELETE') { this.fragments = this.fragments.filter((f) => f.id !== path.split('/')[2]); return reply(200); }
    // As on the real server, which has neither of these two.
    if (path === '/fragments' && method === 'GET') return reply(404);
    if (/^\/books\/[^/]+\/fragments$/.test(path) && method === 'POST') return reply(404);
    return reply(200, {});
  }

  /** Starts the app: fresh program memory, the same storage. Barriers nothing reached are gone; what waits at one waits for ever. */
  start() {
    this.barriers = this.barriers.filter((b) => b.used);
    jest.resetModules();
    jest.doMock('react', () => React); // the one the hook host drives
    jest.doMock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: this.storage }));
    global.fetch = this.fetch as any;
    /* eslint-disable @typescript-eslint/no-require-imports */
    const session = require('../../src/auth/token-storage') as typeof import('../../src/auth/token-storage');
    const { apiClient, revokeSession } = require('../../src/api/client') as typeof import('../../src/api/client');
    const fragments = require('../../src/offline/fragment-storage') as typeof import('../../src/offline/fragment-storage');
    const progress = require('../../src/offline/progress-storage') as typeof import('../../src/offline/progress-storage');
    const { syncSignedInAccount } = require('../../src/hooks/useNetworkSync') as typeof import('../../src/hooks/useNetworkSync');
    /** What the sign-in screens do. */
    const signIn = async (account: string) => {
      const attempt = session.sessionGeneration();
      return session.startSession(await apiClient.post<any>('/auth/login', { email: account }), attempt);
    };
    /** What the sign-out button does. */
    const signOut = async () => { const ended = await session.endSession(); const told = revokeSession(ended); return { ended, told }; };
    return { ...session, ...fragments, ...progress, api: apiClient, signIn, signOut, sync: syncSignedInAccount };
  }

  /** The session as stored: one record (SEC-01-R1). */
  record(): { accessToken: string; refreshToken: string | null; userType: string | null; account: string | null } | null {
    try { const r = JSON.parse(this.store.noetia_session ?? 'null'); return r && 'accessToken' in r ? r : null; } catch { return null; } // "nobody" is no record
  }
  tokens() { const r = this.record(); return { access: r?.accessToken ?? null, refresh: r?.refreshToken ?? null }; }
  /** Everything stored, as one text: to prove that something is nowhere. */
  dump() { return JSON.stringify(this.store); }
}

export const note = (text: string, over = {}) => ({ localId: `local_${text}`, bookId: 'b1', text, chapterIndex: 0, createdAt: 1, synced: false, ...over });
