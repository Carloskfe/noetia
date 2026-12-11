// The Firefox installed on this computer, without a window, with a throw-away profile and a private silent audio output:
// does the demonstration work in exactly this version? usage: node --experimental-websocket installed-firefox.mjs <empty dir>
import { spawn } from 'node:child_process';
const dir = process.argv[2]; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', dir, '--remote-debugging-port', '3999'], { stdio: 'ignore' });
let ws; for (let i = 0; i < 60 && !ws; i += 1) { await sleep(500); ws = await new Promise((r) => { const w = new WebSocket('ws://127.0.0.1:3999/session'); w.onopen = () => r(w); w.onerror = () => r(null); }); }
let id = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); };
const send = (method, params) => new Promise((r, x) => { id += 1; waiting.set(id, (d) => (d.type === 'error' ? x(new Error(d.message)) : r(d.result))); ws.send(JSON.stringify({ id, method, params })); });
const { capabilities } = await send('session.new', { capabilities: {} });
const { contexts: [{ context }] } = await send('browsingContext.getTree', {});
const go = (url) => send('browsingContext.navigate', { context, url, wait: 'complete' });
const js = async (expression) => (await send('script.evaluate', { expression: `JSON.stringify(${expression})`, target: { context }, awaitPromise: true })).result.value;
const until = async (e, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(e) === 'true') return true; await sleep(200); } return false; };
const click = async (selector) => { const [x, y] = JSON.parse(await js(`(() => { const b = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') ?? e.textContent).trim() === ${JSON.stringify(selector)} && e.getClientRects().length && !e.disabled); const r = b.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`)); await send('input.performActions', { context, actions: [{ type: 'pointer', id: 'm', actions: [{ type: 'pointerMove', x, y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] }); };
const lit = `[...document.querySelectorAll('.bg-sky-300')].map((e) => Number(e.dataset.phraseIndex) + 1)`;
const out = [`Firefox ${capabilities.browserVersion}, as installed`];
await go('http://localhost:3900/demo'); out.push(`the page shows the books and tests: ${await until(`document.querySelectorAll('#books tr').length === 10 && document.querySelectorAll('#tests > .card').length === 38`)}`);
await go('http://localhost:3900/reader/uat-b'); out.push(`the reader opens book B: ${await until(`!!document.querySelector('[data-phrase-index="1"]')`)}`);
await sleep(800); await click('Abrir Modo Escucha Activa'); await sleep(300); await click('Desde el principio');
out.push(`it plays after a real click and the highlight moves: ${await until(`${lit}.join() === '2'`)} ${await until(`${lit}.join() === '3'`)}`);
await click('Pausar'); await sleep(400); await click('Avanzar dos frases'); out.push(`two phrases forward, 3 to 5: ${await until(`${lit}.join() === '5'`)}`);
const saved = (book) => `(await (await fetch('/demo/state')).json()).places.find((p) => p.book === '${book}')?.number`;
const ask = async (e) => (await send('script.evaluate', { expression: `(async () => JSON.stringify(${e}))()`, target: { context }, awaitPromise: true })).result.value;
const untilSaved = async (book, n) => { for (let i = 0; i < 30; i += 1) { if (Number(await ask(saved(book))) >= n) return true; await sleep(200); } return false; };
const key = (value) => send('input.performActions', { context, actions: [{ type: 'key', id: 'k', actions: [{ type: 'keyDown', value }, { type: 'keyUp', value }] }] });
await go('http://localhost:3900/reader/uat-a'); await until(`!!document.querySelector('[data-phrase-index="1"]')`); await sleep(1500);
for (let i = 0; i < 3; i += 1) { await key('\uE014'); await sleep(500); }
out.push(`a book without audio saves its page (K-1): ${await untilSaved('uat-a', 20)}`);
await go('http://localhost:3900/reader/uat-r3'); await until(`!!document.querySelector('[data-phrase-index="19"]')`); await sleep(800);
await js(`document.querySelector('[data-phrase-index="19"]').click()`); const kept = await untilSaved('uat-r3', 20);
await click('Abrir Modo Escucha Activa'); await sleep(300); await click('Continuar desde frase 20');
out.push(`a place that cannot be reached: notice ${await until(`document.body.textContent.includes('El audio no pudo llegar a ese punto')`, 25000)}, saved place kept (K-2) ${kept && (await ask(saved('uat-r3'))) === '20'}`);
console.log(out.join('\n')); await send('browser.close', {}).catch(() => {}); await sleep(1500); ff.kill(); process.exit(0);
