-- NEM-027 B.1 — synthetic schema subset + fixtures for the G0-1/G0-2/G0-5 SQL (local only).
CREATE TABLE books (id uuid PRIMARY KEY, title varchar NOT NULL, language varchar NOT NULL DEFAULT 'es',
  collection varchar, "isFree" boolean NOT NULL DEFAULT true, "isPublished" boolean NOT NULL DEFAULT true,
  "uploadedById" uuid, "audioFileKey" varchar, "audioStreamKey" varchar, "textFileKey" varchar,
  "createdAt" timestamptz NOT NULL DEFAULT '2026-05-28');
CREATE TABLE sync_maps (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "bookId" uuid NOT NULL REFERENCES books(id),
  phrases jsonb NOT NULL DEFAULT '[]', "syncSource" varchar NOT NULL DEFAULT 'auto', "syncCoverage" double precision);
CREATE TABLE reading_progress (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "userId" uuid NOT NULL, "bookId" uuid NOT NULL, "phraseIndex" int NOT NULL DEFAULT 0);
CREATE TABLE fragments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "userId" uuid NOT NULL, "bookId" uuid NOT NULL, "startPhraseIndex" int, "endPhraseIndex" int, text text NOT NULL DEFAULT 'x');
CREATE TABLE club_discussions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "bookId" uuid NOT NULL, "userId" uuid NOT NULL, "phraseIndex" int NOT NULL, body text NOT NULL DEFAULT 'x');
CREATE TABLE club_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "bookId" uuid NOT NULL, "startPhraseIndex" int NOT NULL, "endPhraseIndex" int NOT NULL);
-- Acts-like: 3 phrase records
INSERT INTO books (id, title, language, collection, "audioStreamKey", "textFileKey") VALUES
 ('40000000-0000-0000-0000-000000000001', 'Acts', 'en', 'KJV', 'books/acts-audio.mp3', 't1'),
 ('40000000-0000-0000-0000-000000000002', 'Génesis', 'es', 'RV', 'books/genesis-audio.mp3', 't2'),
 ('40000000-0000-0000-0000-000000000003', 'Genesis', 'en', 'KJV', 'books/genesis-audio.mp3', 't3'),
 ('40000000-0000-0000-0000-000000000004', 'Null audio, migration failed', 'es', NULL, NULL, 't4'),
 ('40000000-0000-0000-0000-000000000005', 'Null audio, author upload', 'es', NULL, NULL, NULL),
 ('40000000-0000-0000-0000-000000000006', 'Unpublished null', 'es', NULL, NULL, 't6'),
 ('40000000-0000-0000-0000-000000000007', 'Http key', 'en', NULL, 'https://example.invalid/x.mp3', 't7');
UPDATE books SET "uploadedById" = '50000000-0000-0000-0000-000000000001' WHERE id = '40000000-0000-0000-0000-000000000005';
UPDATE books SET "isPublished" = false WHERE id = '40000000-0000-0000-0000-000000000006';
UPDATE books SET "audioFileKey" = 'zips/x.zip' WHERE id = '40000000-0000-0000-0000-000000000004';
INSERT INTO sync_maps ("bookId", phrases, "syncSource", "syncCoverage") VALUES
 ('40000000-0000-0000-0000-000000000001', '[{"index":0,"type":"heading","startTime":0,"endTime":0},{"index":1,"startTime":10.5,"endTime":20},{"index":2,"startTime":20,"endTime":751.64}]', 'whisper', 1.0),
 ('40000000-0000-0000-0000-000000000002', '[{"index":0,"startTime":0,"endTime":13498.5}]', 'whisper', 0.95),
 ('40000000-0000-0000-0000-000000000003', '[{"index":0,"startTime":0,"endTime":1e400},{"index":1,"startTime":1,"endTime":14481.6}]', 'whisper', 0.93),
 ('40000000-0000-0000-0000-000000000004', '[{"index":0},{"index":1}]', 'auto', NULL);
INSERT INTO reading_progress ("userId", "bookId", "phraseIndex") VALUES
 (gen_random_uuid(), '40000000-0000-0000-0000-000000000001', 1),
 (gen_random_uuid(), '40000000-0000-0000-0000-000000000001', 120),
 (gen_random_uuid(), '40000000-0000-0000-0000-000000000003', 0);
INSERT INTO fragments ("userId", "bookId", "startPhraseIndex", "endPhraseIndex") VALUES
 (gen_random_uuid(), '40000000-0000-0000-0000-000000000001', 0, 1),
 (gen_random_uuid(), '40000000-0000-0000-0000-000000000001', 30, 34),
 (gen_random_uuid(), '40000000-0000-0000-0000-000000000001', NULL, NULL);
INSERT INTO club_discussions ("bookId", "userId", "phraseIndex") VALUES
 ('40000000-0000-0000-0000-000000000001', gen_random_uuid(), 77),
 ('40000000-0000-0000-0000-000000000001', gen_random_uuid(), 2);
INSERT INTO club_sessions ("bookId", "startPhraseIndex", "endPhraseIndex") VALUES
 ('40000000-0000-0000-0000-000000000001', 0, 3),
 ('40000000-0000-0000-0000-000000000001', 10, 20);
