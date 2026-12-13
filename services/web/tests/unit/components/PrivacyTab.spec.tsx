/** PRIV-01: what a person sees and hears from a screen reader. The real component, module and API client. */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import PrivacyTab from '@/components/PrivacyTab';
import { LanguageProvider } from '@/lib/i18n';
import { en } from '@/lib/i18n/en';
import { es } from '@/lib/i18n/es';
import { ANA, BEN, DEFAULTS, jwt, PrivacyServer, settle } from '../../helpers/privacy-server';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;
let server: PrivacyServer; let box: HTMLDivElement; let root: Root;
const { reply } = PrivacyServer;
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('access_token', jwt(ANA));
  server = new PrivacyServer(); global.fetch = server.fetch as any;
  box = document.createElement('div'); document.body.append(box); root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const flush = () => act(async () => { await settle(); });
const open = async (lang = 'es') => { localStorage.setItem('noetia_lang', lang); await act(async () => { root.render(<LanguageProvider><PrivacyTab /></LanguageProvider>); }); await flush(); };
const insights = (t = es) => box.querySelector<HTMLElement>(`[role=switch][aria-label="${t.privacy.insights}"]`)!;
const press = async (el: HTMLElement) => { await act(async () => { el.click(); }); await flush(); };
const on = () => insights().getAttribute('aria-checked') === 'true';

it('shows what the server holds: somebody who had opted out sees it off', async () => {
  server.stored[ANA].allowInsights = false; await open();
  expect(on()).toBe(false);
  expect(box.querySelectorAll('[role=switch]')).toHaveLength(2);
});

it('shows no switch at all while loading, or when the values could not be loaded', async () => {
  const gate = server.hold('GET'); await open();
  expect(box.querySelector('[role=switch]')).toBeNull();
  server.garble = () => reply(500); gate.open(); await flush();
  expect(box.querySelector('[role=switch]')).toBeNull();
  expect(box.querySelector('[role=alert]')!.textContent).toContain(es.privacy.loadFailed);
  server.garble = (_s, a) => a;
  await press(Array.from(box.querySelectorAll('button')).find((b) => b.textContent === es.privacy.retry)!);
  expect(box.querySelectorAll('[role=switch]')).toHaveLength(2);
});

it('"Saving…" first, faded and marked busy; "Saved" only after the answer', async () => {
  await open(); const gate = server.hold('PATCH'); await press(insights());
  expect(box.textContent).toContain(es.privacy.saving);
  expect(insights().getAttribute('aria-busy')).toBe('true');
  expect(box.textContent).not.toContain(es.privacy.saved);
  gate.open(); await flush();
  expect(box.textContent).not.toContain(es.privacy.saving);
  expect(box.textContent).toContain(es.privacy.saved);
  expect([on(), insights().getAttribute('aria-busy')]).toEqual([false, 'false']);
});

it.each([['es', es], ['en', en]] as const)('a refused opt-out, in %s: the switch is on again, and the text says that it is still on', async (lang, t) => {
  await open(lang); server.interfere = (s) => (s.method === 'PATCH' ? reply(403) : undefined); await press(insights(t as typeof es));
  expect(insights(t as typeof es).getAttribute('aria-checked')).toBe('true');
  expect(box.querySelector('[role=alert]')!.textContent).toBe(t.privacy.notSaved(true));
  expect(box.textContent).not.toContain(t.privacy.saved);
});

it('an unconfirmed opt-out is called unconfirmed', async () => {
  await open(); server.interfere = () => { throw new TypeError('offline'); }; await press(insights());
  expect(on()).toBe(true);
  expect(box.querySelector('[role=alert]')!.textContent).toBe(es.privacy.unconfirmed(true));
});

it('the message goes when the next try succeeds', async () => {
  await open(); server.interfere = (s, n) => (s.method === 'PATCH' && n === 1 ? reply(403) : undefined); await press(insights()); await press(insights());
  expect(box.querySelector('[role=alert]')).toBeNull();
  expect([on(), server.stored[ANA].allowInsights]).toEqual([false, false]);
});

