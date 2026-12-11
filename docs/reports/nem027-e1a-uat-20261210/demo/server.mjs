// NEM-027 E-1A-UAT: the local demonstration. Serves the real Noetia web app (a production build, unmodified) together with
// a small test API that lives in memory. Listens on 127.0.0.1 only. Started and stopped by ./uat.
// usage: node --require ./net-guard.cjs server.mjs <home dir>       (home: app/, books/, evidence/, run/)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = path.resolve(process.argv[2]);
const PORT = 3900;
const APP_PORT = 3901;
const ORIGIN = `http://localhost:${PORT}`;
const BLOCKED = process.env.UAT_BLOCKED_LOG;
// `reviewed` only if ./uat found PA's recorded acceptance of exactly this commit.
const build = { ...JSON.parse(fs.readFileSync(path.join(HOME, 'app/build.json'), 'utf8')), status: process.env.UAT_STATUS === 'reviewed' ? 'reviewed' : 'preview' };
const books = JSON.parse(fs.readFileSync(path.join(HOME, 'books/books.json'), 'utf8'));
const tests = JSON.parse(fs.readFileSync(path.join(HERE, 'scenarios.json'), 'utf8'));
const byId = new Map(books.map((b) => [b.id, b]));
const EVIDENCE = path.join(HOME, 'evidence');
const RECORD = path.join(EVIDENCE, 'uat-record.json');
// A record belongs to one build and one review status. An older one is put away, whole, and never continued.
const sameBuild = (r) => r.buildId === build.buildId && r.sha === build.sha && r.status === build.status;
if (fs.existsSync(RECORD)) {
  const old = JSON.parse(fs.readFileSync(RECORD, 'utf8'));
  if (!sameBuild(old)) {
    const to = path.join(EVIDENCE, 'archive', `${new Date().toISOString().replace(/[:.]/g, '-')}-${String(old.sha).slice(0, 7)}-${old.status}`);
    fs.mkdirSync(to, { recursive: true, mode: 0o700 });
    for (const f of fs.readdirSync(EVIDENCE)) if (f !== 'archive') fs.renameSync(path.join(EVIDENCE, f), path.join(to, f));
    console.log(`an earlier test record was put away in ${to}`);
  }
}

// ── two made-up people ── the app reads the account from `sub`, as with the tokens of the real API
const people = { 1: '00000000-0000-4000-8000-000000000001', 2: '00000000-0000-4000-8000-000000000002' };
const token = (id) => `h.${Buffer.from(JSON.stringify({ sub: id, demo: true })).toString('base64url')}.unsigned`;
const personOf = (req) => {
  try {
    const { sub } = JSON.parse(Buffer.from((req.headers.authorization ?? '').slice(7).split('.')[1], 'base64url'));
    return Object.values(people).includes(sub) ? sub : null;
  } catch { return null; }
};

let places = new Map(); // `${person} ${book}` -> { phraseIndex, at, saves }
let fragments = [];
let nextFragment = 1;
const version = new Map(); // book -> number of the latest audio address
const broken = new Map(); // book -> { armed, dead: Set of addresses that no longer work }

