// NEM-027 E-1A-M1 on the E-1A-I1-R1 baseline: the real mobile ReaderScreen (with its hook, controller, adapter, components and texts) on real React DOM,
// over the installed expo-av Sound class and the fake native module of the unit tests. A BROWSER APPROXIMATION, not a device.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const [, , PW, TS, MOBILE, AV, REACT, REACT_DOM, OUT] = process.argv; const here = path.dirname(new URL(import.meta.url).pathname);
const require = createRequire(import.meta.url); const { chromium } = require(PW); const ts = require(TS);
const mods = {}; const js = (code, jsx) => ts.transpileModule(code, { fileName: jsx ? 'x.tsx' : 'x.ts', compilerOptions: { module: 1, target: 7, jsx: 2, esModuleInterop: true, allowJs: true } }).outputText;
const STUB = {
  react: 'module.exports = window.React', 'react-native': fs.readFileSync(path.join(here, 'rn-shim.js'), 'utf8'),
  '@react-navigation/native': "exports.useRoute = () => window.__route; exports.useNavigation = () => window.__nav;",
  'expo-av': "exports.Audio = { setAudioModeAsync: async () => {}, Sound: require('expo:Audio/Sound') .Sound };",
  'expo-modules-core': "const n = () => window.__native; exports.Platform = { OS: 'ios', select: (o) => o.ios }; exports.UnavailabilityError = Error; exports.EventEmitter = class { addListener(name, l) { const L = n().listeners; (L[name] = L[name] || new Set()).add(l); return { remove: () => L[name].delete(l) }; } };",
  'expo-asset': 'exports.Asset = class {};',
  '@react-native-async-storage/async-storage': "exports.__esModule = true; exports.default = { getItem: async (k) => (k === 'noetia_lang' ? window.__lang : (window.__store || {})[k] || null), setItem: async () => {}, removeItem: async () => {} };",
  'api': "exports.apiClient = { get: (u) => window.__api('GET', u), post: (u, b) => window.__api('POST', u, b), patch: async () => ({}) };",
  'clubs': "exports.clubsApi = { getMyClubs: async () => [], postDiscussion: async () => ({}) };",
};
const IGNORE = /^(@react-navigation\/native-stack)$/;
function add(file) {
  if (mods[file]) return file; mods[file] = ' ';
  const code = js(fs.readFileSync(file, 'utf8'), file.endsWith('.tsx'));
  mods[file] = code.replace(/require\("([^"]+)"\)/g, (_m, id) => `require(${JSON.stringify(resolve(file, id))})`); return file;
}
function resolve(from, id) {
  if (!id.startsWith('.')) { if (IGNORE.test(id)) return 'empty'; if (!STUB[id]) throw new Error(`no stand-in for ${id} (${from})`); return id; }
  const base = path.resolve(path.dirname(from), id);
  if (/src\/api\/client$/.test(base)) return 'api'; if (/src\/api\/clubs$/.test(base)) return 'clubs';
  if (/ExponentAV$/.test(base)) return 'native'; if (from.startsWith(AV) && /\/Audio$/.test(base)) return 'empty';
  for (const x of ['.tsx', '.ts', '.js', '/index.tsx', '/index.ts', '/index.js']) if (fs.existsSync(base + x)) return add(base + x);
  throw new Error(`cannot resolve ${id} from ${from}`);
}
const screen = add(path.join(MOBILE, 'src/screens/reader/ReaderScreen.tsx')); const i18n = add(path.join(MOBILE, 'src/i18n/index.tsx'));
const sound = add(path.join(AV, 'build/Audio/Sound.js'));
STUB['expo-av'] = STUB['expo-av'].replace('expo:Audio/Sound', sound); STUB.native = 'exports.__esModule = true; exports.default = window.__native;'; STUB.empty = '';
const simulator = fs.readFileSync(path.join(MOBILE, 'tests/unit/lib/playback/expo-sound.ts'), 'utf8');
const fake = js(simulator.slice(simulator.indexOf('type Listener'), simulator.indexOf('const BUILD')));
const bundle = `const M = {${Object.entries({ ...STUB, ...mods }).map(([k, v]) => `${JSON.stringify(k)}: function (require, module, exports) {${v}\n}`).join(',\n')}}; const C = {};
function req(id) { if (C[id]) return C[id].exports; const m = C[id] = { exports: {} }; M[id](req, m, m.exports); return m.exports; }
(function (exports) { ${fake}; window.FakeNative = FakeNative; window.playContinuously = playContinuously; })({});
const native = window.__native = new FakeNative('ios'); native.durationMillis = window.__duration || 5400000;
window.playContinuously(native);
const S = req(${JSON.stringify(screen)}).ReaderScreen; const L = req(${JSON.stringify(i18n)}).LanguageProvider; const h = React.createElement;
window.__route = { params: { bookId: 'b1', bookTitle: window.__title } };
function App() { const [o, set] = React.useState({}); window.__nav = React.useMemo(() => ({ setOptions: set, goBack() {} }), []);
  const [open, setOpen] = React.useState(true); window.__open = setOpen;
  return h(L, null, h('div', { className: 'phone' }, h('div', { className: 'head' }, h('span', null, '‹'), h('b', null, o.title), o.headerRight && open ? o.headerRight() : null), h('div', { className: 'screen' }, open && h(S)))); }
ReactDOM.createRoot(document.getElementById('root')).render(h(App));`;
const html = `<!doctype html><meta charset=utf-8><style>body{margin:0;font-family:'Noto Sans','Liberation Sans',sans-serif}.phone{width:100vw;height:844px;display:flex;flex-direction:column;overflow:hidden;background:#fff}.head{height:52px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 12px;border-bottom:1px solid #E5E7EB;font-size:17px}.head b{flex:1;padding:0 12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.screen{flex:1;min-height:0;position:relative;display:flex;flex-direction:column}</style><div id=root></div>`;

