-- NEM-027 B.1 — LOCAL DEV ONLY. Export the timing fields of one map (no text) for seek_model.py.
-- usage: PGOPTIONS="-c default_transaction_read_only=on" psql -X -q -v title='Marianela' -f export-local-map-timings.sql > map.json
\pset format unaligned
\pset tuples_only on
SELECT jsonb_agg(jsonb_build_object('i', e->>'index', 't', coalesce(e->>'type', 'text'), 's', e->'startTime', 'e', e->'endTime', 'x', coalesce((e->>'exception')::boolean, false)) ORDER BY ord)
FROM sync_maps s JOIN books b ON b.id = s."bookId", jsonb_array_elements(s.phrases) WITH ORDINALITY AS a(e, ord)
WHERE b.title = :'title';
