/**
 * PRIV-01: RD-4 on the UNCHANGED code of main (8f2f294). A passing test means: the fault is there. Made-up account.
 * To run: copy to services/web/tests/unit/ in a checkout of main.
 */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import PrivacyTab from '@/components/PrivacyTab';
import { saveToken } from '@/lib/api';
import { es } from '@/lib/i18n/es';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;
let box: HTMLDivElement; let root: Root;
let requests: Array<{ method: string; auth: string | null; body: any }>;
const server = (status: number | 'offline', stored = { allowInsights: false, shareLibrary: true }) => {
  global.fetch = jest.fn(async (_u: string, i: any = {}) => {
    requests.push({ method: i.method ?? 'GET', auth: i.headers?.Authorization ?? null, body: i.body && JSON.parse(i.body) });
    if (status === 'offline') throw new TypeError('offline');
    return { ok: status < 400, status, json: async () => stored };
  }) as any;
};
const open = async () => { await act(async () => { root.render(<PrivacyTab />); }); };
const row = (label: string) => Array.from(box.querySelectorAll('[role=switch]')).find((s) => s.parentElement!.parentElement!.textContent!.includes(label))!;
const insights = () => row(es.privacy.insights);
const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); }); };

beforeEach(() => { requests = []; localStorage.clear(); box = document.createElement('div'); document.body.append(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); });

it('signing in stores the session under one key; the switches read another', async () => {
  saveToken('session'); server(200); await open();
  expect(localStorage.getItem('access_token')).toBe('session');
  expect(requests).toEqual([]); // the stored preferences are never asked for
});

it('so made-up values are shown: this person had opted out, and the switch says they take part', async () => {
  saveToken('session'); server(200); await open();
  expect(insights().getAttribute('aria-checked')).toBe('true');
});

it('opting out is sent as "Bearer null", the server refuses it, and the page says "Saved"', async () => {
  saveToken('session'); server(401); await open(); await press(insights());
  expect(requests).toEqual([{ method: 'PATCH', auth: 'Bearer null', body: { allowInsights: false } }]);
  expect(box.textContent).toContain(es.privacy.saved);
  expect(insights().getAttribute('aria-checked')).toBe('false');
});

it('even with the right key, a refusal would be shown as saved', async () => {
  localStorage.setItem('noetia_token', 'session'); server(403); await open(); await press(insights());
  expect(box.textContent).toContain(es.privacy.saved);
  expect(insights().getAttribute('aria-checked')).toBe('false');
});

it('without a connection "Saved" is shown while the switch goes back', async () => {
  saveToken('session'); server('offline'); await open(); await press(insights());
  expect(box.textContent).toContain(es.privacy.saved);
  expect(insights().getAttribute('aria-checked')).toBe('true');
});

it('"Saved" is shown before the server has answered at all', async () => {
  saveToken('session'); server(200); await open();
  global.fetch = jest.fn(() => new Promise(() => {})) as any; await press(insights());
  expect(box.textContent).toContain(es.privacy.saved);
});