const HEADERS = {
  // The browser itself refuses anything that is not this demonstration.
  'content-security-policy': "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'",
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};
const json = (res, body, status = 200) => res.writeHead(status, { ...HEADERS, 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
const bodyOf = (req, limit = 512 * 1024) => new Promise((resolve, reject) => {
  let text = '';
  req.setEncoding('utf8');
  req.on('data', (d) => { text += d; if (text.length > limit) { reject(new Error('too large')); req.destroy(); } });
  req.on('end', () => { try { resolve(text ? JSON.parse(text) : {}); } catch (e) { reject(e); } });
  req.on('error', reject);
});

const server = http.createServer((req, res) => {
  // Another site open in the same browser must not reach this server under another name, nor write to it.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return res.writeHead(421).end();
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== ORIGIN) return res.writeHead(403).end();
  const url = new URL(req.url, ORIGIN);
  const route = url.pathname.startsWith('/api/') ? api : url.pathname.startsWith('/audio/') ? audio : url.pathname.startsWith('/text/') ? text : /^\/(demo(\/|$)|$)/.test(url.pathname) ? demo : app;
  Promise.resolve(route(req, res, url)).catch((e) => { if (!res.headersSent) json(res, { message: String(e.message) }, 400); });
});

// ── the real app, behind this server ──
function app(req, res) {
  const { cookie, ...headers } = req.headers; // cookies of other local projects stay out
  const to = http.request({ host: '127.0.0.1', port: APP_PORT, method: req.method, path: req.url, headers }, (from) => {
    res.writeHead(from.statusCode, { ...from.headers, 'content-security-policy': HEADERS['content-security-policy'], 'referrer-policy': 'no-referrer' });
    from.pipe(res);
  });
  to.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(to);
}

// ── the test API ──
const listed = (b) => ({ id: b.id, title: b.title, author: 'Libro de prueba', coverUrl: null, category: 'classic', language: 'es', collection: null, isFree: true });
async function api(req, res, url) {
  const p = url.pathname.slice(4);
  const person = personOf(req);
  if (p === '/auth/refresh') return json(res, { message: 'demonstration' }, 401);
  if (p.startsWith('/auth/')) return json(res, { message: `Esta es una demostración local. Entra desde ${ORIGIN}/demo` }, 400);
  if (!person) return json(res, { message: 'Unauthorized' }, 401);
  const [, kind, id, what] = p.split('/');
  if (p === '/users/me') return json(res, { id: person, name: 'Persona de prueba', email: 'demo@example.invalid', emailConfirmed: true, uiLanguage: null, userType: 'personal' });
  if (p === '/library' || p === '/books') return json(res, books.map(listed));
  if (p === '/library/ids') return json(res, books.map((b) => b.id));
  if (kind === 'library') return json(res, {});
  if (p === '/search') return json(res, books.filter((b) => b.title.toLowerCase().includes((url.searchParams.get('q') ?? '').toLowerCase())).map(listed));
  if (kind === 'fragments') {
    if (req.method === 'POST' && !id) { const f = { id: `f${nextFragment++}`, person, note: null, createdAt: new Date().toISOString(), ...(await bodyOf(req)) }; fragments.push(f); return json(res, f, 201); }
    if (req.method === 'DELETE') { fragments = fragments.filter((f) => f.id !== id || f.person !== person); return json(res, {}); }
    return json(res, { message: 'Not part of this demonstration' }, 404);
  }
  const book = kind === 'books' ? byId.get(id) : null;
  if (!book) return json(res, kind === 'collections' || kind === 'clubs' ? [] : { message: 'Not part of this demonstration' }, kind === 'collections' || kind === 'clubs' ? 200 : 404);
  if (!what) {
    // Every answer carries a new audio address, as the signed addresses of the real service do.
    if (book.audio) version.set(id, (version.get(id) ?? 0) + 1);
    return json(res, { ...listed(book), audioFileUrl: null, textFileUrl: book.text ? `${ORIGIN}/text/${id}` : null, audioStreamUrl: book.audio ? `${ORIGIN}/audio/${id}/${version.get(id)}/${book.audio}` : null });
  }
  if (what === 'sync-map') {
    broken.set(id, { armed: true, dead: new Set() }); // the book is being opened: its fault may happen again
    return book.phrases ? json(res, { phrases: book.phrases, updatedAt: build.builtAt }) : json(res, { message: 'Sync map not found' }, 404);
  }
  if (what === 'fragments') return json(res, fragments.filter((f) => f.bookId === id && f.person === person));
  if (what === 'progress') {
    const key = `${person} ${id}`;
    if (req.method === 'POST') {
      const { phraseIndex } = await bodyOf(req);
      if (!Number.isInteger(phraseIndex) || phraseIndex < 0) return json(res, { message: 'phraseIndex' }, 400);
      places.set(key, { phraseIndex, at: new Date().toISOString(), saves: (places.get(key)?.saves ?? 0) + 1 });
      return json(res, { id: key, phraseIndex }, 201);
    }
    const saved = places.get(key);
    return json(res, saved ? { id: key, phraseIndex: saved.phraseIndex, updatedAt: saved.at } : { phraseIndex: 0 });
  }
  return json(res, { message: 'Not part of this demonstration' }, 404);
}

function text(req, res, url) {
  const book = byId.get(url.pathname.split('/')[2]);
  if (!book?.text) return res.writeHead(404, HEADERS).end();
  res.writeHead(200, { ...HEADERS, 'content-type': 'text/plain; charset=utf-8' }).end(fs.readFileSync(path.join(HOME, 'books', book.text)));
}

// ── audio, with the faults of R1 to R4 ──
function audio(req, res, url) {
  const [, , id, address] = url.pathname.split('/');
  const book = byId.get(id);
  if (!book?.audio) return res.writeHead(404).end();
  const file = path.join(HOME, 'books', book.audio);
  const size = fs.statSync(file).size;
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end) return res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
  const perSecond = size / book.seconds;
  const { kind, at = Infinity, delay } = book.fault ?? {};
  const state = broken.get(id) ?? { armed: true, dead: new Set() };
  const edge = Math.floor(at * perSecond);
  if (state.dead.has(address)) return res.writeHead(503).end();
  const breaks = (kind === 'cut-once' && state.armed) || kind === 'cut-always';
  const cut = () => { state.dead.add(address); if (kind === 'cut-once') state.armed = false; res.destroy(); };
  if (breaks && start >= edge) { if (kind === 'cut-once') state.armed = false; state.dead.add(address); return res.writeHead(503).end(); }
  const send = () => {
    if (res.destroyed) return;
    res.writeHead(range ? 206 : 200, { ...HEADERS, 'content-type': file.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg', 'accept-ranges': 'bytes',
      'content-length': end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
    if (!book.fault) return fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
    // A slow connection: 6 s in advance, then three times the speed of the voice. Otherwise all of it would arrive before the fault.
    const fd = fs.openSync(file, 'r'); const t0 = Date.now(); let pos = start;
    res.on('close', () => { clearInterval(timer); fs.closeSync(fd); });
    const timer = setInterval(() => {
      const allowed = Math.min(end + 1, breaks ? edge : Infinity, Math.floor(start + (6 + 3 * (Date.now() - t0) / 1000) * perSecond));
      if (pos < allowed && !res.writableNeedDrain) { const b = Buffer.alloc(allowed - pos); fs.readSync(fd, b, 0, b.length, pos); pos = allowed; res.write(b); }
      if (breaks && pos >= edge) { clearInterval(timer); return setTimeout(cut, 300); }
      if (pos > end) { clearInterval(timer); res.end(); }
    }, 100);
  };
  if (kind === 'late' && start >= edge) { // everything there arrives once, this long after it was first wanted
    state.due ??= Date.now() + delay * 1000; broken.set(id, state);
    setTimeout(send, Math.max(0, state.due - Date.now()));
  } else send();
}

// ── the control page, the state it shows and the test record ──
const csv = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' / ');
function markdown(r) {
  const rows = tests.groups.flatMap((g) => g.tests.map((t) => ({ ...t, group: g.name, ...(r.results?.[t.id] ?? {}) })));
  const count = (v) => rows.filter((x) => x.result === v).length;
  const open = rows.filter((x) => !x.result).length;
  return [`# NEM-027 E-1A reader: user acceptance test record`, '',
    `Source \`${build.sha}\`, web tree \`${build.webTree}\`, build \`${build.buildId}\` (**${build.status}**), digest \`${build.digest}\`. Tester: ${csv(r.tester) || '(not given)'}. Saved ${r.savedAt}.`, '',
    `Pass ${count('pass')}, fail ${count('fail')}, not applicable ${count('na')}, not done ${open}, of ${rows.length}.`,
    '', `Product Owner's overall observations: ${csv(r.overall) || '–'}`, '',
    'This record holds what the tester entered. It is not an acceptance decision by itself.', '',
    '| ID | Scenario | Expected | Result | Actual result and observations | Severity | Steps to reproduce | Screenshot |', '|---|---|---|---|---|---|---|---|',
    ...rows.map((x) => `| ${x.id} | ${csv(x.title)} | ${csv(x.expect.join(' '))} | ${x.result ?? 'not done'} | ${csv(x.actual)} | ${csv(x.severity)} | ${csv(x.steps)} | ${csv(x.shot)} |`), ''].join('\n');
}
async function demo(req, res, url) {
  const p = url.pathname;
  const file = (name, type) => res.writeHead(200, { ...HEADERS, 'content-type': type }).end(fs.readFileSync(path.join(HERE, name)));
  if (p === '/') return res.writeHead(302, { location: '/demo' }).end();
  if (p === '/demo' || p === '/demo/') return file('demo.html', 'text/html; charset=utf-8');
  if (p === '/demo/setup') return json(res, { build, tests, tokens: Object.fromEntries(Object.entries(people).map(([k, v]) => [k, token(v)])), books: books.map(({ id, title, about, seconds }) => ({ id, title, about, seconds })) });
  if (p === '/demo/state') {
    const blocked = fs.existsSync(BLOCKED) ? fs.readFileSync(BLOCKED, 'utf8').split('\n').filter(Boolean) : [];
    return json(res, { blocked: blocked.length, places: [...places].map(([k, v]) => {
      const [person, book] = k.split(' ');
      return { person: person.slice(-1), book, title: byId.get(book).title, number: v.phraseIndex + 1, text: byId.get(book).phrases?.[v.phraseIndex]?.text ?? '', saves: v.saves, at: v.at };
    }) });
  }
  if (p === '/demo/reset' && req.method === 'POST') { places = new Map(); fragments = []; return json(res, {}); }
  if (p === '/demo/record') {
    if (req.method !== 'POST') return json(res, fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : {});
    const r = { ...(await bodyOf(req)), savedAt: new Date().toISOString(), sha: build.sha, buildId: build.buildId, webTree: build.webTree, digest: build.digest, status: build.status };
    fs.writeFileSync(`${RECORD}.new`, JSON.stringify(r, null, 1), { mode: 0o600 });
    fs.renameSync(`${RECORD}.new`, RECORD);
    fs.writeFileSync(path.join(EVIDENCE, 'uat-record.md'), markdown(r), { mode: 0o600 });
    return json(res, { savedAt: r.savedAt });
  }
  return res.writeHead(404, HEADERS).end('Not found');
}

// ── start and stop ── the app gets a clean environment: no key or password of this computer reaches it
const child = spawn(process.execPath, ['--require', path.join(HERE, 'net-guard.cjs'), 'server.js'], {
  cwd: path.join(HOME, 'app/services/web'), stdio: 'inherit',
  env: { PATH: '/usr/bin:/bin', HOME: path.join(HOME, 'run'), UAT_BLOCKED_LOG: BLOCKED, UAT_GUARD_LOG: process.env.UAT_GUARD_LOG, UAT_PARENT: String(process.pid), PORT: String(APP_PORT), HOSTNAME: '127.0.0.1', NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', INTERNAL_API_URL: `${ORIGIN}/api` },
});
const stop = () => { child.kill(); server.close(); setTimeout(() => process.exit(0), 300); };
process.on('SIGTERM', stop).on('SIGINT', stop);
child.on('exit', (code) => { console.log('the app ended', code); process.exit(code ?? 0); });
server.on('error', (e) => { console.error(String(e)); child.kill(); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => console.log(`demonstration of ${build.sha} on ${ORIGIN}/demo`));
