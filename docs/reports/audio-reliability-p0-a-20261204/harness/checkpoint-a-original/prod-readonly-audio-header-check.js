// ARP0-A — READ-ONLY audio packaging check. Run by the PO inside the api container, e.g.
//   docker compose --env-file .env.production -f docker-compose.server.yml exec -T api node - < prod-readonly-audio-header-check.js
// For each book audio object referenced by books."audioStreamKey" (MinIO keys only) it issues one HEAD
// and one ranged GET of the first 64 KiB, then compares the leading Xing/Info header (frames, bytes)
// with the real object size. It never writes, never downloads whole objects, prints no URLs/credentials.
const { S3Client, HeadObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { Client } = require('pg');
const s3 = new S3Client({
  endpoint: `http://${process.env.MINIO_ENDPOINT || 'storage'}:${process.env.MINIO_PORT || 9000}`,
  region: 'us-east-1', forcePathStyle: true,
  credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY, secretAccessKey: process.env.MINIO_SECRET_KEY },
});
const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] }; // MPEG1/2/2.5
function parse(buf, size) {
  let o = 0;
  if (buf.slice(0, 3).toString('latin1') === 'ID3') { o = 10 + ((buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9]); }
  const h = buf.indexOf(Buffer.from('Xing'), o) >= 0 ? buf.indexOf(Buffer.from('Xing'), o) : buf.indexOf(Buffer.from('Info'), o);
  if (h < 0) return { header: 'none' };
  let p = o; while (p < buf.length - 1 && !(buf[p] === 0xff && (buf[p + 1] & 0xe0) === 0xe0)) p++;
  const ver = (buf[p + 1] >> 3) & 3; const sr = (SR[ver] || [])[(buf[p + 2] >> 2) & 3];
  const spf = ver === 3 ? 1152 : 576;
  const flags = buf.readUInt32BE(h + 4); let q = h + 8; let frames = null, bytes = null;
  if (flags & 1) { frames = buf.readUInt32BE(q); q += 4; }
  if (flags & 2) { bytes = buf.readUInt32BE(q); }
  const declared = frames && sr ? +(frames * spf / sr).toFixed(1) : null;
  return { header: buf.slice(h, h + 4).toString('latin1'), declaredSeconds: declared, declaredBytes: bytes,
           objectBytes: size, declaredShareOfObject: bytes ? +(bytes / size).toFixed(3) : null };
}
(async () => {
  const db = new Client({ host: process.env.DB_HOST || 'db', user: process.env.DB_USER || 'noetia', password: process.env.DB_PASS, database: process.env.DB_NAME || 'noetia' });
  await db.connect();
  const { rows } = await db.query(`SELECT b.title, b."audioStreamKey" AS k,
      (SELECT max((e->>'endTime')::float) FROM sync_maps sm, jsonb_array_elements(sm.phrases) e WHERE sm."bookId"=b.id) AS map_end
    FROM books b WHERE b."audioStreamKey" IS NOT NULL AND b."audioStreamKey" NOT LIKE 'http%' ORDER BY b.title`);
  await db.end();
  const out = [];
  for (const r of rows) {
    try {
      const head = await s3.send(new HeadObjectCommand({ Bucket: 'audio', Key: r.k }));
      const g = await s3.send(new GetObjectCommand({ Bucket: 'audio', Key: r.k, Range: 'bytes=0-65535' }));
      const chunks = []; for await (const c of g.Body) chunks.push(c);
      const res = parse(Buffer.concat(chunks), head.ContentLength);
      out.push({ title: r.title, mapEndSeconds: r.map_end ? +(+r.map_end).toFixed(1) : null, ...res,
                 suspectConcatenated: res.declaredShareOfObject !== null && res.declaredShareOfObject < 0.95 });
    } catch (e) { out.push({ title: r.title, error: e.name }); }
  }
  console.log(JSON.stringify({ objects: out.length, suspectConcatenated: out.filter((x) => x.suspectConcatenated).length, rows: out }, null, 1));
})().catch((e) => { console.error('failed:', e.message); process.exit(1); });
