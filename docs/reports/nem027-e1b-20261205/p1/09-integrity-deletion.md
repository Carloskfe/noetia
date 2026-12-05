# E-1B-P1 · 9. Referential integrity and deletion dependency graph (PA-E1B-05, PA-E1B-06)

**Executable coherence:** `harness/schema_model.py`, vectors X-0…X-19 and D-1…D-12. **Real PostgreSQL 16 behaviour is not yet qualified:** see PG-10…PG-16 and `14-future-mission-i1.md`.

## 9.1 Dependency graph

Legend:
- **[E]** existing on `main` `8f2f294` (unchanged);
- **[P]** proposed here.

```
users ─CASCADE[E]─▶ reading_progress ◀─CASCADE[E]─ books
users ─CASCADE[E]─▶ fragments ◀─CASCADE[E]─ books
                    club_discussions, club_sessions ◀─CASCADE[E]─ books   (+ club/user FKs [E])
                    shares (bookId, fragmentId: NO FK [E] – rows survive book/fragment deletion)
                    sync_maps ◀─CASCADE[E]─ books                        (legacy map, one per book)

books ◀─RESTRICT[P]─ book_phrase_sets ◀─RESTRICT[P]─ sync_map_versions (bookId, phraseSetId)
books ◀─RESTRICT[P]─ sync_map_versions ◀─RESTRICT[P]─ playback_bundles (bookId, mapVersionId, phraseSetId)
books ◀─RESTRICT[P]─ playback_bundles ◀─RESTRICT[P]─ bundle_relations (bookId, from|to)
books.currentBundleId / legacyBundleId ─(id, x)─RESTRICT[P]▶ playback_bundles(bookId, id)
books.currentMapVersionId ─(id, x)─RESTRICT[P]▶ sync_map_versions(bookId, id)
reading_progress.audio* ─(bookId, bundle[, phraseSet])─RESTRICT[P]▶ playback_bundles
reading_progress.readingPhraseSetId ─(bookId, ps)─RESTRICT[P]▶ book_phrase_sets
position_candidates ─(userId, bookId)─CASCADE[P]▶ reading_progress ; ─(bookId, bundle[, ps])─RESTRICT[P]▶ bundles ; ─(bookId, ps)─▶ book_phrase_sets
position_reconciliations ─(userId, bookId)─CASCADE[P]▶ reading_progress
```

There is a cycle, `books` ↔ `playback_bundles` (pointer and owner). It is broken by NULLing the pointers first. **There is no reliance on how PostgreSQL orders cascaded RI triggers inside one statement:** the deletion is explicit (§9.3).

## 9.2 Cross-book integrity (PA-E1B-06)

| Reference | DB enforcement | Negative vector (valid id, wrong book) |
|---|---|---|
| book's current bundle | FK (`books.id`, `currentBundleId`) → bundles(`bookId`, `id`); pointer trigger: active and matches the current map | X-1, X-19 |
| book's current map version | FK (`id`, `currentMapVersionId`) → map versions(`bookId`, `id`) | X-2 |
| legacy-serving reference | FK (`id`, `legacyBundleId`) → bundles(`bookId`, `id`) | X-3 |
| bundle → map version **and** phrase set | FK (`bookId`, `mapVersionId`, `phraseSetId`) → map versions(`bookId`, `id`, `phraseSetId`) | X-4, X-5, X-6 |
| map version ↔ phrase set | FK (`bookId`, `phraseSetId`) → `book_phrase_sets` | X-7 |
| progress audio bundle | FK (`bookId`, `audioBundleId`) | X-8 |
| progress audio phrase set = bundle's | FK (`bookId`, `audioBundleId`, `audioPhraseSetId`) | X-9 |
| progress reading phrase set | FK (`bookId`, `readingPhraseSetId`) → `book_phrase_sets` | X-10 |
| audio candidate bundle / its phrase set | FK (`bookId`, `bundleId`); (`bookId`, `bundleId`, `phraseSetId`) | X-11, X-16 |
| reading candidate phrase set | FK (`bookId`, `phraseSetId`) | X-12 |
| candidate / reconciliation record | FK (`userId`, `bookId`) → `reading_progress` | X-15 |
| bundle relations | FK (`bookId`, `from`), (`bookId`, `to`); timeline and phrase-set trigger for same_timeline | X-13, X-14, X-17 (X-18 positive) |

