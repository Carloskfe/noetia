/** PRIV-01. The numbers are those of the mission brief, section 8. Expected results come from the brief. */
import { ANSWER_LIMIT_MS, PRIVACY_KEYS, PrivacyPreferences, PrivacyState } from '../../../lib/privacy-preferences';
import { ANA, BEN, DEFAULTS, jwt, PrivacyServer, settle } from '../../helpers/privacy-server';

let server: PrivacyServer;
let seen: PrivacyState[];
const { reply } = PrivacyServer;
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('access_token', jwt(ANA));
  server = new PrivacyServer(); global.fetch = server.fetch as any; seen = [];
});
const later: Array<() => void> = [];
const afterNext = (f: () => void) => later.push(f);
afterEach(() => { jest.useRealTimers(); later.splice(0).forEach((f) => f()); });
const open = async () => { const p = new PrivacyPreferences((s) => seen.push(s)); await p.load(); return p; };
const insights = (p: PrivacyPreferences) => p.current.entries!.allowInsights;
/** Was "saved" ever said while the server did not hold it? */
const saidSaved = () => seen.some((s) => s.entries?.allowInsights.phase === 'saved');

describe('what is stored', () => {
  it('(1) is asked for with the session of the app, and shown as it is', async () => {
    Object.assign(server.stored[ANA], { allowInsights: false, shareLibrary: true });
    const p = await open();
    expect(server.seen).toEqual([{ method: 'GET', as: ANA, body: undefined }]);
    expect(PRIVACY_KEYS.map((k) => p.current.entries![k].confirmed)).toEqual([true, true, true, false, false]);
    expect(p.current.entries!.allowInsights).toEqual({ confirmed: false, wanted: null, phase: 'idle' });
  });

  it.each([
    ['no connection', () => { throw new TypeError('offline'); }], ['an error of the server', () => reply(500)], ['nothing', () => reply(200, null)],
    ['something unreadable', () => ({ ok: true, status: 200, json: async () => { throw new Error('x'); } })],
    ['a preference missing', () => reply(200, { id: ANA, ...DEFAULTS, allowInsights: undefined })], ['a preference that is no yes or no', () => reply(200, { id: ANA, ...DEFAULTS, allowInsights: null })],
    ['the values of somebody else', () => reply(200, { id: BEN, ...DEFAULTS })],
  ])('is not invented when the answer is %s; it can be asked for again', async (_n, answer) => {
    server.interfere = answer as any;
    const p = await open();
    expect(p.current).toEqual({ status: 'failed', entries: null });
    await p.choose('allowInsights', false); // nothing to change yet
    expect(server.changes()).toEqual([]);
    server.interfere = () => undefined;
    await p.load();
    expect(p.current.status).toBe('ready');
  });
});

