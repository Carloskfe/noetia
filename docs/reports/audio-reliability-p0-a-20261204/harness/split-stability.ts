// ARP0-A scratch: does main's PhraseSplitterService reproduce the stored map's phrase identity?
// Read-only: splits stored text in memory, compares (index, type, text) to the stored map. Writes nothing.
import { readFileSync } from 'fs';
import { PhraseSplitterService } from '../../../../services/api/src/ingestion/phrase-splitter.service';
const [mapsPath, textsDir, ...titles] = process.argv.slice(2);
const maps: any[] = JSON.parse(readFileSync(mapsPath, 'utf-8'));
const splitter = new PhraseSplitterService();
for (const title of titles) {
  const m = maps.find((x) => x.title === title);
  const text = readFileSync(`${textsDir}/${title.replace(/ /g, '_')}.txt`, 'utf-8');
  const fresh = splitter.split(text);
  const stored = m.phrases;
  let firstDiff = -1; let diffs = 0;
  const n = Math.max(fresh.length, stored.length);
  for (let i = 0; i < n; i++) {
    const a = fresh[i]; const b = stored[i];
    const same = a && b && a.index === b.index && (a.type ?? 'text') === (b.type ?? 'text') && a.text === b.text;
    if (!same) { diffs++; if (firstDiff < 0) firstDiff = i; }
  }
  console.log(JSON.stringify({ title, source: m.source, storedUpdated: m.updated, stored: stored.length, freshSplit: fresh.length, mismatchedPositions: diffs, firstMismatchAt: firstDiff }));
}
