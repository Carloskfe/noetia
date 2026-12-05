-- F11: a second map for the same book. Under the production schema this must be
-- rejected by uq_sync_maps_book; in the non-production VARIANT (constraint dropped)
-- it is accepted so per-map grouping can be verified.
INSERT INTO sync_maps (id, "bookId", "syncSource", "syncCoverage", phrases) VALUES
('10000000-0000-0000-0000-000000000112','00000000-0000-0000-0000-000000000011','whisper',1.0,
 '[{"index":0,"startTime":0,"endTime":1},{"index":1,"startTime":0.5,"endTime":2}]');