describe('a change', () => {
  it('(2, 3) is "saving" until the server holds it, then "saved", and still there after opening again', async () => {
    const p = await open(); const gate = server.hold('PATCH');
    const done = p.choose('allowInsights', false); await settle();
    expect(insights(p)).toEqual({ confirmed: true, wanted: false, phase: 'saving' });
    expect(saidSaved()).toBe(false);
    gate.open(); await done;
    expect(insights(p)).toEqual({ confirmed: false, wanted: null, phase: 'saved' });
    expect(server.changes()).toEqual([[ANA, { allowInsights: false }]]);
    expect(server.seen.find((s) => s.method === 'PATCH')!.keepalive).toBe(true); // also if the page is closed at once
    expect(insights(await open()).confirmed).toBe(false);
  });

  it.each([[400], [403], [404], [409], [422], [429]])('(4, 13) refused with %i: said so, and the value is the one before', async (status) => {
    const p = await open(); server.interfere = (s) => (s.method === 'PATCH' ? reply(status) : undefined);
    await p.choose('allowInsights', false);
    expect(insights(p)).toEqual({ confirmed: true, wanted: null, phase: 'rejected' });
    expect(saidSaved()).toBe(false);
  });

  it.each([['no connection', () => { throw new TypeError('offline'); }], ['500', () => reply(500)], ['502', () => reply(502)], ['408', () => reply(408)]])(
    '(5, 13) %s, and nothing can be looked up either: nobody knows', async (_n, answer) => {
      const p = await open(); server.interfere = answer as any;
      await p.choose('allowInsights', false);
      expect(insights(p)).toEqual({ confirmed: true, wanted: null, phase: 'unconfirmed' });
      expect(saidSaved()).toBe(false);
    });

  it('(5) the answer was lost, but the change had arrived: looked up, and then it is saved', async () => {
    const p = await open(); server.garble = (s, a) => { if (s.method === 'PATCH') throw new TypeError('connection lost'); return a; };
    await p.choose('allowInsights', false);
    expect(insights(p)).toEqual({ confirmed: false, wanted: null, phase: 'saved' });
    expect(server.stored[ANA].allowInsights).toBe(false);
  });

  it('(5) the change did not arrive: not certain, because it may still be on its way', async () => {
    const p = await open(); server.interfere = (s) => { if (s.method === 'PATCH') throw new TypeError('offline'); return undefined; };
    await p.choose('allowInsights', false);
    expect(insights(p)).toEqual({ confirmed: true, wanted: null, phase: 'unconfirmed' });
  });

  it.each([
    ['an empty object', () => reply(200, {}), 'saved'], ['no body', () => reply(204, null), 'saved'],
    ['the value of somebody else', () => reply(200, { id: BEN, ...DEFAULTS, allowInsights: false }), 'saved'],
  ])('a completed request is not a confirmation: %s is looked up first', async (_n, answer, phase) => {
    const p = await open(); server.garble = (s, a) => (s.method === 'PATCH' ? answer() : a);
    await p.choose('allowInsights', false);
    expect(server.seen.map((s) => s.method)).toEqual(['GET', 'PATCH', 'GET']);
    expect(insights(p).phase).toBe(phase);
  });

  it('the server says yes but keeps the old value: that is a refusal', async () => {
    const p = await open(); server.interfere = (s) => (s.method === 'PATCH' ? reply(200, { id: ANA, ...DEFAULTS }) : undefined);
    await p.choose('allowInsights', false);
    expect(insights(p)).toEqual({ confirmed: true, wanted: null, phase: 'rejected' });
  });

  it('no answer at all: after a while it says that nobody knows', async () => {
    const p = await open(); jest.useFakeTimers();
    server.interfere = () => new Promise(() => {});
    const done = p.choose('allowInsights', false); await settle();
    await jest.advanceTimersByTimeAsync(ANSWER_LIMIT_MS - 1);
    expect(insights(p).phase).toBe('saving');
    await jest.advanceTimersByTimeAsync(ANSWER_LIMIT_MS + 2); await done;
    expect(insights(p).phase).toBe('unconfirmed');
  });

  it('one preference does not touch another, and several can be saved at once', async () => {
    const p = await open(); const gate = server.hold('PATCH');
    const first = p.choose('allowInsights', false); await settle();
    await p.choose('shareLibrary', true);
    expect(p.current.entries!.shareLibrary.phase).toBe('saved');
    expect(insights(p).phase).toBe('saving');
    gate.open(); await first;
    expect(p.current.entries!.shareLibrary).toEqual({ confirmed: true, wanted: null, phase: 'saved' });
    expect(server.stored[ANA]).toMatchObject({ allowInsights: false, shareLibrary: true });
  });
});

describe('several changes of one preference', () => {
  it('(11) only one request at a time; the newest wish is the last one sent, and the one shown', async () => {
    const p = await open(); const gate = server.hold('PATCH');
    const done = p.choose('allowInsights', false); await settle();
    for (const v of [true, false, true, false, true]) void p.choose('allowInsights', v);
    await settle();
    expect(server.changes()).toHaveLength(1);
    gate.open(); await done;
    expect(server.changes().map(([, b]) => (b as any).allowInsights)).toEqual([false, true]);
    expect(insights(p)).toEqual({ confirmed: true, wanted: null, phase: 'saved' });
    expect(server.stored[ANA].allowInsights).toBe(true);
  });

  it('(11, 12) an answer to an older wish neither ends the newer one nor shows its value', async () => {
    const p = await open(); const gate = server.hold('PATCH');
    const done = p.choose('allowInsights', false); await settle();
    void p.choose('allowInsights', true); await settle(); seen = [];
    gate.open(); await done;
    expect(seen.map((s) => [s.entries!.allowInsights.wanted ?? s.entries!.allowInsights.confirmed]).every(([shown]) => shown === true)).toBe(true);
    expect(seen.slice(0, -1).every((s) => s.entries!.allowInsights.phase === 'saving')).toBe(true);
  });

  it('back to what the server surely holds: nothing more is sent', async () => {
    const p = await open(); const gate = server.hold('PATCH');
    const done = p.choose('allowInsights', false); await settle();
    void p.choose('allowInsights', true); void p.choose('allowInsights', false);
    gate.open(); await done;
    expect(server.changes()).toHaveLength(1);
    expect(insights(p).phase).toBe('saved');
  });

  it('(4) the first is refused while the person has gone back: nothing is wrong, and nothing is claimed', async () => {
    const p = await open(); let refuse!: (r: unknown) => void;
    server.interfere = (s, n) => (s.method === 'PATCH' && n === 1 ? new Promise((r) => { refuse = r; }) : undefined);
    const done = p.choose('allowInsights', false); await settle(); void p.choose('allowInsights', true);
    refuse(reply(403)); await done;
    expect(server.changes()).toHaveLength(1);
    expect(insights(p)).toEqual({ confirmed: true, wanted: null, phase: 'idle' });
  });

  it('(5, 12) after an uncertain first one the newest is sent in any case', async () => {
    const p = await open();
    server.interfere = (s, n) => { if (s.method === 'PATCH' && n === 1) throw new TypeError('offline'); return undefined; };
    const done = p.choose('allowInsights', false); void p.choose('allowInsights', true); await done;
    expect(server.changes().map(([, b]) => (b as any).allowInsights)).toEqual([false, true]);
    expect(insights(p)).toEqual({ confirmed: true, wanted: null, phase: 'saved' });
  });
});

