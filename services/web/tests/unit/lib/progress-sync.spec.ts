/** @jest-environment jsdom */
const mockApi = jest.fn();
jest.mock('../../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApi(...a) }));
import { openProgress } from '../../../lib/progress-sync';

const ANA = 'a0000000-0000-4000-8000-00000000000a';
const BEN = 'b0000000-0000-4000-8000-00000000000b';
const jwt = (sub: string, iat = 0) => `h.${Buffer.from(JSON.stringify({ sub, iat })).toString('base64url')}.s`;
let test = 0;
let book = '';
const sent = () => mockApi.mock.calls.map(([url, init]) => [url, JSON.parse(init.body).phraseIndex]);
const settle = () => new Promise((r) => { setTimeout(r, 0); });

beforeEach(() => {
  mockApi.mockReset().mockResolvedValue({});
  localStorage.setItem('access_token', jwt(ANA));
  book = `b${(test += 1)}`;
});

it('sends for the account that opened the book, and may outlive the page', async () => {
  expect(openProgress(book).record(5, 0)).toBe(true);
  await settle();
  expect(sent()).toEqual([[`/books/${book}/progress`, 5]]);
  expect(mockApi.mock.calls[0][1].keepalive).toBe(true);
  expect(mockApi.mock.calls[0][2].account).toBe(ANA);
});

it('once closed, records and sends nothing more', async () => {
  const session = openProgress(book);
  session.record(5, 5000);
  session.close();
  expect(session.record(6, 0)).toBe(false);
  session.close();
  window.dispatchEvent(new Event('online'));
  await settle();
  expect(sent().map(([, i]) => i)).toEqual([5]);
});

it.each([['nobody signed in', null], ['a malformed token', 'opaque'], ['a token without a valid account id', jwt('ana')]])('%s: nothing is recorded or sent', async (_n, token) => {
  if (token) localStorage.setItem('access_token', token);
  else localStorage.removeItem('access_token');
  const session = openProgress(book);
  expect(session.record(5, 0)).toBe(false);
  session.flush();
  session.flushBeforeExit();
  session.close();
  await settle();
  expect(mockApi).not.toHaveBeenCalled();
});

it('the same book opened again waits for the request of the reader before it', async () => {
  let answer: (v: unknown) => void = () => {};
  mockApi.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
  const first = openProgress(book);
  first.record(5, 0);
  first.close();
  openProgress(book).record(2, 0);
  await settle();
  expect(sent()).toHaveLength(1);
  answer({});
  await settle();
  expect(sent().map(([, i]) => i)).toEqual([5, 2]);
});

it('another account signed in meanwhile: the old reader records nothing for it, and sends nothing to it', async () => {
  const session = openProgress(book);
  session.record(5, 5000);
  localStorage.setItem('access_token', jwt(BEN));
  expect(session.record(6, 0)).toBe(false);
  session.close();
  openProgress(book).record(7, 0);
  await settle();
  expect(mockApi.mock.calls.map(([, init, o]) => [o.account, JSON.parse(init.body).phraseIndex])).toEqual([[BEN, 7]]);
});

it('a renewed token of the same account changes nothing', async () => {
  const session = openProgress(book);
  localStorage.setItem('access_token', jwt(ANA, 2));
  expect(session.record(5, 0)).toBe(true);
  await settle();
  expect(sent().map(([, i]) => i)).toEqual([5]);
});
