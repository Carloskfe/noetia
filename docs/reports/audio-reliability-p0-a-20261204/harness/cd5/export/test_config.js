'use strict';
// NEM-027 C/D-5 — unit tests for export r4 requireConfig (PA-CD-27). Library mode: no I/O, no client modules loaded.
process.env.NEM027_CD5_LIBRARY_MODE = '1';
const assert = require('assert');
const path = require('path');
const T = path.resolve(process.argv[2] || path.join(__dirname, 'prod-readonly-object-export-v4.js'));
const t = require(T);
const VALID = { DB_HOST: 'pg', DB_PORT: '5432', DB_USER: 'reader', DB_PASS: 'Z-SENTINEL-db', DB_NAME: 'exq', MINIO_ENDPOINT: '127.0.0.1',
  MINIO_PORT: '9921', MINIO_ACCESS_KEY: 'Z-SENTINEL-ak', MINIO_SECRET_KEY: 'Z-SENTINEL-sk', MINIO_USE_SSL: 'false' };
let n = 0;
const refused = (env, names) => {
  let err;
  try { t.requireConfig(env); } catch (e) { err = e; }
  assert(err instanceof t.ConfigError, `expected refusal for ${JSON.stringify(names)}`);
  for (const k of names) assert(err.message.includes(k), `${err.message} lacks ${k}`);
  assert(!/Z-SENTINEL|minioadmin|changeme/.test(err.message), 'refusal message leaks a value');
  n++;
};
const without = (k) => { const e = { ...VALID }; delete e[k]; return e; };
for (const k of t.REQUIRED_ENV) { refused(without(k), [k]); refused({ ...VALID, [k]: '' }, [k]); refused({ ...VALID, [k]: '   ' }, [k]); }
refused({}, t.REQUIRED_ENV);
refused({ ...VALID, DB_PORT: '54x2' }, ['DB_PORT']); refused({ ...VALID, MINIO_PORT: '70000' }, ['MINIO_PORT']); refused({ ...VALID, DB_PORT: '0' }, ['DB_PORT']);
refused({ ...VALID, MINIO_USE_SSL: 'yes' }, ['MINIO_USE_SSL']); refused({ ...VALID, MINIO_USE_SSL: 'TRUE' }, ['MINIO_USE_SSL']);
refused({ ...VALID, MINIO_ACCESS_KEY: 'minioadmin' }, ['MINIO_ACCESS_KEY(known default)']);
refused({ ...VALID, MINIO_SECRET_KEY: 'MinioAdmin' }, ['MINIO_SECRET_KEY(known default)']);
refused({ ...VALID, MINIO_SECRET_KEY: 'changeme' }, ['MINIO_SECRET_KEY(known default)']); refused({ ...VALID, DB_PASS: 'noetia' }, ['DB_PASS(known default)']);
refused({ ...VALID, MINIO_ACCESS_KEY: 'Z-SENTINEL-ak ' }, ['MINIO_ACCESS_KEY']); refused({ ...VALID, DB_PASS: 'Z-SENTINEL\n' }, ['DB_PASS']);
refused({ ...without('DB_USER'), MINIO_PORT: '99999' }, ['DB_USER', 'MINIO_PORT']);
const c = t.requireConfig(VALID); n++;
assert.deepStrictEqual(c.db, { host: 'pg', port: 5432, user: 'reader', password: 'Z-SENTINEL-db', database: 'exq' });
assert.strictEqual(c.s3.endpoint, 'http://127.0.0.1:9921');
assert.strictEqual(t.requireConfig({ ...VALID, MINIO_USE_SSL: 'true' }).s3.endpoint, 'https://127.0.0.1:9921'); n++;
const src = require('fs').readFileSync(T, 'utf8');
assert(!/process\.env\.(DB|MINIO)_/.test(src), 'direct environment reads remain'); n++;
assert(src.indexOf('requireConfig(process.env)') < src.indexOf("require('@aws-sdk/client-s3')"), 'config validated before client modules load'); n++;
console.log(`config unit tests: ${n} passed`);