describe('the session', () => {
  it('(6, 7) expired: renewed once, and the change is saved for the same person', async () => {
    const p = await open(); server.expired.add(jwt(ANA));
    await p.choose('allowInsights', false);
    expect(server.changes().map(([as]) => as)).toEqual([ANA, ANA]);
    expect(insights(p).phase).toBe('saved');
    expect(localStorage.getItem('access_token')).not.toBe(jwt(ANA));
  });

  it('(6, 8) expired and not renewable: the session ended, nothing is called saved, and the page is not left', async () => {
    const p = await open(); server.expired.add(jwt(ANA)); server.cookie = null; const before = window.location.href;
    const moved: string[] = []; const real = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { get href() { return before; }, set href(v: string) { moved.push(v); } } });
    afterNext(() => Object.defineProperty(window, 'location', { configurable: true, value: real }));
    await p.choose('allowInsights', false);
    expect(p.current).toEqual({ status: 'ended', entries: null });
    expect(saidSaved()).toBe(false);
    expect(server.stored[ANA].allowInsights).toBe(true);
    expect(window.location.href).toBe(before);
    expect(moved).toEqual([]);
  });

  it('(10) somebody else signs in while the values are being loaded: they are not shown', async () => {
    const gate = server.hold('GET');
    const p = new PrivacyPreferences((s) => seen.push(s)); const loading = p.load(); await settle();
    localStorage.setItem('access_token', jwt(BEN)); gate.open(); await loading;
    expect(p.current).toEqual({ status: 'ended', entries: null });
    expect(seen.some((s) => s.entries !== null)).toBe(false);
  });

  it('(8) the same when opening', async () => {
    server.expired.add(jwt(ANA)); server.cookie = null;
    expect((await open()).current).toEqual({ status: 'ended', entries: null });
  });

  it.each([['nobody', null], ['an unreadable session', 'opaque']])('%s signed in: nothing is asked for', async (_n, token) => {
    if (token) localStorage.setItem('access_token', token); else localStorage.removeItem('access_token');
    expect((await open()).current.status).toBe('ended');
    expect(server.seen).toEqual([]);
  });

  it('(9) signing out while it is being saved: the values disappear, and nothing is claimed', async () => {
    const p = await open(); const gate = server.hold('PATCH');
    const done = p.choose('allowInsights', false); await settle();
    localStorage.removeItem('access_token'); gate.open(); await done;
    expect(p.current).toEqual({ status: 'ended', entries: null });
    expect(saidSaved()).toBe(false);
  });

  it('(10) somebody else signs in meanwhile: their preferences are not changed, read or shown', async () => {
    const p = await open(); server.expired.add(jwt(ANA)); server.cookie = BEN;
    const done = p.choose('allowInsights', false);
    localStorage.setItem('access_token', jwt(BEN)); await done;
    expect(server.stored[BEN]).toEqual({ id: BEN, ...DEFAULTS });
    expect(server.changes().filter(([as]) => as === BEN)).toEqual([]);
    expect(p.current).toEqual({ status: 'ended', entries: null });
    seen = []; await p.choose('allowInsights', false); await p.load();
    expect(server.seen.filter((s) => s.as === BEN)).toEqual([]);
  });

  it('(10) the renewal brings back somebody else: refused', async () => {
    const p = await open(); server.expired.add(jwt(ANA)); server.cookie = BEN;
    await p.choose('allowInsights', false);
    expect(server.changes().filter(([as]) => as === BEN)).toEqual([]);
    expect(p.current.status).toBe('ended');
  });

  it('(10) an answer about somebody else, in the middle of it, confirms nothing', async () => {
    const p = await open(); server.garble = () => reply(200, { id: BEN, ...DEFAULTS, allowInsights: false });
    await p.choose('allowInsights', false);
    expect(insights(p)).toEqual({ confirmed: true, wanted: null, phase: 'unconfirmed' });
  });
});
