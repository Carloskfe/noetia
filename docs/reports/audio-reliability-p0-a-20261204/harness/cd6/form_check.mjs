// NEM-027 C/D-6 — offline behaviour check of the two operator forms (Chromium, file://, container with --network none).
// Inputs typed here are SYNTHETIC test values; the downloaded JSON files are inspected and DISCARDED (never evidence).
// usage: node form_check.mjs <playwright-core-dir> <listening-dir> <fa1-dir> <out-summary.json>
import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const [, , pwc, LDIR, FDIR, OUT] = process.argv;
const { chromium } = require(pwc);
const summary = { note: 'synthetic inputs; downloads inspected then discarded', listening: {}, fa1: {} };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  // ── listening form ──
  const ctx = await browser.newContext({ acceptDownloads: true }); const page = await ctx.newPage();
  const net = []; page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) net.push(r.url()); });
  await page.goto('file://' + path.join(LDIR, 'listening-form-v2.html'));
  const wavs = fs.readdirSync(LDIR).filter((f) => f.endsWith('.wav')).map((f) => path.join(LDIR, f));
  await page.setInputFiles('#files', wavs);
  await page.waitForFunction(() => /12\/12/.test(document.getElementById('hash').textContent), null, { timeout: 30000 });
  summary.listening.hash_check = await page.textContent('#hash');
  await page.click('[data-play="E01"]'); await page.waitForTimeout(1500); await page.keyboard.press('Space');
  summary.listening.mark_text = await page.textContent('#m-E01');
  await page.fill('#t-E01', 'texto sintetico de prueba'); await page.fill('#who', 'form-check (synthetic)');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dl')]);
  const j = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  const e01 = j.responses.find((r) => r.id === 'E01');
  summary.listening.download = { responses: j.responses.length, has_sealed_ref_sha: /^[0-9a-f]{64}$/.test(j.sealed_expected_reference_sha256),
    e01_mark_in_asset_seconds: e01.first_word_mark_s, e01_mark_after_excerpt_file_start: e01.first_word_mark_s >= 24.71, other_marks_null: j.responses.filter((r) => r.id !== 'E01').every((r) => r.first_word_mark_s === null) };
  summary.listening.external_requests = net;
  await ctx.close();
  // ── FA-1 form ──
  const c2 = await browser.newContext({ acceptDownloads: true }); const p2 = await c2.newPage();
  const net2 = []; p2.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) net2.push(r.url()); });
  await p2.goto('file://' + path.join(FDIR, 'fa1-form.html'));
  const n = await p2.locator('#tb tbody tr').count();
  const fill = async (base) => { for (let k = 0; k < n; k++) { await p2.fill('#s' + k, String(base + k * 0.1)); await p2.fill('#e' + k, String(base + 1 + k * 0.1)); await p2.fill('#u' + k, '0.05'); } };
  await p2.fill('#op', 'form-check (synthetic)'); await fill(1.0);
  await p2.click('#lock');
  summary.fa1.rows = n;
  summary.fa1.after_lock_fields_empty = await p2.evaluate((n) => [...Array(n).keys()].every((k) => document.getElementById('s' + k).value === ''), n);
  summary.fa1.status_after_lock = await p2.textContent('#status');
  await fill(1.02);
  const [d2] = await Promise.all([p2.waitForEvent('download'), p2.click('#dl')]);
  const f = JSON.parse(fs.readFileSync(await d2.path(), 'utf8'));
  summary.fa1.download = { form: f.form, pass1_rows: f.pass1.rows.length, pass2_rows: f.pass2.rows.length, pass1_start0: f.pass1.rows[0].start_s, pass2_start0: f.pass2.rows[0].start_s };
  summary.fa1.external_requests = net2;
  await c2.close();
} finally { await browser.close(); }
fs.writeFileSync(OUT, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary));
