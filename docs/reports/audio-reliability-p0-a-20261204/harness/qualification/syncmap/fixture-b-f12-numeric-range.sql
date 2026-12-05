-- NEM-027 Checkpoint B — PA-A1-01 fixture: JSON numbers that are valid jsonb but cannot be
-- converted to float8 (overflow 1e400, underflow 1e-400) plus an absurd magnitude (-1e12).
-- The original A.1 SQL aborts on this map; the corrected SQL must classify, not abort.
INSERT INTO books (id, title) VALUES ('00000000-0000-0000-0000-000000000012','F12 out-of-range numbers');
INSERT INTO sync_maps (id, "bookId", "syncSource", "syncCoverage", phrases) VALUES
('10000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000012','whisper',1.0,
 '[{"index":0,"startTime":1e400,"endTime":1},
   {"index":1,"startTime":1,"endTime":1e-400},
   {"index":2,"startTime":-1e12,"endTime":5},
   {"index":3,"startTime":2,"endTime":3}]');
