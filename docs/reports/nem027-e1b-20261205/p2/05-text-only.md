# E-1B-P2 · 5. Text-only reading (E1B-D-5)

## 5.1 What the code does today (`8f2f294`)

| Book | Where phrases come from | Reader | Progress index means |
|---|---|---|---|
| Ingested (free library) | `PhraseSplitter.split(text)`, stored in `sync_maps.phrases` **with zero times, before any audio is aligned** | phrases | position in that list |
| Uploaded, with SRT/VTT or an admin map | cues or submitted phrases, in `sync_maps` | phrases | position in that list |
| Uploaded, text only | none | web: the raw file as one block; mobile: paragraphs split on blank lines | online: nothing is saved |
| The same, **downloaded on mobile** | paragraphs, numbered on the device (`book-download.ts`) | paragraphs | **paragraph number**, sent to the same endpoint |

**Three consequences**
1. The phrase list already exists without audio. Despite its name, `sync_maps` is the canonical phrase storage; only the
   timings need audio. The aligner keeps `index` and `text`.
2. `phrase-set-identity/1` hashes index, type and text only. A text-only ingested book therefore **has** a canonical
   identity today, and the same one after audio is aligned.
3. For an upload without phrases, a saved index may be a paragraph number. If a map is published later, the same number is
   read as a phrase number. This hazard exists today.

## 5.2 Contract

| | Book **with** canonical phrases | Book **without** |
|---|---|---|
| Identity | `phrase-set-identity/1` of `sync_maps.phrases` | none, and none is invented |
| Reading authority | `books.currentPhraseSetId`; audio not involved | — |
| Progress | protocol 2, protected | legacy, exactly as today. A claim answers `NO_PHRASE_SET` |
| Navigation | by phrase. Phrase stepping needs narrated phrases (P-D), reading does not | as today |
| Highlights, clubs | unchanged: unbound indices and stored text; not reinterpreted | unchanged |

- **No new table and no second copy of any text.** `book_phrase_sets` (from P1) gains `phraseCount`, moved from
  `sync_map_versions`, because the count belongs to the phrase set.
- **Publishing audio later** is safe only if the map has the **same** identity. Then positions stay valid without
  conversion. A different identity is K3 and stays blocked. The SRT upload replaces the phrases with cues, so it normally
  changes the identity.
- **If the unversioned phrases are replaced or deleted,** `tg_sm_phrases` clears `currentPhraseSetId`. Reading continues;
  protected records are **not** demoted; their writes are kept as candidates until the identity is established again. Books
  with an immutable map version are not affected.

## 5.3 Deferred

Uploads without phrases need a product change first: the server would have to split the text and the readers would have to
show those phrases. Uploads may also be EPUB or PDF, which the current splitter cannot read. Until then they keep legacy
progress. Their stored indices must **never** be bound to a later phrase set (P0-opt).
