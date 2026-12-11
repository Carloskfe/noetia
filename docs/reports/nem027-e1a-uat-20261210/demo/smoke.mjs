// NEM-027 E-1A-UAT: technical smoke test of the RUNNING demonstration, doing the steps of the acceptance form with real
// clicks. It shows that the demonstration works. It is not user acceptance and it does not judge what is heard.
// usage: node smoke.mjs <playwright-core dir> <engine> <out dir> [id regex]
import fs from 'node:fs';
import { createRequire } from 'node:module';
const [pwDir, engine, out, only] = process.argv.slice(2);
const pw = createRequire(import.meta.url)(pwDir);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f().catch(() => false)) return true; await sleep(50); } return false; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const browser = await pw[engine].launch();
const outside = new Set();
const T = {
  es: { go: 'Abrir Modo Escucha Activa', start: 'Desde el principio', close: 'Cerrar panel de audio', fwd: 'Avanzar dos frases', back: 'Retroceder dos frases', play: 'Reproducir', pause: 'Pausar', solo: 'Solo audio — ocultar texto', text: 'Ver texto — Escucha Activa', here: 'Mover aquí', tap: 'Toca donde vas leyendo', f10: 'Avanzar 10 segundos', b10: 'Retroceder 10 segundos', where: '¿Dónde empezamos?', lost: /El audio perdió su lugar/, stuck: /El audio no pudo llegar a ese punto/, failed: /La reproducción se detuvo/, nosync: /aún no tiene sincronización/, unsure: /^No podemos confirmar que aquí te quedaste exactamente\.$/, cont: /^Continuar escuchando/, from: (n) => `Continuar desde frase ${n}`, speed: (s) => `Velocidad: ${s}×` },
  en: { go: 'Open Active Listening Mode', start: 'From the beginning', close: 'Close audio panel', fwd: 'Forward two phrases', back: 'Back two phrases', play: 'Play', pause: 'Pause', solo: 'Audio only — hide text', text: 'Show text — Active Listening', where: 'Where do we start?', speed: (s) => `Speed: ${s}×` },
};
async function visit({ person = '1', lang = 'es' } = {}, context) {
  context ??= await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.addInitScript(() => { // observation only
    const q = (window.__q = { els: [], seeks: [] }); const Real = window.Audio;
    window.Audio = function (...a) { const el = new Real(...a); el.volume = 0.01; q.els.push(el); return el; };
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { ...d, set(v) { q.seeks.push(v); d.set.call(this, v); } });
  });
  context.on('request', (r) => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith('http://localhost:3900/')) outside.add(u); });
  const home = await context.newPage();
  home.setDefaultTimeout(8000);
  await home.goto('http://localhost:3900/demo');
  await home.getByRole('button', { name: `Person ${person}` }).click();
  await home.getByRole('button', { name: lang === 'es' ? 'Español' : 'English' }).click();
  const t = T[lang];
  const state = (book) => home.evaluate(() => fetch('/demo/state').then((r) => r.json())).then((s) => s.places.find((p) => p.book === book && p.person === person) ?? { number: null, saves: 0 });
  const open = async (book) => {
    const [page] = await Promise.all([context.waitForEvent('page'), home.locator(`#books a[href="/reader/${book}"]`).click()]);
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    await page.getByRole('button', { name: /Capítulos|Chapters/ }).or(page.getByText(/No hay contenido|No content|^Párrafo 1\./)).first().waitFor({ timeout: 20000 });
    const b = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).locator('visible=true').first();
    const r = {
      page, b, t, state: () => state(book),
      audio: () => page.evaluate(() => { const e = window.__q.els; const a = e.at(-1); return a ? { n: e.length, t: a.currentTime, paused: a.paused, playing: e.filter((x) => !x.paused).length, rate: a.playbackRate } : { n: 0, playing: 0 }; }),
      seeks: () => page.evaluate(() => window.__q.seeks),
      pages: () => page.getByText(/^\d+ \/ \d+$/).first().innerText(),
      lit: () => page.evaluate(() => [...document.querySelectorAll('.bg-sky-300')].map((e) => Number(e.dataset.phraseIndex) + 1)),
      // A real click where the phrase is shown. Playwright's own box for text in columns is wrong on later pages.
      phrase: async (n) => {
        const at = () => page.evaluate((i) => { const q = document.querySelector(`[data-phrase-index="${i}"]`).getClientRects()[0]; const x = q.x + Math.min(40, q.width / 2); const y = q.y + q.height / 2; return document.elementFromPoint(x, y)?.closest(`[data-phrase-index="${i}"]`) ? [x, y] : null; }, n - 1);
        if (!await until(async () => (await at()) !== null)) throw new Error(`phrase ${n} is not on the screen`);
        await sleep(300); await page.mouse.click(...await at());
      },
      on: (n, ms) => until(async () => same(await r.lit(), [n]), ms),
      says: (x, ms = 8000) => until(async () => (await page.getByText(x).locator('visible=true').count()) > 0, ms),
      shot: (name) => (engine === 'chromium' ? page.screenshot({ path: `${out}/${name}.png` }) : null),
    };
    r.listen = async () => { await b(t.go).click(); await b(t.start).click(); return until(async () => (await r.audio()).t > 0.3); };
    r.pausedAt = async (n) => { if (!(await r.audio()).paused) await b(t.pause).click(); await r.phrase(n); return r.on(n); };
    return r;
  };
  return { home, context, open, state, t };
}
let errors = []; let notes = [];
const S = {
  async 'R-1 R-2'(ok) {
    const v = await visit(); const r = await v.open('uat-a');
    ok('no headphones', (await r.b(r.t.go).count()) === 0);
    await until(async () => Number((await r.pages()).split('/')[1]) > 1); const a = await r.pages(); await r.page.keyboard.press('ArrowRight'); await sleep(500); const b = await r.pages();
    ok('several pages, one at a time', Number(a.split('/')[1]) >= 8 && Number(b.split('/')[0]) === Number(a.split('/')[0]) + 1, [a, b]);
    await r.shot('book-a-pages');
    await r.b(/diseño de lectura/).click(); await r.page.mouse.move(600, 500); await r.page.mouse.wheel(0, 2500); await sleep(800);
    ok('scrolls', await until(() => r.page.evaluate(() => window.scrollY > 300))); await r.b(/diseño de lectura/).click(); ok('and back to pages', /^\d+ \//.test(await r.pages()));
  },
  async 'R-3 R-4 R-5'(ok) {
    const v = await visit({ person: '2' }); await v.home.locator('#reset').click();
    let r = await v.open('uat-b'); await until(async () => / 2$/.test(await r.pages())); await sleep(500); await r.page.keyboard.press('ArrowRight'); await sleep(3000);
    const s = await r.state(); ok('the page is saved', s.number > 15 && s.saves === 1, s);
    await r.page.close(); r = await v.open('uat-b');
    ok('opens there, and says so', await r.says(r.t.unsure) && await until(async () => /^2 \//.test(await r.pages())), await r.pages());
    await r.shot('reopened-unconfirmed');
    await sleep(8000); ok('opening saved nothing', (await r.state()).saves === s.saves, await r.state());
    await v.home.getByRole('button', { name: 'Person 1' }).click(); const other = await v.open('uat-b'); await sleep(800);
    ok('the other person starts at the beginning', /^1 \//.test(await other.pages()) && !(await other.says(other.t.unsure, 500)));
  },
  async 'R-6 a book without audio keeps the place (K-1)'(ok) {
    const v = await visit(); await v.home.locator('#reset').click(); let r = await v.open('uat-a'); await until(async () => Number((await r.pages()).split('/')[1]) > 4); await sleep(500);
    for (let i = 0; i < 4; i += 1) { await r.page.keyboard.press('ArrowRight'); await sleep(400); } await sleep(2500);
    const s = await r.state(); ok('page 5 is saved', /^5 \//.test(await r.pages()) && s.number > 30, [await r.pages(), s]);
    await r.page.close(); r = await v.open('uat-a');
    ok('and it opens there', await until(async () => /^5 \//.test(await r.pages())) && await r.says(r.t.unsure), await r.pages());
    await sleep(3000); ok('opening saves nothing', (await r.state()).saves === s.saves);
    await r.page.keyboard.press('ArrowLeft'); await sleep(2500); ok('a page back is saved', (await r.state()).number < s.number, await r.state());
    await r.b(/diseño de lectura/).click(); await sleep(800); await r.page.mouse.move(600, 500); for (let i = 0; i < 8; i += 1) { await r.page.mouse.wheel(0, 600); await sleep(120); } await sleep(3000);
    ok('scrolling is saved', (await r.state()).saves > s.saves + 1, await r.state());
  },
  async 'R-7 only a text file'(ok) {
    const v = await visit(); await v.home.locator('#reset').click(); const r = await v.open('uat-t'); ok('it can be read', await r.says(/Párrafo 3\./));
    await r.page.mouse.move(600, 500); for (let i = 0; i < 6; i += 1) { await r.page.mouse.wheel(0, 600); await sleep(120); } await sleep(2500);
    ok('no place is invented', (await r.state()).saves === 0 && await r.page.evaluate(() => window.scrollY) > 300, await r.state()); await r.shot('book-t');
  },
  async 'H-1 H-2 H-4 H-5 H-6 H-7 U-3'(ok) {
    const v = await visit(); const r = await v.open('uat-b');
    ok('H-1 starts', await r.listen() && await r.on(2, 3000) && await r.on(3, 6000), [await r.lit(), await r.audio()]);
    await r.shot('book-b-listening');
    ok('H-2 paused, 8', await r.pausedAt(8)); await r.b(r.t.play).click(); await sleep(800);
    await r.phrase(4); await r.b(r.t.here).click(); ok('H-2 playing, 4', await r.on(4) && !(await r.audio()).paused);
    await r.b(r.t.pause).click(); await r.phrase(13); ok('H-4 title → 14', await r.on(14), await r.lit());
    await r.pausedAt(4); await r.b(r.t.fwd).click(); ok('H-5 4 → 6', await r.on(6), await r.lit()); await r.b(r.t.back).click(); ok('H-5 → 4', await r.on(4));
    await r.pausedAt(11); await r.b(r.t.fwd).click(); ok('H-6 11 → 15', await r.on(15), await r.lit()); await r.b(r.t.back).click(); ok('H-6 → 11', await r.on(11), await r.lit());
    await r.pausedAt(2); ok('U-3 back disabled', await r.b(r.t.back).isDisabled());
    for (let i = 0; i < 3; i += 1) await r.b(r.t.fwd).click(); ok('H-7 three presses → 8', await r.on(8), await r.lit());
    await r.page.keyboard.press('ArrowRight'); await sleep(500); await r.pausedAt(35); ok('U-3 forward disabled', await r.b(r.t.fwd).isDisabled());
  },
  async 'H-3 unmatched, wrong time, wrong identity'(ok) {
    const v = await visit(); const r = await v.open('uat-d'); await r.listen();
    ok('an untold introduction has no highlight', same(await r.lit(), [])); ok('then phrase 4', await r.on(4, 9000), await r.lit());
    await r.b(r.t.pause).click(); await r.phrase(8); ok('8 → 6', await r.on(6), await r.lit());
    const c = (await r.seeks()).length; await r.phrase(1); await r.phrase(15); await sleep(700); ok('1 and 15 move nothing', (await r.seeks()).length === c && same(await r.lit(), [6]), await r.seeks());
    await r.phrase(10); ok('10 (wrong time) → 9', await r.on(9), await r.lit());
    await r.pausedAt(14); await r.b(r.t.play).click(); ok('15 is highlighted when heard', await r.on(15, 6000), await r.lit()); await sleep(3500);
    ok('15 is never saved', (await r.state()).number !== 15, await r.state());
  },
  async 'H-8 H-9 H-10'(ok) {
    const v = await visit(); const r = await v.open('uat-b'); await r.listen(); await sleep(1500);
    await r.b(r.t.pause).click(); const { t } = await r.audio(); await sleep(2000); ok('H-8 still', (await r.audio()).t === t); await r.b(r.t.play).click();
    ok('H-8 goes on', await until(async () => { const a = await r.audio(); return a.t > t + 0.3 && a.t < t + 2; }));
    for (const s of [0.75, 1, 1.25, 1.5, 2]) { await r.b(r.t.speed(s)).click(); const a = (await r.audio()).t; const w = Date.now(); await sleep(1500); const rate = ((await r.audio()).t - a) / ((Date.now() - w) / 1000); ok(`H-9 ${s}×`, Math.abs(rate - s) < 0.3 && (await r.b(r.t.speed(s)).getAttribute('aria-pressed')) === 'true', rate); }
    await r.page.locator('aside input[type=range]').evaluate((e) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '110'); e.dispatchEvent(new Event('input', { bubbles: true })); }); ok('H-10 ends by itself', await until(async () => (await r.audio()).paused && (await r.audio()).t > 116, 12000), await r.audio());
    await sleep(1000); ok('H-10 stays there', (await r.audio()).paused); await r.b(r.t.play).click(); ok('H-10 starts again', await until(async () => { const a = await r.audio(); return !a.paused && a.t > 0.2 && a.t < 4; }), await r.audio());
  },
  async 'A-1 A-2 A-3'(ok) {
    const v = await visit(); const r = await v.open('uat-c'); ok('A-1 no text', await r.says(/No hay contenido/)); ok('A-1 plays', await r.listen()); ok('A-1 notice', await r.says(r.t.nosync)); await r.shot('book-c-audio-only');
    const a = (await r.audio()).t; await r.b(r.t.f10).click(); ok('A-2 +10 s', await until(async () => { const x = (await r.audio()).t; return x > a + 9.5 && x < a + 13; }), [a, await r.audio()]);
    await r.b(r.t.speed(1.5)).click(); ok('A-3', (await r.audio()).rate === 1.5);
  },
  async 'A-4 M-5'(ok) {
    const v = await visit(); const r = await v.open('uat-b'); await r.listen(); await until(async () => (await r.audio()).t > 8, 12000);
    await r.b(r.t.solo).click(); ok('goes on', !(await r.audio()).paused && (await r.audio()).t > 8); await sleep(3000); const s = await r.state(); await sleep(9000);
    ok('A-4 position and saves unchanged', same(await r.state(), s), [s, await r.state()]); await r.shot('book-b-audio-only-view');
    const t = (await r.audio()).t; for (let i = 0; i < 4; i += 1) { await r.b(r.t.text).click(); await r.b(r.t.solo).click(); }
    const a = await r.audio(); ok('M-5 one voice, no restart', a.n === 1 && a.playing === 1 && a.t >= t && a.t < t + 8, a);
  },
  async 'M-1 M-2 M-3 M-4'(ok) {
    const v = await visit(); const r = await v.open('uat-b'); await r.listen(); await until(async () => (await r.audio()).t > 5, 9000);
    await r.b(r.t.close).click(); ok('M-1 silent', await until(async () => (await r.audio()).playing === 0, 1500)); const { t } = await r.audio(); await sleep(3000); ok('M-1 stays silent, no highlight', (await r.audio()).t === t && same(await r.lit(), []));
    await r.phrase(9); await sleep(300); await r.b(r.t.go).click();
    ok('M-3 asks in silence, four answers', await r.says(r.t.where) && (await r.audio()).playing === 0 && await r.b(r.t.cont).isVisible() && await r.b(r.t.tap).isVisible() && await r.b(r.t.from(9)).isVisible() && await r.b(r.t.start).isVisible()); await r.shot('question');
    await r.b(r.t.cont).click(); ok('M-4 goes on where it stopped', await until(async () => { const a = await r.audio(); return !a.paused && a.t > t + 0.3 && a.t < t + 3; }), [t, await r.audio()]);
    await r.b(r.t.solo).click(); await r.b(/Modo Audio activo/).click(); ok('M-2 silent', await until(async () => (await r.audio()).playing === 0, 2000));
    ok('M-2 text is back', await until(() => r.page.locator('[data-phrase-index="1"]').first().isVisible()));
    await r.phrase(9); await r.b(r.t.go).click(); await r.b(r.t.from(9)).click(); ok('M-4 from phrase 9', await r.on(9), await r.lit());
  },
  async 'F-1 short interruption'(ok) {
    const v = await visit(); const r = await v.open('uat-r1'); await r.listen();
    ok('goes on past the break', await until(async () => (await r.audio()).t > 20, 45000), await r.audio());
    const a = await r.audio(); ok('through a new player, one voice, never from the beginning', a.n >= 2 && a.playing === 1 && !(await r.seeks()).includes(0), [a, await r.seeks()]); ok('no notice', !(await r.says(r.t.failed, 200)) && !(await r.says(r.t.lost, 200)));
  },
  async 'F-2 a jump that does not arrive'(ok) {
    const v = await visit(); await v.home.locator('#reset').click(); const r = await v.open('uat-r3'); await r.listen(); await r.on(4, 12000); await r.phrase(20); await r.b(r.t.here).click();
    // WebKit reports a landing where it has no data yet (documented in E-1A-I1): it stands there, and goes on when the data comes.
    ok(engine === 'webkit' ? 'waits there and arrives' : 'returns by itself', engine === 'webkit' ? await until(async () => (await r.audio()).t > 63, 40000) : await until(async () => { const a = await r.audio(); return (await r.seeks()).at(-1) < 15 && !a.paused && a.t < 25 && (await r.lit()).length === 1 && (await r.lit())[0] < 10; }, 25000), [await r.audio(), await r.lit(), await r.seeks()]);
    if (engine !== 'webkit') { await sleep(3000); ok('20 not saved', (await r.state()).number < 10, await r.state()); }
  },
  async 'F-3 F-6 the saved place cannot be reached, and trying again (K-2)'(ok) {
    const v = await visit(); await v.home.locator('#reset').click(); const r = await v.open('uat-r3'); await r.phrase(20); await until(async () => (await r.state()).number === 20);
    await r.b(r.t.go).click(); await r.b(r.t.from(20)).click(); const heard = []; const lit = [];
    for (let i = 0; i < 24; i += 1) { await sleep(500); const a = await r.audio(); if (!a.paused) heard.push(a.t); lit.push(...await r.lit()); }
    ok('never anywhere else', heard.every((t) => t > 60) && lit.every((n) => n === 20), [heard, lit]); ok('the saved place is kept', (await r.state()).number === 20, await r.state());
    if (engine !== 'webkit') { // WebKit claims to have arrived and waits there, without a notice
      ok('silence and a notice', await r.says(r.t.stuck, 1000) && (await r.audio()).paused, await r.audio()); await r.shot('place-not-reached');
      await r.b(r.t.play).click(); ok('too early: the same notice again', await until(async () => (await r.audio()).paused, 12000) && await r.says(r.t.stuck, 1000));
      await sleep(10000); ok('late audio starts nothing', (await r.audio()).paused && (await r.state()).number === 20);
      await r.b(r.t.play).click();
    }
    ok('then it plays from there', await until(async () => { const a = await r.audio(); return !a.paused && a.t > 62.2; }, 40000) && !(await r.says(r.t.stuck, 100)), await r.audio());
    await sleep(2500); ok('and goes on being saved', (await r.state()).number >= 20, await r.state());
  },
  async 'F-4 useless synchronization'(ok) {
    const v = await visit(); const r = await v.open('uat-e'); await r.listen(); ok('notice', await r.says(r.t.nosync)); await sleep(5000); ok('no highlight, plays on', same(await r.lit(), []) && (await r.audio()).t > 4, await r.lit()); ok('10 s', await r.b(r.t.f10).isVisible()); await r.shot('book-e');
    await r.b(r.t.solo).click(); await sleep(1500); ok('audio only', (await r.audio()).playing === 1 && await r.b(r.t.f10).isVisible()); ok('nothing saved', (await r.state()).saves === 0, await r.state());
  },
  async 'F-5 it does not come back'(ok) {
    const v = await visit(); const r = await v.open('uat-r2'); await r.listen(); ok('stops with a notice', await r.says(r.t.failed, 60000), await r.audio()); await r.shot('playback-stopped');
    const n = (await r.audio()).n; await sleep(4000); ok('bounded, silent, text there', n <= 5 && (await r.audio()).n === n && (await r.audio()).playing === 0 && await r.page.locator('[data-phrase-index="3"]').first().isVisible(), n);
    await r.b(r.t.play).click(); await sleep(500); ok('play ends in the same notice', await r.says(r.t.failed, 60000));
  },
  async 'F-7 audio that is slow to load'(ok) {
    const v = await visit(); await v.home.locator('#reset').click(); const r = await v.open('uat-r4'); await r.b(r.t.go).click(); await r.b(r.t.start).click(); const t0 = Date.now();
    await sleep(4000); ok('silent at first, nothing lit or saved', (await r.audio()).t === 0 && same(await r.lit(), []) && (await r.state()).saves === 0, [await r.audio(), await r.lit()]);
    ok('then it starts by itself, at the beginning', await until(async () => { const a = await r.audio(); return a.t > 0.5 && a.t < 4 && same(await r.lit(), [2]); }, 15000), [await r.audio(), Date.now() - t0]); ok('one player', (await r.audio()).n === 1);
  },
  async 'M-6 back to reading during a jump'(ok) {
    const v = await visit(); await v.home.locator('#reset').click(); const r = await v.open('uat-r3'); await r.listen(); await r.on(4, 12000); await sleep(1200); const was = (await r.audio()).t;
    await r.phrase(20); await r.b(r.t.here).click(); await r.b(r.t.close).click(); await sleep(5000);
    ok('silent, and the target is not saved', (await r.audio()).playing === 0 && (await r.state()).number < 10, [await r.audio(), await r.state()]);
    await r.b(r.t.go).click(); const label = await r.b(r.t.cont).innerText(); const s = Number(/0:(\d\d)/.exec(label)?.[1] ?? 99);
    ok('it offers the time really heard', Math.abs(s - was) < 2, [label, was]); await r.b(r.t.cont).click(); ok('and goes on there', await until(async () => { const a = await r.audio(); return !a.paused && a.t > was - 1 && a.t < was + 5; }, 12000), [was, await r.audio()]);
  },
  async 'U-1 English'(ok) {
    const v = await visit({ lang: 'en' }); const r = await v.open('uat-b'); ok('listens', await r.listen()); ok('labels', await r.b(r.t.fwd).isVisible() && await r.says(/^2 phrases$/) && await r.b(r.t.solo).isVisible()); await r.shot('english');
    await r.b(r.t.solo).click(); ok('audio only', await r.b(r.t.text).isVisible());
  },
  async 'form and library'(ok) {
    const v = await visit();
    const before = await v.home.evaluate(() => fetch('/demo/record').then((r) => r.json())); // a person's record is never touched
    if (before.savedAt) return ok('SKIPPED: there is a record already', true);
    await v.home.locator('#tests .card').first().getByRole('button', { name: 'Fail' }).click(); ok('severity asked', await v.home.getByText('Severity').first().isVisible());
    await v.home.locator('#tests .card').first().getByRole('textbox').first().fill('SMOKE TEST | not a person'); ok('saved', await until(async () => /^Saved/.test(await v.home.locator('#saved').innerText())));
    const rec = await v.home.evaluate(() => fetch('/demo/record').then((r) => r.json())); ok('in the record', rec.results['R-1'].result === 'fail' && rec.results['R-1'].actual.startsWith('SMOKE'), rec);
    if (engine === 'chromium') await v.home.screenshot({ path: `${out}/demo-page.png` });
    ok('all 38 tests and 10 books', await v.home.locator('#tests > .card').count() === 38 && await v.home.locator('#books tr').count() === 10);
    const p = await v.context.newPage(); await p.goto('http://localhost:3900/library'); ok('the app’s own library lists the books', await until(() => p.getByText('B · El faro (sincronizado)').first().isVisible(), 10000));
  },
};
const result = { engine, version: browser.version(), setup: await fetch('http://localhost:3900/demo/setup').then((r) => r.json()).then((s) => s.build), scenarios: [] };
for (const [name, run] of Object.entries(S)) {
  if (only && !new RegExp(only).test(name)) continue;
  const checks = []; errors = []; notes = []; let error = null; const t0 = Date.now();
  try { await run((what, pass, got) => checks.push(pass ? { what, ok: true } : { what, ok: false, got: got ?? null })); } catch (e) { error = String(e).slice(0, 400); }
  for (const c of browser.contexts()) await c.close().catch(() => {});
  const pass = !error && !errors.length && checks.every((c) => c.ok);
  result.scenarios.push({ name, pass, seconds: Math.round((Date.now() - t0) / 1000), checks, error, pageErrors: errors, notes });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} (${Math.round((Date.now() - t0) / 1000)} s)${error ? ` ERROR ${error}` : ''}${errors.length ? ` PAGE ${errors[0]}` : ''}`);
  notes.forEach((n) => console.log('   ·', JSON.stringify(n)));
  checks.filter((c) => !c.ok).forEach((c) => console.log('   ✕', c.what, JSON.stringify(c.got)));
}
result.requestsOutside = [...outside];
fs.writeFileSync(`${out}/smoke-${engine}.json`, JSON.stringify(result, null, 1));
console.log(`${engine} ${result.version}: ${result.scenarios.filter((s) => s.pass).length}/${result.scenarios.length}; requests outside the demonstration: ${outside.size}`);
await Promise.race([browser.close(), sleep(8000)]); process.exit(0);
