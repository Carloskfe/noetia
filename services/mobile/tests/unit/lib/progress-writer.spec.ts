/**
 * NEM-027 E-1A-I1-R1 (PA-I1-03): the order of progress writes, against a server that behaves like the
 * real one: it keeps whatever it processes last. Runs on both platforms; only the import paths differ.
 */
import * as fs from 'fs';
import * as path from 'path';
import { ProgressIntent, ProgressWriter, SEND_LIMIT_MS } from '../../../src/lib/progress-writer';
import { createPhraseNavigator } from '../../../src/lib/phrase-navigation';
import { assessPlace, historicalPlace, playbackBundle, textPlaceUnconfirmed, textPosition } from '../../../src/lib/playback/reader-playback';

/** The legacy endpoint: last write wins, no order, no condition. */
class LegacyServer {
  value: number | null = null;
  log: number[] = [];
  requests: Array<{ phraseIndex: number; process: () => void; answer: () => void; lose: () => void }> = [];
  send = ({ phraseIndex }: ProgressIntent) => new Promise<void>((resolve, reject) => {
    const process = () => { this.value = phraseIndex; this.log.push(phraseIndex); };
    this.requests.push({ phraseIndex, process, answer: () => { process(); resolve(); }, lose: () => reject(new Error('network')) });
  });
  get sent() { return this.requests.map((r) => r.phraseIndex); }
}

const settle = async (ms = 0) => { await jest.advanceTimersByTimeAsync(ms); };
let server: LegacyServer;
let pending: ProgressIntent[];
let confirmed: ProgressIntent[];
const create = (s = server) => new ProgressWriter({ send: s.send, onPending: (i) => pending.push({ ...i }), onConfirmed: (i) => confirmed.push({ ...i }) });

beforeEach(() => {
  jest.useFakeTimers();
  server = new LegacyServer();
  pending = [];
  confirmed = [];
});
afterEach(() => jest.useRealTimers());

it('both copies are byte-identical', () => {
  const repo = path.resolve(__dirname, '../../../../..');
  const read = (p: string) => fs.readFileSync(path.join(repo, p));
  expect(read('services/web/lib/progress-writer.ts').equals(read('services/mobile/src/lib/progress-writer.ts'))).toBe(true);
});