**Layers:**

| Layer | Responsibility |
|---|---|
| **DB** | the composite keys above (MATCH SIMPLE: NULL means unset) plus triggers |
| **Service** | derives `bookId` from the URL path and `userId` from the JWT, never from the body. It looks up bundles by (`bookId`, `bundleId`) under locks (§10). It recomputes `relationSha256` and descriptor digests. |
| **Client** | sends bundle ids it received for that book only. It never constructs cross-book ids (they are not trusted anyway). |
| **Operational** | publication tooling takes (book, map, asset) together. A release check query finds zero rows violating the pointer trigger after each publication. |

## 9.3 Book deletion

**Existing product behaviour [E]** (admin `DELETE /books/:id` → `repo.remove(book)`):
- one statement; CASCADE removes `sync_maps`, every user's `reading_progress`, `fragments` (highlights and notes), `club_discussions` and `club_sessions`;
- `shares` rows remain;
- storage objects remain;
- migration `1714000000030` used the same cascade to remove a book.

**This mission does not change** which user data a book deletion removes, and it authorizes **no deletion of stored audio objects or additional user data**.

**Proposed [P].** With new book-scoped tables on RESTRICT, the existing single statement **fails atomically** for any book that has protocol-2 objects (D-1, PG-15). That is fail-safe: nothing is deleted. The admin endpoint must call the procedure below; that is an implementation item for E-1B-I1 and needs no product decision.

**`delete_book(bookId)`** is one transaction (READ COMMITTED):

| Step | Statement |
|---|---|
| 0 | `SELECT … FROM books WHERE id = $1 FOR UPDATE` (blocks new progress writes, publication and retirement on this book; §10) |
| 1 | `UPDATE books SET currentBundleId = NULL, currentMapVersionId = NULL, legacyBundleId = NULL` |
| 2 | `DELETE position_candidates WHERE bookId` |
| 3 | `DELETE position_reconciliations WHERE bookId` |
| 4 | `DELETE reading_progress WHERE bookId` (the same rows the existing CASCADE removes) |
| 5 | `DELETE bundle_relations WHERE bookId` |
| 6 | `DELETE playback_bundles WHERE bookId` (active and historical) |
| 7 | `DELETE sync_map_versions WHERE bookId` |
| 8 | `DELETE book_phrase_sets WHERE bookId` |
| 9 | `DELETE books WHERE id` (existing CASCADE: `sync_maps`, `fragments`, clubs) |

Then commit. Storage objects are **not** touched.

| Case | Handling |
|---|---|
| book with an active bundle | step 1 releases the pointer, then steps 6–7 (D-2) |
| multiple historical bundles | all deleted in step 6, after relations (step 5) |
| cross-bundle relations | step 5; cross-book relations cannot exist (§9.2) |
| referenced map versions | step 7 only after bundles; RESTRICT otherwise (D-8) |
| unresolved candidates | deleted with the book's progress (as the existing CASCADE does for progress). **Flag for PO:** deleting a book discards users' unresolved progress, exactly as it discards their progress and highlights today. Unchanged policy, stated explicitly. |
| concurrent progress writes | serialized by the books row lock (PG-10, PG-11) |
| concurrent publication or retirement | same lock; publication after deletion finds no book |
| failed or interrupted deletion | full rollback (D-3, PG-16); retry is idempotent (the book is gone, or the whole state is intact) |
| account deletion | §9.4 |

## 9.4 Account deletion

**Existing [E]** (`users.service.ts`):
- six separate DELETEs, then `DELETE users` (CASCADE: `reading_progress`, `fragments`, club rows);
- **not one transaction** (E1B-F3, carried over).

**Proposed [P]:**
- one transaction;
- the same statements;
- candidates and reconciliations go by CASCADE from `reading_progress` (or explicitly first, as in the model);
- **no bundle, map, or other user's row is touched** (D-4).

A concurrent book deletion may deadlock on `reading_progress` rows: PG-12 retries.
