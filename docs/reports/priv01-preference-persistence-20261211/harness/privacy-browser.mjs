// PRIV-01: the real profile page, production build, in a real engine, against a made-up API in this container. No network.
// usage: node privacy-browser.mjs <playwright-core dir> <web dir> <engine> <out.json>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const [pwDir, webDir, engine, outFile] = process.argv.slice(2);
const pw = createRequire(import.meta.url)(pwDir);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ANA = 'a0000000-0000-4000-8000-00000000000a';
const jwt = (sub, n = 1) => `h.${Buffer.from(JSON.stringify({ sub, n })).toString('base64url')}.s`;
let api;
const reset = (over = {}) => { const { allowInsights = false, ...rest } = over; api = { stored: { allowInsights, id: ANA, name: 'Invented', email: 'x@example.invalid', emailConfirmed: true, shareReadingProgress: true, shareLibrary: false, shareProfile: true, shareFragments: false, }, patch: [], mode: 'ok', ...rest }; };
reset();
http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; }).on('end', () => {
    const cors = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,authorization', 'access-control-allow-methods': 'GET,PATCH,POST' };
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    const send = (status, o) => res.writeHead(status, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (req.url !== '/users/me') return send(200, {});
    if (req.method === 'PATCH') {
      api.patch.push({ auth: req.headers.authorization, body: JSON.parse(body) });
      if (api.mode === 'refuse') return send(403, { message: 'no' });
      if (api.mode === 'hang') return; // never answers
      Object.assign(api.stored, JSON.parse(body));
    }
    send(200, api.stored);
  });
}).listen(4000, '127.0.0.1');
const app = spawn('node', [path.join(webDir, '.next/standalone/services/web/server.js')], { env: { ...process.env, PORT: '3000', HOSTNAME: '127.0.0.1', NODE_ENV: 'production', INTERNAL_API_URL: 'http://127.0.0.1:4000' }, stdio: 'ignore' });
for (let i = 0; ; i++) { try { await fetch('http://127.0.0.1:3000/login'); break; } catch { if (i > 100) throw new Error('no app'); await sleep(200); } }
const browser = await pw[engine].launch();
const result = { engine, version: browser.version(), build: fs.readFileSync(path.join(webDir, '.next/BUILD_ID'), 'utf8'), checks: [] };
const ok = (what, pass, got) => { result.checks.push(pass ? { what, ok: true } : { what, ok: false, got }); console.error(`${pass ? 'PASS' : 'FAIL'} ${what}${pass ? '' : ' ' + JSON.stringify(got)}`); };
async function open(over) {
  reset(over);
  const c = await browser.newContext();
  await c.addInitScript((t) => { localStorage.setItem('access_token', t); localStorage.setItem('noetia_lang', 'es'); localStorage.setItem('noetia_welcome_seen', '1'); localStorage.setItem('noetia_consent', JSON.stringify({ version: '1.0', analytics: false, marketing: false, timestamp: 0 })); }, jwt(ANA));
  const p = await c.newPage(); p.setDefaultTimeout(8000);
  await p.goto('http://localhost:3000/profile'); await p.getByRole('button', { name: /Privacidad/ }).first().click();
  const sw = p.getByRole('switch', { name: 'Contribuir a Noetia Insights' }); await sw.waitFor();
  return { p, c, sw };
}
try {
  let { p, c, sw } = await open();
  ok('shows the stored opt-out', await sw.getAttribute('aria-checked') === 'false', await sw.getAttribute('aria-checked'));
  const status = () => sw.locator('xpath=..').getByRole('status');
  await sw.click(); await status().getByText('Guardado', { exact: true }).waitFor();
  ok('saved after the server confirmed, with the session of the app', api.stored.allowInsights === true && api.patch[0].auth === `Bearer ${jwt(ANA)}`, api.patch);
  await p.reload(); await p.getByRole('button', { name: /Privacidad/ }).first().click(); await sw.waitFor();
  ok('still there after reloading', await sw.getAttribute('aria-checked') === 'true');
  await c.close();
  ({ p, c, sw } = await open({ mode: 'refuse', allowInsights: true }));
  await sw.click(); const alert = p.getByRole('alert').filter({ hasText: 'No se guardó' }); await alert.waitFor();
  ok('a refused opt-out is said, and the switch is on again', (await alert.innerText()).startsWith('No se guardó. Sigue activado') && await sw.getAttribute('aria-checked') === 'true' && (await status().innerText()) === '', await alert.innerText());
  if (engine === 'chromium') await p.screenshot({ path: path.join(path.dirname(outFile), 'refused-es.png'), fullPage: true });
  await c.close();
  ({ p, c, sw } = await open({ mode: 'hang' }));
  const status2 = () => sw.locator('xpath=..').getByRole('status');
  await sw.click(); await sleep(400);
  ok('while there is no answer: "Guardando…", busy, never "Guardado"', (await status2().innerText()) === 'Guardando…' && await sw.getAttribute('aria-busy') === 'true');
  await c.close();
} catch (e) { ok('ran', false, String(e).slice(0, 300)); }
fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
console.error(`${engine} ${result.version}: ${result.checks.filter((x) => x.ok).length}/${result.checks.length}`);
app.kill(); await Promise.race([browser.close(), sleep(5000)]); process.exit(0);