it('two quick presses: each changes what is shown, and the last one counts', async () => {
  await open(); const gate = server.hold('PATCH'); await press(insights()); expect(on()).toBe(false); await press(insights()); expect(on()).toBe(true);
  gate.open(); await flush();
  expect([on(), server.stored[ANA].allowInsights]).toEqual([true, true]);
});

it('somebody else signs in in another tab: the values of the first person go at once', async () => {
  await open(); localStorage.setItem('access_token', jwt(BEN));
  await act(async () => { window.dispatchEvent(new Event('storage')); });
  expect(box.querySelector('[role=switch]')).toBeNull();
  expect(box.textContent).toContain(es.privacy.sessionEnded);
  expect(box.querySelector('a')!.getAttribute('href')).toBe('/login');
});

it('another change in storage, or a renewed token, changes nothing', async () => {
  await open(); localStorage.setItem('access_token', jwt(ANA, 9));
  await act(async () => { window.dispatchEvent(new Event('storage')); });
  expect(box.querySelectorAll('[role=switch]')).toHaveLength(2);
});

it('closed while loading: nothing more happens', async () => {
  const gate = server.hold('GET'); await open(); const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  act(() => root.unmount()); gate.open(); await flush();
  expect(quiet).not.toHaveBeenCalled(); quiet.mockRestore(); root = createRoot(box);
});

it('a page drawn twice (as React does in development) shows only what its own last load found', async () => {
  const gate = server.hold('GET'); let first = true;
  server.interfere = (s) => (s.method === 'GET' && first ? (first = false, undefined) : undefined);
  localStorage.setItem('noetia_lang', 'es');
  await act(async () => { root.render(<React.StrictMode><LanguageProvider><PrivacyTab /></LanguageProvider></React.StrictMode>); }); await flush();
  expect(on()).toBe(true);
  let gets = 0; server.garble = (s, answer) => (s.method === 'GET' && ++gets === 1 ? reply(200, { id: ANA, ...DEFAULTS, allowInsights: false }) : answer);
  gate.open(); await flush(); // the first one's answer, different and out of date
  expect(on()).toBe(true);
});

it('(15) every message exists in both languages, and differs', () => {
  for (const k of ['saving', 'saved', 'loadFailed', 'retry', 'sessionEnded', 'signIn'] as const) { expect(es.privacy[k]).toBeTruthy(); expect(en.privacy[k]).toBeTruthy(); expect(es.privacy[k]).not.toBe(en.privacy[k]); }
  for (const k of ['notSaved', 'unconfirmed'] as const) for (const t of [es, en]) expect(t.privacy[k](true)).not.toBe(t.privacy[k](false));
});

describe('PRIV-03 (PO-PRIV-06): switches that nothing enforces are hidden, their stored values kept', () => {
  const labels = () => Array.from(box.querySelectorAll('[role=switch]')).map((el) => el.getAttribute('aria-label'));

  it.each([['es', es], ['en', en]] as const)('in %s only the profile switch and Noetia Insights are shown', async (lang, t) => {
    await open(lang);
    expect(labels()).toEqual([t.privacy.shareProfile, t.privacy.insights]);
    for (const hidden of [t.privacy.readingProgress, t.privacy.library, t.privacy.fragments]) expect(box.textContent).not.toContain(hidden);
  });

  it('changing a shown switch sends only that one; the hidden values stay as stored', async () => {
    server.stored[ANA] = { ...server.stored[ANA], shareReadingProgress: false, shareLibrary: true, shareFragments: true };
    await open(); await press(insights());
    expect(server.stored[ANA]).toMatchObject({ allowInsights: false, shareReadingProgress: false, shareLibrary: true, shareFragments: true });
  });

  it('the Insights text no longer promises "all analytics" or recommendations, and says what is kept', () => {
    expect(en.privacy.insightsDesc).not.toMatch(/all analytics|recommendation/i);
    expect(es.privacy.insightsDesc).not.toMatch(/recomendaci/i);
    expect(en.privacy.insightsDesc).toMatch(/kept/);
    expect(es.privacy.insightsDesc).toMatch(/conservan/);
  });
});