describe('ProgressWriter', () => {
  it('two quick updates: one request, with the later one, after the first delay', async () => {
    const w = create();
    w.record(5, 2000);
    await settle(1500);
    w.record(6, 2000);
    await settle(499);
    expect(server.sent).toEqual([]);
    await settle(1);
    expect(server.sent).toEqual([6]);
  });

  it('never two requests at once; what was passed over meanwhile is not sent', async () => {
    const w = create();
    w.record(5, 0);
    w.record(6, 0);
    w.record(7, 0);
    await settle();
    expect(server.sent).toEqual([5]);
    server.requests[0].answer();
    await settle();
    expect(server.sent).toEqual([5, 7]);
    server.requests[1].answer();
    await settle();
    expect(server.value).toBe(7);
    expect(w.idle).toBe(true);
  });

  it('backward is as new as forward', async () => {
    const w = create();
    w.record(90, 0);
    w.record(10, 0);
    server.requests[0].answer();
    await settle();
    server.requests[1].answer();
    await settle();
    expect(server.log).toEqual([90, 10]);
  });

  it('a late confirmation names the old position, and leaves the newer one unsent', async () => {
    const w = create();
    w.record(5, 0);
    w.record(6, 5000);
    server.requests[0].answer();
    await settle();
    expect(confirmed.map((i) => i.phraseIndex)).toEqual([5]);
    expect(confirmed[0].id).toBe(pending[0].id);
    expect(pending[1].id).not.toBe(pending[0].id);
    expect(w.idle).toBe(false);
  });

  it('a failed position is not retried in a loop, and goes out on the next occasion', async () => {
    const w = create();
    w.record(5, 0);
    server.requests[0].lose();
    await settle(60000);
    expect(server.sent).toEqual([5]);
    expect(w.idle).toBe(false);
    void w.flush();
    expect(server.sent).toEqual([5, 5]);
  });

  it('a failed position is replaced by a newer one', async () => {
    const w = create();
    w.record(5, 0);
    w.record(3, 0);
    server.requests[0].lose();
    await settle();
    expect(server.sent).toEqual([5, 3]);
  });

  it('flush tells whether the latest position is on the server', async () => {
    const w = create();
    w.record(5, 1000);
    const first = w.flush();
    server.requests[0].lose();
    expect(await first).toBe(false);
    const second = w.flush();
    server.requests[1].answer();
    expect(await second).toBe(true);
    expect(await w.flush()).toBe(true);
    expect(server.sent).toEqual([5, 5]);
  });

  it('a request that never answers does not block newer positions for ever', async () => {
    const w = create();
    w.record(5, 0);
    w.record(6, 0);
    await settle(SEND_LIMIT_MS - 1);
    expect(server.sent).toEqual([5]);
    await settle(1);
    expect(server.sent).toEqual([5, 6]);
  });

  it('a given-up request that finishes after a newer one is answered by sending the newer one again', async () => {
    const w = create();
    w.record(5, 0);
    w.record(6, 0);
    await settle(SEND_LIMIT_MS);
    server.requests[1].answer();
    await settle();
    server.requests[0].answer();
    expect(server.value).toBe(5); // overwritten, for now
    await settle();
    expect(server.sent).toEqual([5, 6, 6]);
    server.requests[2].answer();
    await settle();
    expect(server.value).toBe(6);
    expect(w.idle).toBe(true);
    expect(pending.map((i) => i.phraseIndex)).toEqual([5, 6, 6]); // stored again until confirmed again
  });

  it('closing the page sends the latest at once, and repairs the order if the page survives', async () => {
    const w = create();
    w.record(5, 0);
    w.record(6, 2000);
    w.flushBeforeExit();
    w.flushBeforeExit();
    expect(server.sent).toEqual([5, 6]);
    server.requests[1].answer();
    await settle();
    server.requests[0].answer();
    await settle();
    expect(server.sent).toEqual([5, 6, 6]);
  });

  it('closing the page with nothing new sends nothing', async () => {
    const w = create();
    w.flushBeforeExit();
    w.record(5, 0);
    w.flushBeforeExit(); // it is under way already
    server.requests[0].answer();
    await settle();
    w.flushBeforeExit();
    expect(server.sent).toEqual([5]);
  });

  it('a stored position is sent once, and never instead of one recorded in this run', async () => {
    const w = create();
    void w.resume({ id: 'old', phraseIndex: 4 });
    void w.resume({ id: 'old', phraseIndex: 4 });
    expect(server.sent).toEqual([4]);
    server.requests[0].answer();
    await settle();
    expect(confirmed).toEqual([expect.objectContaining({ id: 'old' })]);

    const other = new LegacyServer();
    const busy = create(other);
    busy.record(9, 5000);
    void busy.resume({ id: 'old', phraseIndex: 4 });
    await settle();
    expect(other.sent).toEqual([9]);
  });

  // ── What a client cannot do ─────────────────────────────────────────────
  it('LIMITATION: two devices. The one whose write arrives last wins, however old its position is', async () => {
    const phone = create();
    const laptop = create();
    phone.record(10, 0); // read yesterday, delivered late
    laptop.record(50, 0); // read today
    server.requests[1].answer();
    await settle();
    expect(server.value).toBe(50);
    server.requests[0].answer();
    await settle();
    expect(server.value).toBe(10); // today's place is gone, and neither device can know
    expect(phone.idle && laptop.idle).toBe(true);
  });

  it('LIMITATION: a request that failed here may still be processed later', async () => {
    const w = create();
    w.record(5, 0);
    server.requests[0].lose();
    w.record(6, 0);
    await settle();
    server.requests[1].answer();
    await settle();
    server.requests[0].process(); // the server had it all along
    await settle();
    expect(server.value).toBe(5);
    expect(w.idle).toBe(true);
  });
});