const LINES = ['En un lugar de la Mancha, de cuyo nombre no quiero acordarme,', 'no ha mucho tiempo que vivía un hidalgo de los de lanza en astillero,', 'adarga antigua, rocín flaco y galgo corredor.', 'Una olla de algo más vaca que carnero, salpicón las más noches,', 'duelos y quebrantos los sábados, lentejas los viernes,', 'consumían las tres partes de su hacienda.'];
const BOOK = []; let at = 8;
for (let c = 1; c <= 6; c++) { BOOK.push({ index: BOOK.length, text: `Capítulo ${c}`, type: 'heading', startTime: 0, endTime: 0 }); for (let i = 0; i < 18; i++) { const unmatched = i === 7; BOOK.push({ index: BOOK.length, text: LINES[i % 6], type: 'text', startTime: unmatched ? 0 : at, endTime: unmatched ? 0 : at + 5 }); if (!unmatched) at += 5; } BOOK.push({ index: BOOK.length, text: '', type: 'paragraph-break', startTime: 0, endTime: 0 }); }

const browser = await chromium.launch(); const results = [];
async function open({ lang = 'es', map = BOOK, audio = 'https://x/a.mp3', saved = 0, mapAt = '2026-12-01', width = 390, text = 'Primer párrafo del libro.\n\nSegundo párrafo del libro.', duration = 5400000 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2 }); page.setDefaultTimeout(6000);
  const writes = []; const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  await page.setContent(html); await page.exposeFunction('__write', (p) => { writes.push(p); });
  await page.evaluate(({ lang, map, audio, saved, mapAt, text, duration }) => {
    window.__lang = lang; window.__store = { noetia_access_token: 'a.reader.token' }; window.__title = 'Don Quijote de la Mancha'; window.__duration = duration;
    window.fetch = async () => ({ text: async () => text });
    window.__api = async (m, u, b) => { if (m === 'POST') { if (u.endsWith('/progress')) window.__write(b.phraseIndex); return {}; }
      if (u.endsWith('/sync-map')) { if (!map) throw new Error('404'); return { phrases: map, updatedAt: mapAt }; }
      if (u.endsWith('/progress')) return { phraseIndex: saved, updatedAt: '2026-12-02' }; if (u.endsWith('/fragments')) return []; if (u === '/users/me') return {};
      return { audioStreamUrl: audio, textFileUrl: text ? 't' : null }; };
  }, { lang, map, audio, saved, mapAt, text, duration });
  await page.addScriptTag({ path: REACT }); await page.addScriptTag({ path: REACT_DOM }); await page.addScriptTag({ content: bundle });
  await page.waitForTimeout(300);
  const r = { page, writes, errors, sleep: (ms) => page.waitForTimeout(ms),
    tab: (n) => page.getByRole('tab', { name: n }), btn: (n) => page.getByRole('button', { name: n }).first(),
    selected: () => page.locator('[role=tab][aria-selected=true]').innerText(),
    shot: (n) => page.screenshot({ path: path.join(OUT, 'screens', `${n}.png`) }),
    players: () => page.evaluate(() => [window.__native.players.size, window.__native.calls.filter(([c]) => c === 'load').length]),
    seeks: () => page.evaluate(() => window.__native.calls.filter(([c, s]) => c === 'set' && 'positionMillis' in s).map(([, s]) => s.positionMillis / 1000)),
    position: () => page.evaluate(() => [...window.__native.players.values()].map((p) => [p.position / 1000, p.shouldPlay, p.rate])[0]),
    lit: () => page.evaluate(() => [...document.querySelectorAll('[data-row]')].filter((r) => [...r.querySelectorAll('div')].some((d) => d.style.backgroundColor === 'rgb(219, 234, 254)')).map((r) => +r.dataset.row)),
    scroll: () => page.evaluate(() => Math.round(document.querySelector('[data-list]').scrollTop)), time: () => page.getByRole('slider').getAttribute('aria-valuetext') };
  return r;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const scenarios = {
  async 'three modes of a synchronized book'(ok) {
    const r = await open({ saved: 24 }); await r.sleep(700);
    ok('opens in reading, at the saved place', await r.selected() === 'Lectura' && await r.scroll() > 300, await r.scroll()); ok('no player', same(await r.players(), [0, 0])); await r.shot('01-reading-es');
    await r.tab('Escucha Activa').click(); await r.sleep(100); await r.shot('02-start-choice-es'); ok('warns about a place from an earlier visit', await r.page.getByText('No podemos confirmar').isVisible());
    ok('asks, and creates no player', await r.page.getByRole('dialog').isVisible() && same(await r.players(), [0, 0]));
    await r.btn(/Donde vas leyendo/).click(); await r.sleep(1200);
    ok('plays from the reading place', same(await r.seeks(), [BOOK[24].startTime]) && same(await r.lit(), [24]), [await r.seeks(), await r.lit()]); await r.shot('03-hybrid-es');
    await r.btn('Avanzar dos frases').click(); await r.btn('Avanzar dos frases').click(); await r.sleep(700);
    ok('two quick steps add up, over the unmatched phrase and the break', same(await r.lit(), [29]), await r.lit());
    const before = await r.scroll(); await r.tab('Solo audio').click(); await r.sleep(600); await r.shot('04-audio-only-es');
    ok('same player', same(await r.players(), [1, 1])); ok('text is not reachable', await r.page.getByRole('heading', { name: 'Don Quijote' }).isVisible() && await r.page.locator('[aria-hidden=true] [data-list]').count() === 1);
    const t = await r.position(); await r.btn('Avanzar 15 segundos').click(); await r.sleep(500); ok('15 s', Math.abs((await r.position())[0] - t[0] - 15) < 1.1, [t, await r.position()]);
    const rates = []; for (let i = 0; i < 5; i++) { await r.btn(/^Velocidad/).click(); await r.sleep(60); rates.push((await r.position())[2]); } ok('five rates', same(rates, [1.25, 1.5, 2, 0.75, 1]), rates);
    ok('full length in hours', /1:30:00$/.test(await r.time()), await r.time());
    await r.sleep(3500); const saves = r.writes.length; await r.sleep(6500); ok('audio only saves nothing', r.writes.length === saves, r.writes);
    ok('text did not move', await r.scroll() === before, [before, await r.scroll()]);
    await r.tab('Lectura').click(); await r.sleep(500); ok('reading releases the player and keeps the place', (await r.players())[0] === 0 && await r.scroll() === before, await r.scroll());
    await r.tab('Solo audio').click(); await r.sleep(100); await r.shot('05-return-choice-es'); ok('a place of this visit needs no warning', await r.page.getByText('No podemos confirmar').count() === 0 && await r.btn(/Donde vas leyendo/).isVisible()); ok('offers the heard place', await r.btn(/Continuar escuchando/).isVisible()); await r.btn('Cancelar').click(); ok('cancel stays in reading', await r.selected() === 'Lectura'); return r;
  },
  async 'choosing a phrase'(ok) {
    const r = await open(); await r.tab('Escucha Activa').click(); await r.btn('Elegir una frase').click(); await r.sleep(100); await r.shot('06-pick-es');
    await r.page.locator('[data-row="8"]').click(); await r.sleep(700); ok('an unmatched phrase starts at the one before', same(await r.lit(), [7]), await r.lit()); ok('banner gone', await r.page.getByText('Toca la frase desde donde').count() === 0); return r;
  },
  async 'audio without synchronization'(ok) {
    const r = await open({ map: null }); ok('Active Listening disabled', await r.tab('Escucha Activa').getAttribute('aria-disabled') === 'true'); await r.tab('Escucha Activa').click({ force: true }); ok('stays in reading', await r.selected() === 'Lectura');
    await r.tab('Solo audio').click(); await r.sleep(700); await r.shot('07-audio-without-sync-es'); ok('plays at once and says why', (await r.position())[1] && await r.page.getByRole('alert').innerText().then((x) => /sincronización/.test(x))); return r;
  },
  async 'narrow phone (320)'(ok) { const r = await open({ width: 320 }); await r.tab('Solo audio').click(); await r.btn('Desde el principio').click(); await r.sleep(500); await r.shot('12-narrow-es');
    ok('no label is cut', await r.page.evaluate(() => [...document.querySelectorAll('[role=tab] div')].every((d) => d.scrollHeight <= d.clientHeight + 1 && d.scrollWidth <= d.clientWidth + 1)));
    ok('targets of 44 and more', await r.page.evaluate(() => [...document.querySelectorAll('[role=tab]')].every((d) => d.clientHeight >= 44))); return r; },
  async 'text only book'(ok) { const r = await open({ map: null, audio: null }); ok('no selector, text readable', await r.page.getByRole('tab').count() === 0 && await r.page.getByText('Primer párrafo').isVisible()); await r.shot('08-text-only-book-es'); return r; },
  async 'audio book without text'(ok) { const r = await open({ map: null, text: null }); await r.sleep(300); ok('opens as audio only, silent', await r.selected() === 'Solo audio' && !(await r.position())[1]); await r.btn('Reproducir').click(); await r.sleep(600); ok('plays', (await r.position())[1]); return r; },
  async 'a place from an earlier visit, English'(ok) {
    const r = await open({ lang: 'en', saved: 24, mapAt: '2026-12-03' }); await r.tab('Active Listening').click(); await r.sleep(100); await r.shot('09-start-choice-earlier-visit-en'); ok('warns, and shows the phrase', await r.page.getByText("We can't confirm that this is exactly").isVisible() && await r.page.getByRole('dialog').getByText(BOOK[24].text).isVisible());
    await r.btn('From the beginning').click(); await r.sleep(1200); ok('nothing lit before narration', same(await r.lit(), [])); await r.tab('Audio only').click(); await r.sleep(300); await r.shot('10-audio-only-en'); return r;
  },
  async 'degraded synchronization'(ok) {
    const r = await open(); await r.tab('Escucha Activa').click(); await r.btn('Desde el principio').click(); await r.sleep(500); await r.page.locator('[data-row="3"]').click(); await r.sleep(600);
    await r.page.evaluate(() => { const n = window.__native; const real = n.setStatusForSound; n.setStatusForSound = (k, s) => ('positionMillis' in s ? new Promise(() => {}) : real(k, s)); });
    await r.page.locator('[data-row="10"]').click(); await r.sleep(14500); await r.shot('11-degraded-es'); ok('notice, no highlight, 15 s skips', /perdió su lugar/.test(await r.page.getByRole('alert').innerText()) && same(await r.lit(), []) && await r.btn('Avanzar 15 segundos').isVisible(), await r.lit()); return r;
  },
  async 'leaving and coming back'(ok) {
    const r = await open(); await r.tab('Solo audio').click(); await r.btn('Desde el principio').click(); await r.sleep(600); await r.page.evaluate(() => window.__open(false)); await r.sleep(300); ok('leaving releases the player', (await r.players())[0] === 0);
    await r.page.evaluate(() => window.__open(true)); await r.sleep(300); ok('opens in reading again', await r.selected() === 'Lectura'); await r.page.mouse.move(200, 400); await r.page.mouse.wheel(0, 900); await r.sleep(3400); ok('scrolling by hand saves the reading place once', r.writes.length === 1 && r.writes[0] > 10, r.writes); return r;
  },
};
for (const [name, run] of Object.entries(scenarios)) {
  const checks = []; let r = null; let error = null; try { r = await run((n, p, d) => checks.push({ name: n, pass: Boolean(p), detail: p ? undefined : d })); } catch (e) { error = e.message.split('\n')[0]; }
  if (r?.errors.length) checks.push({ name: 'no errors in the page', pass: false, detail: r.errors });
  const pass = !error && checks.every((c) => c.pass); results.push({ name, pass, error, checks }); console.log(pass ? 'PASS' : 'FAIL', name, error ?? ''); checks.filter((c) => !c.pass).forEach((c) => console.log('   ✕', c.name, JSON.stringify(c.detail)));
}
fs.writeFileSync(path.join(OUT, 'render.json'), JSON.stringify({ kind: 'browser approximation of the mobile screen; no device', engine: `chromium ${browser.version()}`, scenarios: results }, null, 1));
console.log(`${results.filter((r) => r.pass).length}/${results.length} scenarios, ${results.flatMap((r) => r.checks).filter((c) => c.pass).length} checks`); await browser.close();
