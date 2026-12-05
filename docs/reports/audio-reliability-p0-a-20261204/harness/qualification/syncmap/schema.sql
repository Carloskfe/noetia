-- NEM-027 A.1 qualification only — minimal mirror of the production columns the
-- diagnostic reads (books.id/title; sync_maps per migrations 005, 033, 056).
-- Loaded ONLY into a disposable, network-isolated postgres:16-alpine container.
CREATE TABLE books (id uuid PRIMARY KEY, title varchar NOT NULL);
CREATE TABLE sync_maps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "bookId" uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  phrases jsonb NOT NULL DEFAULT '[]',
  "syncSource" varchar NOT NULL DEFAULT 'auto',
  "syncCoverage" float,
  CONSTRAINT uq_sync_maps_book UNIQUE ("bookId")
);