describe('what a saved place may be used for (PA-I1-01)', () => {
  const p = (index: number, startTime: number) => ({ index, type: 'text', startTime, endTime: startTime + 3 });
  const MAP = [p(0, 0), p(1, 3), { index: 2, type: 'heading', startTime: 0, endTime: 0 }];
  const D = { bundleId: 'B', assetId: 'a', assetSha256: 's', mapVersion: 'm', phraseSet: 'P', timelineId: null, qualifiedDurationSeconds: 9 };
  const nav = createPhraseNavigator(MAP);
  const loaded = playbackBundle(nav, MAP);

  it.each([
    ['a record newer than any map', { id: 'r', phraseIndex: 1, updatedAt: '2999-01-01' }],
    ['an old record', { id: 'r', phraseIndex: 1, updatedAt: '1999-01-01' }],
    ['an undated record', { id: 'r', phraseIndex: 1 }],
    ['a record with an invalid date', { id: 'r', phraseIndex: 1, updatedAt: 'x' }],
    ['a record at phrase 0', { id: 'r', phraseIndex: 0 }],
  ])('%s is unverified', (_n, response) => expect(assessPlace(nav, historicalPlace(response), loaded)).toBe('unverified'));

  it.each([
    ['nothing saved', { phraseIndex: 0 }], ['no response', null], ['an empty one', {}], ['no object', 7],
  ])('%s is no place', (_n, response) => {
    expect(historicalPlace(response)).toBeNull();
    expect(assessPlace(nav, historicalPlace(response), loaded)).toBe('none');
  });

  it.each([99, -1, 1.5, '1', null, NaN, 2])('index %s is invalid here, and is kept as it came', (index) => {
    const place = historicalPlace({ id: 'r', phraseIndex: index });
    expect(assessPlace(nav, place, loaded)).toBe('invalid');
    expect(place?.index).toBe(index);
  });

  it.each([
    ['an earlier place further on', { index: 1, identity: null }, true],
    ['an earlier place with the identity of another list', { index: 1, identity: { ...D, phraseSet: 'OLD' } }, true],
    ['an earlier place at the beginning', { index: 0, identity: null }, false],
    ['an earlier place that names no phrase', { index: 9, identity: null }, false],
    ['a place of this visit', { index: 1, source: loaded }, false],
    ['no place', null, false],
  ])('the text says it is unconfirmed (Q-R1-1): %s', (_n, place, said) => {
    expect(textPlaceUnconfirmed(MAP, place as any, loaded)).toBe(said);
  });

  it('a place with the identity of this very list is confirmed', () => {
    expect(textPlaceUnconfirmed(MAP, { index: 1, identity: { ...D } }, playbackBundle(nav, MAP, D))).toBe(false);
  });

  it('a place of this visit is trusted only in the very map it was reached in', () => {
    const place = { index: 1, source: loaded };
    expect(assessPlace(nav, place, loaded)).toBe('current');
    expect(assessPlace(nav, place, playbackBundle(nav, MAP))).toBe('unverified'); // replaced, even by an equal one
    const shorter = [p(0, 0)];
    const after = createPhraseNavigator(shorter);
    expect(assessPlace(after, place, playbackBundle(after, shorter))).toBe('invalid');
  });

  it('only a complete, equal identity verifies an earlier place (fixtures: the API has none)', () => {
    const qualified = playbackBundle(nav, MAP, D);
    expect(assessPlace(nav, { index: 1, identity: { ...D } }, qualified)).toBe('verified');
    expect(assessPlace(nav, { index: 1, identity: { ...D, phraseSet: 'Q' } }, qualified)).toBe('invalid');
    expect(assessPlace(nav, { index: 1, identity: {} as any }, qualified)).toBe('invalid');
    expect(assessPlace(nav, { index: 1, identity: { ...D } }, loaded)).toBe('invalid');
    expect(assessPlace(nav, { index: 1, identity: null }, qualified)).toBe('unverified');
  });

  it('the text opens at exactly that phrase or not at all', () => {
    expect([0, 1, 2].map((index) => textPosition(MAP, { index, identity: null }))).toEqual([0, 1, 2]);
    [3, -1, 0.5, '1', null].forEach((index) => expect(textPosition(MAP, { index, identity: null })).toBeNull());
    expect(textPosition(MAP.map((x) => ({ ...x, index: x.index + 1 })), { index: 1, identity: null })).toBeNull();
    expect(textPosition(MAP, null)).toBeNull();
  });
});
