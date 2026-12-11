// NEM-027 E-1A-UAT-R1 (36 scenarios of E-1A-R2, and K1, K2, I4): qualification of the integrated reader. The production build of the real web app runs unmodified; a
// local test API replaces the backend. Real mouse clicks and the browsers' DEFAULT autoplay policies.
// Logical behaviour only: it does NOT measure where decoded audio lands.
// usage: node reader-qualify.mjs <playwright-core dir> <typescript dir> <web dir> <audio dir> <engine> <out.json>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const [pwDir, tsDir, webDir, audioDir, engine, outFile] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const pw = require(pwDir);
const ts = require(tsDir);
const copy = Object.fromEntries(['es', 'en'].map((l) => {
  const m = { exports: {} };
  new Function('module', 'exports', 'require', ts.transpileModule(fs.readFileSync(path.join(webDir, `lib/i18n/${l}.ts`), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(m, m.exports, () => ({}));
  return [l, m.exports[l]];
}));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── the book ── narrated every 3 s from 4 s; chapter break after 13 s; un-narrated preface and appendix
const n = (s, e = s + 3) => ({ type: 'text', startTime: s, endTime: e });
const un = { type: 'text', startTime: 0, endTime: 0, exception: true };
const hd = { type: 'heading', startTime: 0, endTime: 0 };
const index = (list) => list.map((p, i) => ({ index: i, text: p.type === 'paragraph-break' ? '' : `Frase${i}.`, ...p }));
const BOOK = index([un, hd, n(4), n(7), n(10), un, n(13), { type: 'paragraph-break', startTime: 0, endTime: 0 }, hd,
  ...Array.from({ length: 14 }, (_, i) => n(16 + i * 3)), hd, un]); // 9..22 narrated at 16..55 s
const SHORT = index([hd, n(0, 2), n(2, 4), n(4, 6)]);

// ── test API ──
let api;
let visits = 0;
// Tokens as the API issues them: the account is a generated id in `sub`. The first part tells the visits apart.
const account = (visit, person) => `${String(visit).padStart(8, '0')}-0000-4000-8000-${String(person).padStart(12, '0')}`;
const jwt = (sub, iat = 0) => `h.${Buffer.from(JSON.stringify({ sub, iat })).toString('base64url')}.s`;
const subOf = (token) => { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub; } catch { return ''; } };
const reset = (over = {}) => {
  // Each visit has its own token: a page closing late must not write into the next scenario.
  api = { visit: ++visits, token: jwt(account(visits, 1)), phrases: BOOK, mapAt: '2026-12-01T00:00:00Z', saved: null, hold: [], arrived: [], busy: 0, mostBusy: 0, savedAt: '2026-12-02T00:00:00Z', audio: 'tone60.mp3', query: '', fail: false, writes: [], books: 0, served: [], ...over };
};
reset();
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const cors = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,authorization,range', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE' };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  const json = (o, status = 200) => res.writeHead(status, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(o));
  if (url.pathname.startsWith('/audio/')) return audio(req, res, url);
  if (url.pathname === '/text') return res.writeHead(200, { ...cors, 'content-type': 'text/plain; charset=utf-8' }).end(Array.from({ length: 200 }, (_, i) => `Párrafo ${i} de un libro que es solo un archivo de texto.`).join('\n\n'));
  let body = '';
  req.on('data', (d) => { body += d; }).on('end', () => {
    const book = /^\/books\/(b\d)(\/|$)/.exec(url.pathname)?.[1];
    if (url.pathname === `/books/${book}/progress`) {
      if (req.method === 'POST') {
        const mine = api; const token = req.headers.authorization?.slice(7);
        if (!subOf(token).startsWith(String(mine.visit).padStart(8, '0'))) return json({}); // an earlier scenario closing late
        const w = { at: Date.now(), book, account: subOf(token), phraseIndex: JSON.parse(body).phraseIndex, raw: body };
        mine.arrived.push(w); mine.busy += 1; mine.mostBusy = Math.max(mine.mostBusy, mine.busy);
        // Last write wins, when it is processed, as in the real service.
        return setTimeout(() => { mine.busy -= 1; mine.writes.push(w); json({}, 201); }, mine.hold.shift() ?? 0);
      }
      if (book !== 'b1' || api.saved === null) return json({ phraseIndex: 0 });
      return json({ id: 'p1', phraseIndex: api.saved, updatedAt: api.savedAt });
    }
    if (url.pathname === `/books/${book}/sync-map`) return api.phrases ? json({ phrases: api.phrases, updatedAt: api.mapAt }) : json({ message: 'x' }, 404);
    if (book && url.pathname === `/books/${book}`) {
      api.books += 1;
      return json({ id: book, title: 'Libro', author: 'Autora', collection: null, isFree: true, audioFileUrl: null, textFileUrl: api.text ? 'http://localhost:4000/text' : null, audioStreamUrl: api.audio ? `http://localhost:4000/audio/${api.audio}?v=${api.books}${api.query}` : null });
    }
    return json([]);
  });
}).listen(4000, '127.0.0.1');
function audio(req, res, url) {
  api.served.push(url.searchParams.get('v'));
  if (api.fail) return res.writeHead(500).end();
  const file = path.join(audioDir, path.basename(url.pathname));
  const size = fs.statSync(file).size;
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
  const start = m ? Number(m[1]) : 0;
  const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  res.writeHead(m ? 206 : 200, { 'content-type': file.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg', 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'content-length': end - start + 1, ...(m ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
  const stallAt = Number(url.searchParams.get('stallAt') ?? Infinity);
  const fd = fs.openSync(file, 'r');
  let at = start;
  const pump = () => {
    if (res.destroyed) return fs.closeSync(fd);
    if (at > end) { fs.closeSync(fd); return res.end(); }
    if (at >= stallAt && !api.released) return setTimeout(pump, 100);
    const buf = Buffer.alloc(Math.min(32768, (api.released ? end + 1 : Math.min(end + 1, Math.max(at + 1, stallAt))) - at));
    fs.readSync(fd, buf, 0, buf.length, at);
    at += buf.length;
    if (res.write(buf)) setImmediate(pump); else res.once('drain', pump);
  };
  pump();
}

// ── the app, as built ──
const app = spawn('node', [path.join(webDir, '.next/standalone/services/web/server.js')], { env: { ...process.env, PORT: '3000', HOSTNAME: '127.0.0.1', NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
for (let i = 0; ; i++) { try { await fetch('http://127.0.0.1:3000/login'); break; } catch { if (i > 100) throw new Error('the app did not start'); await sleep(200); } }

const browser = await pw[engine].launch();
const result = { engine, version: browser.version(), build: fs.readFileSync(path.join(webDir, '.next/BUILD_ID'), 'utf8'), autoplay: 'browser default', scenarios: [] };

async function open(over = {}, { lang = 'es', storage = {} } = {}) {
  reset(over);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(({ lang: l, storage: s, token }) => {
    if (!location.href.startsWith('http://localhost')) return;
    const set = { access_token: token, noetia_lang: l, noetia_consent: JSON.stringify({ version: '1.0', analytics: false, marketing: false, timestamp: 0 }), ...s };
    for (const k in set) localStorage.setItem(k, set[k]);
    // observation only: every element created, every position command
    const q = (window.__q = { els: [], seeks: [] });
    const Real = window.Audio;
    window.Audio = function (...a) { const el = new Real(...a); el.volume = 0.01; q.els.push(el); return el; };
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
    q.external = (el, t) => d.set.call(el, t);
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { ...d, set(v) { q.seeks.push(v); d.set.call(this, v); } });
  }, { lang, token: api.token, storage: { ...SEEN, ...storage } });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.goto('http://localhost:3000/reader/b1');
  await page.getByText('Frase2.').or(page.getByText('Libro')).locator('visible=true').first().waitFor({ timeout: 20000 });
  const t = copy[lang].reader.audio;
  const nav = copy[lang].nav;
  const r = {
    page, context, t,
    seeks: () => page.evaluate(() => window.__q.seeks),
    audio: () => page.evaluate(() => { const a = window.__q.els.at(-1); return a ? { n: window.__q.els.length, t: a.currentTime, paused: a.paused, src: a.hasAttribute('src'), rate: a.playbackRate, audible: window.__q.els.filter((e) => !e.paused).length } : { n: 0 }; }),
    lit: () => page.evaluate(() => [...document.querySelectorAll('.bg-sky-300')].map((e) => Number(e.dataset.phraseIndex))),
    phrase: (i) => page.locator(`[data-phrase-index="${i}"]`),
    label: (k) => page.getByRole('button', { name: t[k], exact: true }).locator('visible=true').first(),
    has: (k) => t[k] === undefined ? Promise.resolve(false) : page.getByText(t[k]).locator('visible=true').count().then((c) => c > 0),
    toggle: () => page.locator(`button[aria-label="${nav.audioMode}"], button[aria-label="${nav.audioModeActive}"]`).first().click(),
    until: async (f, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(40); } return false; },
    writes: () => api.writes.map((w) => w.phraseIndex),
  };
  r.listen = async (i) => { await r.toggle(); await r.label('tapWhereReading').click(); await r.phrase(i).click(); return r.until(async () => (await r.lit()).includes(i)); };
  return r;
}
const SEEN = JSON.parse(process.env.SEEN);
let errors = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const scrub = (r, values) => r.page.evaluate((vs) => {
  const input = document.querySelector('aside input[type=range]');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  for (const v of vs) { set.call(input, String(v)); input.dispatchEvent(new Event('input', { bubbles: true })); }
}, values);

// A text-only book as the API's phrase splitter makes it: every phrase readable, with no time at all.
const PLAIN = Array.from({ length: 400 }, (_, i) => (i % 40 === 0 ? { index: i, text: `Capítulo ${i / 40 + 1}`, type: 'heading', startTime: 0, endTime: 0 } : { index: i, text: `Frase${i}. Texto de relleno para que el libro tenga varias páginas de verdad.`, type: 'text', startTime: 0, endTime: 0 }));
/** The first phrase that begins on the page shown, read from the screen. */
const first = (r) => r.page.evaluate(() => {
  const c = [...document.querySelectorAll('div')].find((d) => d.style.columnWidth); const f = c.parentElement.getBoundingClientRect();
  return Math.min(...[...c.querySelectorAll('span[data-phrase-index]')].filter((e) => { const b = e.getClientRects()[0]; return b.left >= f.left && b.left < f.right; }).map((e) => Number(e.dataset.phraseIndex)));
});

const scenarios = {
  async '01 text-only reading without audio'(ok) {
    const r = await open({ audio: null });
    ok('no player', (await r.audio()).n === 0);
    await r.phrase(3).click();
    await sleep(400);
    ok('reads on, nothing sought', same(await r.seeks(), []) && await r.phrase(4).isVisible());
    return r;
  },
  async '02+22 hybrid from the beginning'(ok) {
    const r = await open();
    await r.toggle();
    await r.label('fromStart').click();
    ok('plays from a real click', await r.until(async () => (await r.audio()).t > 1), await r.audio());
    ok('no synthetic seek', same(await r.seeks(), []), await r.seeks());
    ok('no highlight before narration, steps disabled', same(await r.lit(), []) && await r.label('forwardTwoPhrases').isDisabled());
    ok('then the first phrase', await r.until(async () => same(await r.lit(), [2]), 6000), await r.lit());
    ok('one player', (await r.audio()).n === 1);
    ok('its place is saved', await r.until(async () => r.writes().includes(2), 5000), r.writes());
    return r;
  },
  async '03+24 audio-only listening'(ok) {
    const r = await open();
    await r.listen(3);
    await r.until(async () => r.writes().length > 0, 5000);
    await r.label('soloAudio').click();
    await sleep(300);
    const before = r.writes();
    await r.label('forward10').click();
    await sleep(6000);
    ok('skipped 10 s and plays on', (await r.audio()).t > 21, await r.audio());
    ok('reading place untouched', same(r.writes(), before), r.writes());
    await r.label('viewText').click();
    ok('text and highlight return', await r.until(async () => (await r.lit()).length === 1));
    return r;
  },
  async '04+05 phrase and heading selection'(ok) {
    const r = await open();
    await r.listen(2);
    await r.label('pause').click();
    for (const [i, at] of [[3, 7], [5, 10], [8, 16], [24, 55]]) {
      await r.phrase(i).click();
      ok(`phrase ${i} goes to ${at} s`, await r.until(async () => (await r.seeks()).at(-1) === at), await r.seeks());
    }
    const c = (await r.seeks()).length;
    for (const i of [0, 23]) await r.phrase(i).click();
    await sleep(400);
    ok('no target, no seek', (await r.seeks()).length === c, await r.seeks());
    return r;
  },
  async '06+11+12 steps across chapters and at the ends'(ok) {
    const r = await open();
    ok('listening', await r.listen(4));
    await r.label('pause').click();
    await r.label('forwardTwoPhrases').click();
    ok('4 -> (6) -> 9, over the chapter heading', await r.until(async () => same(await r.lit(), [9])), await r.lit());
    await r.label('backTwoPhrases').click();
    ok('and back', await r.until(async () => same(await r.lit(), [4])), await r.lit());
    await r.label('backTwoPhrases').click();
    ok('first phrase; back disabled', await r.until(async () => same(await r.lit(), [2])) && await r.label('backTwoPhrases').isDisabled());
    await scrub(r, [56]);
    ok('last phrase; forward disabled', await r.until(async () => same(await r.lit(), [22])) && await r.label('forwardTwoPhrases').isDisabled());
    return r;
  },
  async '07 rapid repeated steps'(ok) {
    const r = await open();
    await r.listen(2);
    await r.label('pause').click();
    await r.page.evaluate((l) => { const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === l && x.offsetParent); b.click(); b.click(); b.click(); }, r.t.forwardTwoPhrases);
    ok('three presses in one task: 10, 16, 22 s', same((await r.seeks()).slice(-3), [10, 16, 22]), await r.seeks());
    ok('arrives at the last one', await r.until(async () => same(await r.lit(), [11])), await r.lit());
    const b = r.label('forwardTwoPhrases');
    await b.click(); await b.click(); await b.click();
    ok('fast real clicks add up too', await r.until(async () => same(await r.lit(), [17])), await r.lit());
    return r;
  },
  async '08+09 superseded and near-identical seeks'(ok) {
    const r = await open();
    await r.listen(2);
    await scrub(r, [50, 20, 41, 30.2]);
    ok('only the last counts', await r.until(async () => same(await r.lit(), [13])), await r.lit());
    await scrub(r, [30.2]); await scrub(r, [30.25]); await scrub(r, [30.2]);
    await sleep(1000);
    const a = await r.audio();
    ok('still in place and playing', a.t > 30 && a.t < 33 && !a.paused, a);
    ok('places passed over are not saved', !r.writes().some((w) => [20, 10, 17].includes(w)), r.writes());
    return r;
  },
  async '10 mode change during a pending seek'(ok) {
    const r = await open();
    await r.listen(2);
    await r.page.evaluate(([f, s]) => { const all = [...document.querySelectorAll('button')]; all.find((x) => x.getAttribute('aria-label') === f && x.offsetParent).click(); all.find((x) => x.textContent.trim() === s).click(); }, [r.t.forwardTwoPhrases, r.t.soloAudio]);
    ok('the compatible request survives', await r.until(async () => (await r.audio()).t >= 10), await r.audio());
    ok('one seek only', same(await r.seeks(), [4, 10]), await r.seeks());
    await sleep(2500);
    ok('not saved as reading', !r.writes().includes(4), r.writes());
    return r;
  },
  async '13 playback rates'(ok) {
    const r = await open();
    await r.listen(9);
    const speed = async () => { const a = await r.audio(); const t = Date.now(); await sleep(1500); return ((await r.audio()).t - a.t) / ((Date.now() - t) / 1000); };
    for (const s of [2, 0.75, 1, 1.25, 1.5]) { // PA-I1-02: every rate by pressing its button
      const b = r.page.locator('aside').getByRole('button', { name: r.t.speed(s), exact: true });
      await b.click();
      ok(`${s}x marked`, await b.getAttribute('aria-pressed') === 'true' && await r.page.locator('aside button[aria-pressed=true]').count() === 1);
      await sleep(150);
      const v = await speed();
      ok(`${s}x`, Math.abs(v - s) < 0.25, v);
    }
    ok('one seek in all, never lost', (await r.seeks()).length === 1 && (await r.lit()).length === 1, await r.seeks());
    return r;
  },
  async '14 pause and resume'(ok) {
    const r = await open();
    await r.listen(3);
    await r.label('pause').click();
    await sleep(200);
    const { t } = await r.audio();
    await sleep(1500);
    ok('still', (await r.audio()).t === t);
    await r.label('play').click();
    ok('goes on from there', await r.until(async () => (await r.audio()).t > t + 0.7) && same(await r.seeks(), [7]), await r.audio());
    return r;
  },
  async '15 buffering'(ok) {
    const r = await open({ audio: 'tone60.wav', query: '&stallAt=900000' }); // data stops near 10.2 s
    await r.listen(3);
    ok('stops for lack of data', await r.until(async () => { const a = (await r.audio()).t; await sleep(700); return (await r.audio()).t === a && a > 7; }, 15000), await r.audio());
    await sleep(2500);
    const before = r.writes().length;
    const lit = await r.lit();
    await sleep(2500);
    ok('highlight kept, nothing saved', lit.length === 1 && same(await r.lit(), lit) && r.writes().length === before);
    api.released = true;
    ok('goes on', await r.until(async () => (await r.audio()).t > 13.5, 15000), await r.audio());
    ok('never lost its place', !(await r.has('positionLost')) && (await r.seeks()).length === 1, await r.seeks());
    return r;
  },
  async '16 source replaced during a pending seek'(ok) {
    const r = await open();
    await r.listen(3);
    await r.page.evaluate((l) => { [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === l && x.offsetParent).click(); window.__q.els.at(-1).dispatchEvent(new Event('error')); }, r.t.forwardTwoPhrases);
    ok('a new player goes to the latest intent', await r.until(async () => { const a = await r.audio(); return a.n === 2 && a.t >= 13; }), await r.audio());
    ok('one audible at most; the old one released', await r.page.evaluate(() => window.__q.els.filter((e) => !e.paused).length <= 1 && !window.__q.els[0].hasAttribute('src')));
    ok('with a fresh address', new Set(api.served).size >= 2, api.served);
    ok('still playing under default autoplay rules', await r.until(async () => !(await r.audio()).paused, 3000), await r.audio());
    return r;
  },
  async '17 leaving the reader'(ok) {
    const r = await open();
    await r.listen(3);
    const w = r.writes().length;
    await r.page.locator('a[href="/library"]').first().click();
    ok('silent and released', await r.until(async () => r.page.evaluate(() => window.__q.els.length === 1 && window.__q.els.every((e) => e.paused && !e.hasAttribute('src')))), await r.audio());
    ok('the confirmed place was saved on the way out', await r.until(async () => r.writes().length > w && r.writes().at(-1) === 3, 3000), r.writes());
    return r;
  },
  async '17b closing the page'(ok) {
    const r = await open();
    await r.listen(3);
    await sleep(600); // WebKit: a place counts once the audio has moved
    ok('not saved yet', same(r.writes(), []), r.writes());
    await r.page.goto('about:blank');
    ok('the confirmed place still reaches the server', await r.until(async () => same(r.writes(), [3]), 3000), r.writes());
    return r;
  },
  async '18 end of the book and restart'(ok) {
    const r = await open({ phrases: SHORT, audio: 'tone6.mp3' });
    await r.listen(3);
    ok('ends', await r.until(async () => (await r.audio()).paused && await r.label('play').isVisible(), 6000), await r.audio());
    await sleep(800);
    ok('does not loop', (await r.audio()).paused && same(await r.seeks(), [4]), await r.seeks());
    await r.label('play').click();
    ok('play restarts with one explicit request to 0', await r.until(async () => { const a = await r.audio(); return !a.paused && a.t < 3 && a.t > 0.2; }) && same(await r.seeks(), [4, 0]), [await r.seeks(), await r.audio()]);
    return r;
  },
  async '19 invalid canonical identities'(ok) {
    const bad = BOOK.map((p) => (p.index === 3 ? { ...p, index: '3' } : p));
    const r = await open({ phrases: bad });
    await r.toggle();
    await r.label('tapWhereReading').click();
    await r.phrase(3).click();
    await sleep(400);
    ok('not sought', same(await r.seeks(), []), await r.seeks());
    await r.phrase(2).click();
    ok('highlighted when narrated', await r.until(async () => same(await r.lit(), [3]), 6000), await r.lit());
    await sleep(2600);
    ok('never saved', r.writes().every((w) => w === 2 || w === 4), r.writes());
    return r;
  },
  async '20 external seek'(ok) {
    const r = await open();
    await r.listen(3);
    await r.until(async () => r.writes().length > 0, 4000);
    const before = r.writes();
    await r.page.evaluate(() => window.__q.external(window.__q.els.at(-1), 40));
    ok('highlight removed', await r.until(async () => same(await r.lit(), [])));
    await sleep(5000);
    ok('audio goes on, nothing saved', (await r.audio()).t > 43 && same(r.writes(), before), r.writes());
    await r.phrase(10).click();
    await r.label('moveHere').click();
    ok('the next reader action restores it', await r.until(async () => same(await r.lit(), [10])));
    return r;
  },
  async '21 no fabricated zero'(ok) {
    const r = await open({ saved: 99 });
    await r.toggle();
    for (const i of [0, 23]) await r.phrase(i).click(); // a tap answers the question, if it leads anywhere
    ok('an unresolvable place is not offered', await r.page.getByText(/Continuar desde/).count() === 0);
    await sleep(400);
    ok('0 was never requested', !(await r.seeks()).includes(0), await r.seeks());
    return r;
  },
  async '23+25 a seek that cannot land'(ok) {
    const r = await open({ audio: 'tone60.wav', query: '&stallAt=900000' });
    await r.listen(3);
    await r.until(async () => r.writes().length > 0, 4000);
    await scrub(r, [50]); // the data for 50 s is never delivered
    await sleep(5000);
    ok('the target is not saved', !r.writes().includes(20) && !r.writes().includes(21), r.writes());
    const back = await r.until(async () => (await r.seeks()).length >= 4, 25000);
    const a = await r.audio();
    // WebKit reports a landing although it has no data there. Then nothing moves, and nothing may be saved.
    ok('returns by itself, or stands still where the engine claims to be', back ? (await r.seeks()).at(-1) < 12 : a.t === 50, [await r.seeks(), a]);
    ok('settles: in place again, or degraded with a notice', await r.until(async () => (await r.lit()).length === 1 || r.has('positionLost'), 25000));
    ok('the target was never saved', r.writes().every((w) => w <= 4), r.writes());
    return r;
  },
  async '25 recovery exhausted'(ok) {
    const r = await open();
    await r.listen(3);
    api.fail = true;
    await r.page.evaluate(() => window.__q.els.at(-1).dispatchEvent(new Event('error')));
    ok('says so', await r.until(async () => r.has('playbackFailed'), 20000));
    ok('bounded, all released, text still there', (await r.audio()).n === 4 && await r.page.evaluate(() => window.__q.els.every((e) => e.paused && !e.hasAttribute('src'))) && await r.phrase(4).isVisible(), await r.audio());
    api.fail = false;
    await r.label('play').click();
    ok('play tries again from the same place', await r.until(async () => { const a = await r.audio(); return !a.paused && a.t > 7; }), await r.audio());
    return r;
  },
  async '26 saved places'(ok) {
    const a = await open({ saved: 9 });
    await a.page.waitForTimeout(2500);
    ok('opening saves and seeks nothing', same(a.writes(), []) && same(await a.seeks(), []), a.writes());
    ok('the text says the place is not confirmed', await a.has('textPlaceUnconfirmed'));
    if (engine === 'chromium') await a.page.screenshot({ path: '/out/text-place-unconfirmed-es.png' });
    await a.toggle();
    ok('however new it is, it has to be checked, with its phrase', await a.has('placeNeedsReview') && /Frase/.test(await a.page.getByRole('button', { name: a.t.startAtPhrase(10) }).innerText()));
    if (engine === 'chromium') await a.page.screenshot({ path: '/out/question-earlier-visit-es.png' });
    ok('play waits for the decision', await a.page.locator('aside').getByRole('button', { name: a.t.play, exact: true }).isDisabled());
    await a.page.getByRole('button', { name: a.t.startAtPhrase(10) }).click();
    ok('on the decision it starts there, with sound', await a.until(async () => { const x = await a.audio(); return x.t >= 16 && !x.paused; }) && same(await a.seeks(), [16]), await a.audio());
    await a.context.close();
    const r = await open({ saved: 9, mapAt: '2026-12-03T00:00:00Z' });
    await r.toggle();
    await r.page.getByRole('button', { name: r.t.cancel, exact: true }).click();
    await sleep(4000);
    ok('declining moves and saves nothing, though the text is laid out again', same(await r.seeks(), []) && same(r.writes(), []), r.writes());
    return r;
  },
  async '27 both languages'(ok) {
    for (const lang of ['es', 'en']) {
      const r = await open({ phrases: null }, { lang });
      await r.page.waitForTimeout(500);
      await r.toggle();
      ok(`${lang}: notice without a map, time controls`, await r.has('noSyncWarning') && await r.label('forward10').isVisible());
      await r.context.close();
    }
    const r = await open({}, { lang: 'en' });
    await r.listen(2);
    ok('en: phrase controls', await r.label('forwardTwoPhrases').isVisible() && await r.page.getByText('2 phrases').first().isVisible());
    return r;
  },
  async 'R1 speeds in the audio-only view, English'(ok) {
    const r = await open({}, { lang: 'en' });
    await r.listen(9);
    await r.label('soloAudio').click();
    for (const s of [2, 0.75, 1, 1.25, 1.5]) {
      const b = r.page.getByRole('button', { name: r.t.speed(s), exact: true }).locator('visible=true');
      await b.click();
      ok(`${s}x`, (await r.audio()).rate === s && await b.getAttribute('aria-pressed') === 'true');
    }
    ok('no seek of its own', (await r.seeks()).length === 1, await r.seeks());
    await r.page.reload();
    await r.page.getByText('Frase2.').first().waitFor();
    await r.listen(2);
    ok('the choice is remembered', (await r.audio()).rate === 1.5, await r.audio());
    return r;
  },
  async 'R2 a slow server gets one write at a time, and the newest last'(ok) {
    const r = await open({ hold: [3500] });
    await r.listen(9);
    await r.until(async () => api.arrived.length === 1, 5000);
    await r.label('backTwoPhrases').click(); // backward is newer
    await r.until(async () => (await r.lit())[0] < 9);
    await sleep(600); // WebKit: a place counts once the audio has moved
    await r.toggle();
    await sleep(800);
    ok('waits', api.arrived.length === 1, api.arrived);
    const ok2 = await r.until(async () => r.writes().length === 2, 6000);
    ok('then the newest', ok2 && r.writes().at(-1) < 9 && api.mostBusy === 1, [r.writes(), api.mostBusy]);
    return r;
  },
  async 'R3 listening to reading keeps the narrated place'(ok) {
    const r = await open();
    await r.listen(9);
    await r.toggle();
    await sleep(4000);
    ok('the new layout saves nothing', same(r.writes(), [9]), r.writes());
    return r;
  },
  async 'R4 turning a page, then listening elsewhere'(ok) {
    const long = []; for (let i = 0; i < 400; i += 1) long.push({ index: i, text: `Frase${i}. Texto de relleno para que el libro tenga varias páginas de verdad. `, type: 'text', startTime: i * 0.15, endTime: (i + 1) * 0.15 });
    const r = await open({ phrases: long, saved: 200 });
    await sleep(1000);
    const drift = await r.page.evaluate(() => {
      const c = [...document.querySelectorAll('div')].find((d) => d.style.columnWidth); const left = c.getBoundingClientRect().left; const pitch = parseFloat(c.style.columnWidth) + parseFloat(c.style.columnGap);
      return Math.max(...[...c.querySelectorAll('p')].flatMap((p) => [...p.getClientRects()]).map((b) => { const m = (b.left - left) % pitch; return Math.min(m, pitch - m); }));
    });
    ok('pages do not drift sideways', drift < 1, drift);
    await r.page.keyboard.press('ArrowRight');
    await sleep(2500);
    const read = r.writes();
    ok('the page read is saved', read.length === 1 && read[0] > 200, read);
    await r.page.keyboard.press('ArrowLeft');
    await sleep(2500);
    ok('going back a page is saved too', r.writes().length === 2 && r.writes()[1] < read[0], r.writes());
    await r.page.keyboard.press('ArrowRight');
    await sleep(300);
    await r.toggle();
    ok('the place just read is offered without a check', !(await r.has('placeNeedsReview')) && await r.page.getByRole('button', { name: r.t.continueFromPhrase(read[0] + 1) }).isVisible());
    await r.label('fromStart').click();
    await sleep(3500);
    ok('no older page after the newer listening place', r.writes()[2] === read[0] && r.writes().slice(3).every((w) => w < read[0]) && r.writes().length > 3, r.writes());
    return r;
  },
  async 'R8 a larger font on a book just opened'(ok) {
    const r = await open({ saved: 9 });
    await sleep(1000);
    await r.page.getByRole('button', { name: copy.es.nav.increaseFontSize }).click();
    await sleep(2500);
    ok('a larger font saves nothing', same(r.writes(), []), r.writes());
    return r;
  },
  async 'R5 another book during a write'(ok) {
    const r = await open({ hold: [1500] });
    await r.listen(9);
    await r.page.evaluate(() => window.next.router.push('/reader/b2'));
    ok('the old player is released', await r.until(async () => { const a = await r.audio(); return a.audible === 0 && a.n === 2; }), await r.audio());
    await sleep(4000);
    ok('written to its own book, once', same(api.writes.map((w) => [w.book, w.phraseIndex]), [['b1', 9]]), api.writes);
    await r.toggle();
    ok('the new book does not know the place', !(await r.has('placeNeedsReview')) && await r.page.getByRole('button', { name: r.t.continueFromPhrase(10) }).count() === 0);
    return r;
  },
  async 'R6 another account signs in'(ok) {
    const r = await open();
    await r.listen(9);
    await r.page.evaluate((t) => localStorage.setItem('access_token', t), jwt(account(api.visit, 2)));
    await sleep(3500);
    await r.page.evaluate(() => window.next.router.push('/reader/b2'));
    await sleep(1500);
    ok('it receives nothing', api.arrived.length === 0, api.arrived);
    await r.phrase(3).click();
    ok('and its own reader works, for its own account', await r.until(async () => api.writes.length === 1 && api.writes[0].account === account(api.visit, 2) && api.writes[0].book === 'b2'), api.writes);
    return r;
  },
  async 'R7 closing during a write'(ok) {
    const r = await open({ hold: [1500] });
    await r.listen(9);
    await r.until(async () => api.arrived.length === 1, 5000);
    await r.label('backTwoPhrases').click();
    await r.until(async () => (await r.lit())[0] < 9);
    await sleep(700);
    await r.page.goto('about:blank');
    ok('the newer place still leaves the page', await r.until(async () => api.arrived.length >= 2 && api.arrived.at(-1).phraseIndex < 9, 3000), api.arrived);
    return r;
  },
  async 'D1 reading the text alone pauses the audio'(ok) {
    for (const view of ['escucha', 'audio']) {
      const r = await open();
      await r.listen(9);
      await sleep(1500);
      if (view === 'audio') await r.label('soloAudio').click();
      await r.toggle();
      ok(`${view}: silent`, await r.until(async () => (await r.audio()).audible === 0, 2000));
      await sleep(400);
      const a = await r.audio(); const w = r.writes();
      await sleep(4000);
      const b = await r.audio();
      ok(`${view}: same player, same place, no highlight, nothing saved`, b.n === 1 && b.src && b.t === a.t && same(await r.lit(), []) && same(r.writes(), w), [a, b, w, r.writes()]);
      await r.page.evaluate(() => { window.__q.els.at(-1).play().catch(() => {}); }); // as a media key may do without asking us
      ok(`${view}: and it stays silent`, await r.until(async () => (await r.audio()).audible === 0, 2000));
      await r.toggle();
      const go = r.page.getByRole('button', { name: /^Continuar escuchando/ });
      ok(`${view}: continuing is offered`, await go.isVisible());
      if (view === 'audio' && engine === 'chromium') await r.page.screenshot({ path: '/out/question-return-es.png' });
      const at = (await r.audio()).t;
      await go.click();
      ok(`${view}: goes on from there, without a seek`, await r.until(async () => { const c = await r.audio(); return !c.paused && c.t > at + 0.5 && c.t < at + 4; }) && same(await r.seeks(), [16]), [at, await r.audio(), await r.seeks()]);
      await r.context.close();
    }
    return open();
  },
  async 'D2 two places, one question'(ok) {
    const r = await open({}, { lang: 'en' });
    await r.listen(9);
    await sleep(1200);
    await r.toggle();
    await r.phrase(3).click(); // reading somewhere else
    ok('a tap while reading saves the reading place and moves no audio', await r.until(async () => r.writes().at(-1) === 3, 5000) && same(await r.seeks(), [16]), [r.writes(), await r.seeks()]);
    await r.toggle();
    ok('all four choices', await r.page.getByRole('button', { name: /^Continue listening/ }).isVisible() && await r.label('tapWhereReading').isVisible() && await r.label('fromStart').isVisible() && await r.page.getByRole('button', { name: r.t.continueFromPhrase(4) }).isVisible());
    ok('silent until the answer', (await r.audio()).audible === 0 && await r.page.locator('aside').getByRole('button', { name: r.t.play, exact: true }).isDisabled());
    await r.page.getByRole('button', { name: r.t.continueFromPhrase(4) }).click();
    ok('from the reading place', await r.until(async () => same(await r.lit(), [3])) && (await r.seeks()).at(-1) === 7, await r.seeks());
    return r;
  },
  async 'D3 the unconfirmed text place'(ok) {
    const long = []; for (let i = 0; i < 400; i += 1) long.push({ index: i, text: `Frase${i}. Texto de relleno para que el libro tenga varias páginas de verdad. `, type: 'text', startTime: i * 0.15, endTime: (i + 1) * 0.15 });
    const r = await open({ phrases: long, saved: 200 });
    await sleep(2500);
    ok('said, with nothing saved or sought', await r.has('textPlaceUnconfirmed') && same(r.writes(), []) && same(await r.seeks(), []), r.writes());
    await r.page.keyboard.press('ArrowRight');
    ok('gone once the reader turns a page, which is saved', await r.until(async () => !(await r.has('textPlaceUnconfirmed'))) && await r.until(async () => r.writes().length === 1 && r.writes()[0] > 200, 4000), r.writes());
    return r;
  },
  async 'D4 a renewed session keeps its account'(ok) {
    const r = await open();
    await r.page.evaluate((t) => localStorage.setItem('access_token', t), jwt(account(api.visit, 1), 2));
    await r.phrase(9).click();
    ok('still written, for the same account', await r.until(async () => api.writes.length === 1 && api.writes[0].account === account(api.visit, 1), 5000), api.writes);
    return r;
  },
  async 'D5 reading progress goes on being saved after a pause'(ok) {
    const r = await open();
    for (const gap of [300, 6000]) {
      await (gap === 300 ? r.listen(9) : r.label('play').click());
      await sleep(1200);
      await r.label('pause').click();
      await sleep(gap);
      const at = Math.max(0, ...r.writes());
      await r.label('play').click();
      ok(`after ${gap} ms`, await r.until(async () => r.writes().at(-1) > Math.max(at, 9), 12000), [at, r.writes(), await r.audio()]);
      await r.label('pause').click();
    }
    return r;
  },
  async 'K1a a book without audio keeps the reading place, in pages'(ok) {
    const r = await open({ audio: null, phrases: PLAIN, saved: null });
    await sleep(1000);
    const seen = [];
    for (let i = 0; i < 4; i += 1) { await r.page.keyboard.press('ArrowRight'); await sleep(500); }
    await sleep(2500); seen.push(await first(r));
    ok('the page turned to is saved', r.writes().at(-1) === seen[0] && seen[0] > 40, [seen, r.writes()]);
    const w = r.writes().length;
    await r.page.getByRole('button', { name: copy.es.nav.increaseFontSize }).click(); await sleep(2500);
    ok('a larger font saves nothing, also after reading', r.writes().length === w, r.writes());
    await r.page.getByRole('button', { name: copy.es.nav.decreaseFontSize }).click(); await sleep(500);
    await r.page.keyboard.press('ArrowLeft'); await sleep(2500);
    ok('a page back is saved', r.writes().at(-1) < seen[0] && r.writes().at(-1) === await first(r), r.writes());
    const at = r.writes().at(-1); await r.context.close();
    const again = await open({ audio: null, phrases: PLAIN, saved: at });
    await sleep(3000);
    ok('it opens there, says that it is unconfirmed, and saves nothing', await first(again) === at && await again.has('textPlaceUnconfirmed') && same(again.writes(), []), [at, await first(again), again.writes()]);
    return again;
  },
  async 'K1b a book without audio keeps the reading place, scrolling'(ok) {
    const r = await open({ audio: null, phrases: PLAIN, saved: null }, { storage: { 'reader-layout': 'scroll' } });
    await sleep(1500);
    ok('opening saves nothing', same(r.writes(), []), r.writes());
    const wheel = async (dy, times) => { await r.page.mouse.move(600, 500); for (let i = 0; i < times; i += 1) { await r.page.mouse.wheel(0, dy); await sleep(120); } await sleep(3000); };
    await wheel(600, 12); const down = r.writes().at(-1);
    ok('scrolling by hand is saved, deep in the book', down > 60, r.writes());
    await wheel(-600, 5);
    ok('and back', r.writes().at(-1) < down, [down, r.writes()]);
    const back = r.writes().at(-1); await r.context.close();
    const again = await open({ audio: null, phrases: PLAIN, saved: back }, { storage: { 'reader-layout': 'scroll' } });
    await sleep(3500);
    ok('reopening scrolls there by itself and saves nothing', await again.page.evaluate(() => window.scrollY) > 300 && same(again.writes(), []), again.writes());
    return again;
  },
  async 'K1c text without audio inside a synchronized book'(ok) {
    const list = index([hd, n(4), n(7), hd, ...Array.from({ length: 200 }, () => ({ ...un, text: 'Nota que no está en el audio y que ocupa un poco de sitio en la página.' })), hd, n(10)]);
    const r = await open({ phrases: list });
    await sleep(1000);
    for (let i = 0; i < 2; i += 1) { await r.page.keyboard.press('ArrowRight'); await sleep(500); }
    await sleep(2500);
    const at = r.writes().at(-1);
    ok('its place is saved, not the next narrated one', at > 10 && at < 200 && at === await first(r), r.writes());
    await r.toggle();
    ok('listening from there goes to the narrated phrase before it', await r.page.getByRole('button', { name: r.t.continueFromPhrase(3) }).isVisible());
    await r.page.getByRole('button', { name: r.t.continueFromPhrase(3) }).click();
    ok('and that is unchanged audio navigation', await r.until(async () => same(await r.lit(), [2])) && same(await r.seeks(), [7]), [await r.lit(), await r.seeks()]);
    return r;
  },
  async 'K1d phrases whose identity cannot be trusted'(ok) {
    const bad = PLAIN.map((p, i) => (i % 2 ? { ...p, index: String(i) } : p));
    const r = await open({ audio: null, phrases: bad, saved: null });
    await sleep(1000);
    for (let i = 0; i < 4; i += 1) { await r.page.keyboard.press('ArrowRight'); await sleep(2200); }
const at = await r.page.evaluate(() => { for (const e of document.querySelectorAll('span[data-phrase-index]')) { const b = e.getClientRects()[0]; const x = b.x + 30; const y = b.y + b.height / 2; if (Number(e.dataset.phraseIndex) % 2 && document.elementFromPoint(x, y)?.closest('span[data-phrase-index]') === e) return [x, y]; } return null; });
    await r.page.mouse.click(...at); // Playwright's own box for text in columns is wrong on later pages
    await sleep(2500);
    ok('only real canonical numbers are sent', r.writes().length > 0 && api.writes.every((w) => typeof w.phraseIndex === 'number' && w.phraseIndex % 2 === 0), api.writes.map((w) => w.raw));
    return r;
  },
  async 'K1e a book that is only a text file'(ok) {
    const r = await open({ audio: null, phrases: null, text: true, saved: null });
    await r.page.getByText('Párrafo 3 de').waitFor();
    await r.page.mouse.move(600, 500); for (let i = 0; i < 6; i += 1) { await r.page.mouse.wheel(0, 600); await sleep(150); } await sleep(2500);
    ok('it can be read, and no invented number is sent', await r.page.evaluate(() => window.scrollY) > 300 && same(r.writes(), []), r.writes());
    return r;
  },
  async 'K2a the first jump arrives too late'(ok) {
    const r = await open({ audio: 'tone60.wav', query: '&stallAt=900000', saved: 9 }); // 16 s; the data stops near 10.2 s
    await r.toggle(); await r.page.getByRole('button', { name: r.t.startAtPhrase(10) }).click();
    const heard = []; const lit = [];
    for (let i = 0; i < 24; i += 1) { await sleep(500); const a = await r.audio(); if (!a.paused) heard.push(a.t); lit.push(...await r.lit()); }
    ok('never anywhere but at the place asked for', heard.every((t) => t >= 15.9), heard);
    ok('no highlight from elsewhere', lit.every((l) => l === 9), lit);
    // WebKit claims a landing where it has no data, so the place asked for, which is the saved one, may be written.
    ok('the saved place is not touched', r.writes().every((w) => engine === 'webkit' && w === 9), r.writes());
    // WebKit reports a landing without data. Then it waits there, without a notice.
    if (engine !== 'webkit') ok('it says so, and is silent', await r.has('seekFailed') && (await r.audio()).paused, await r.audio());
    if (engine === 'chromium') await r.page.screenshot({ path: '/out/first-jump-failed-es.png' });
    api.released = true;
    await sleep(2500);
    if (engine !== 'webkit') {
      ok('late data starts nothing', (await r.audio()).paused && same(r.writes(), []), await r.audio());
      await r.label('play').click();
    }
    ok('then it plays from the place asked for', await r.until(async () => { const a = await r.audio(); return !a.paused && a.t > 16.5 && a.t < 30; }, 30000) && await r.until(async () => r.writes().length > 0, 8000) && r.writes().every((w) => w >= 9), [await r.audio(), r.writes()]);
    ok('and the notice is gone', !(await r.has('seekFailed')));
    return r;
  },
  async 'K2b the first jump never arrives'(ok) {
    const r = await open({ audio: 'tone60.wav', query: '&stallAt=900000', saved: 9 });
    await r.toggle(); await r.page.getByRole('button', { name: r.t.startAtPhrase(10) }).click();
    if (engine !== 'webkit') {
      for (let i = 0; i < 2; i += 1) {
        ok(`attempt ${i + 1} ends in silence with a notice`, await r.until(async () => await r.has('seekFailed') && (await r.audio()).paused, 15000), await r.audio());
        await r.label('play').click(); await sleep(300);
      }
      await r.until(async () => (await r.audio()).paused, 15000);
    } else await sleep(8000);
    ok('nothing saved, one player', r.writes().every((w) => engine === 'webkit' && w === 9) && (await r.audio()).n === 1, [r.writes(), await r.audio()]);
    if (engine !== 'chromium') api.released = true; // these ask for no other data while they wait
    await r.phrase(2).click(); if (await r.label('moveHere').count()) await r.label('moveHere').click();
    await sleep(400); if ((await r.audio()).paused) await r.label('play').click();
    ok('another phrase works at once', await r.until(async () => same(await r.lit(), [2]) && !(await r.audio()).paused && (await r.audio()).t < 8, 12000), [await r.lit(), await r.audio()]);
    ok('and only that one is saved', await r.until(async () => r.writes().some((w) => w < 9), 8000) && r.writes().every((w) => w < 9 || engine === 'webkit'), [r.writes(), await r.audio(), await r.lit()]);
    return r;
  },
  async 'K2c the beginning, when it is asked for'(ok) {
    const zero = index([hd, n(0), n(3), n(6), n(9)]);
    const r = await open({ phrases: zero, saved: 3 });
    await r.toggle(); await r.label('fromStart').click();
    ok('plays from zero, highlights and saves it', await r.until(async () => same(await r.lit(), [1]) && !(await r.audio()).paused) && await r.until(async () => r.writes().includes(1), 6000), [await r.lit(), r.writes()]);
    await r.label('pause').click(); await r.phrase(1).click(); await sleep(500);
    ok('a phrase at second zero is an ordinary target', (await r.seeks()).at(-1) === 0 && same(await r.lit(), [1]), await r.seeks());
    return r;
  },
  async 'K2d the source fails during the first jump'(ok) {
    const r = await open({ audio: 'tone60.wav', query: '&stallAt=900000', saved: 9 });
    await r.toggle(); await r.page.getByRole('button', { name: r.t.startAtPhrase(10) }).click(); await sleep(700);
    api.released = true;
    await r.page.evaluate(() => window.__q.els.at(-1).dispatchEvent(new Event('error')));
    ok('the new player goes to the place asked for', await r.until(async () => { const a = await r.audio(); return a.n === 2 && a.t > 16.3; }, 12000) && r.writes().every((w) => w >= 9), [await r.audio(), r.writes()]);
    return r;
  },
  async 'I4 going back to reading ends a jump under way'(ok) {
    const r = await open({ audio: 'tone60.wav', query: '&stallAt=900000' });
    await r.listen(3); await r.until(async () => (await r.audio()).t > 8.6); // positions are known every 250 ms
    await scrub(r, [50]); await sleep(150);
    await r.toggle();
    const w = r.writes().length;
    await sleep(700); api.released = true; await sleep(4000);
    ok('silent, also when the data arrives', (await r.audio()).audible === 0 && r.writes().length <= w + 1 && r.writes().every((x) => x <= 4), [await r.audio(), r.writes()]);
    await r.toggle();
    const go = r.page.getByRole('button', { name: /^Continuar escuchando/ });
    ok('what is offered is the place last heard, not the jump', /· 0:0[789]$|· 0:10$/.test((await go.innerText()).trim()), await go.innerText());
    await go.click();
    ok('and it goes on there', await r.until(async () => { const a = await r.audio(); return !a.paused && a.t > 7.4 && a.t < 14; }), await r.audio());
    return r;
  },
  async 'S scroll layout behaves the same'(ok) {
    const r = await open({}, { storage: { 'reader-layout': 'scroll' } });
    ok('listens', await r.listen(3));
    await r.label('forwardTwoPhrases').click();
    ok('steps', await r.until(async () => same(await r.lit(), [6])), await r.lit());
    return r;
  },
};

const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
for (const [name, run] of Object.entries(scenarios)) {
  if (only && !only.test(name)) continue;
  const checks = []; let error = null; let r; errors = [];
  const t0 = Date.now();
  try {
    r = await Promise.race([run((what, pass, got) => checks.push(pass ? { what, ok: true } : { what, ok: false, got: got ?? null })), new Promise((_, rej) => setTimeout(() => rej(new Error('scenario timeout')), 120000))]);
  } catch (e) { error = String(e).slice(0, 500); }
  for (const c of browser.contexts()) await c.close().catch(() => {});
  const pass = !error && errors.length === 0 && checks.length > 0 && checks.every((c) => c.ok);
  result.scenarios.push({ name, pass, wallMs: Date.now() - t0, checks, error, pageErrors: errors });
  console.error(`${pass ? 'PASS' : 'FAIL'} ${name}${error ? ` ERROR ${error}` : ''}${errors.length ? ` PAGE ${errors[0]}` : ''}`);
  checks.filter((c) => !c.ok).forEach((c) => console.error('   ✕', c.what, JSON.stringify(c.got)));
}
fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
console.error(`${engine} ${result.version}: ${result.scenarios.filter((s) => s.pass).length}/${result.scenarios.length}`);
app.kill();
await Promise.race([browser.close(), sleep(10000)]);
process.exit(0);
