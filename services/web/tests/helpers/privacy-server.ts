/** PRIV-01: a made-up server for /users/me, with a renewal cookie. Every answer can be held. No real person or service. */
export const ANA = 'a0000000-0000-4000-8000-00000000000a';
export const BEN = 'b0000000-0000-4000-8000-00000000000b';
export const jwt = (sub: string, n = 1) => `h.${btoa(JSON.stringify({ sub, n }))}.s`;
export const DEFAULTS = { shareReadingProgress: true, shareLibrary: false, shareProfile: true, shareFragments: false, allowInsights: true };
const who = (auth?: string) => { try { return JSON.parse(atob(auth!.slice(7).split('.')[1])).sub as string; } catch { return null; } };
export const settle = async (n = 60) => { for (let i = 0; i < n; i += 1) await Promise.resolve(); };

export interface Seen { method: string; as: string | null; body: any; keepalive?: boolean }

export class PrivacyServer {
  stored: Record<string, Record<string, unknown>> = { [ANA]: { id: ANA, ...DEFAULTS }, [BEN]: { id: BEN, ...DEFAULTS } };
  seen: Seen[] = [];
  expired = new Set<string>();
  /** Whose renewal cookie the browser has, if any. */
  cookie: string | null = ANA;
  /** Changes one answer, before or instead of the change: return a Response-like object, throw, or undefined for the normal one. */
  interfere: (s: Seen, count: number) => any = () => undefined;
  /** The same, after the change has been made. */
  garble: (s: Seen, answer: any) => any = (_s, a) => a;
  private gates: Array<{ method: string; wait: Promise<void>; used: boolean }> = [];

  hold(method: string) {
    let open!: () => void; const g = { method, wait: new Promise<void>((r) => { open = r; }), used: false };
    this.gates.push(g);
    return { open, reached: () => g.used };
  }
  static reply = (status: number, data: unknown = {}) => ({ ok: status < 400, status, json: async () => data });

  fetch = (url: string, init: any = {}) => new Promise((resolve, reject) => {
    const stopped = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    init.signal?.addEventListener('abort', stopped);
    this.answer(String(url), init).then(resolve, reject);
  });
  private async answer(url: string, init: any) {
    const method = init.method ?? 'GET';
    if (url.endsWith('/auth/refresh')) return this.cookie ? PrivacyServer.reply(200, { accessToken: jwt(this.cookie, 2 + this.expired.size) }) : PrivacyServer.reply(401);
    const auth = init.headers?.Authorization; const as = who(auth);
    const seen: Seen = { method, as, body: init.body && JSON.parse(init.body), ...(init.keepalive ? { keepalive: true } : {}) }; this.seen.push(seen);
    const early = this.interfere(seen, this.seen.filter((s) => s.method === method).length);
    if (early !== undefined) { const r = await early; if (r) return r; }
    let answer: any;
    if (!as || this.expired.has(auth.slice(7))) answer = PrivacyServer.reply(401);
    else {
      if (method === 'PATCH') Object.assign(this.stored[as], seen.body);
      answer = PrivacyServer.reply(200, { ...this.stored[as] });
    }
    const g = this.gates.find((x) => !x.used && x.method === method);
    if (g) { g.used = true; await g.wait; }
    return this.garble(seen, answer);
  }
  changes() { return this.seen.filter((s) => s.method === 'PATCH').map((s) => [s.as, s.body]); }
}
