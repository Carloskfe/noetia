-- NEM-027 C/D-2 — LOCAL DEV ONLY, read-only session. Frozen phrase list (identity fields + times) for one map.
-- usage: PGOPTIONS="-c default_transaction_read_only=on" psql -X -q -v title='Marianela' -f export-local-phrases.sql > Marianela.json
\pset format unaligned
\pset tuples_only on
SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('index', (e->>'index')::int, 'type', e->>'type', 'text', e->>'text',
       'startTime', e->'startTime', 'endTime', e->'endTime', 'exception', e->'exception')) ORDER BY ord)
FROM sync_maps s JOIN books b ON b.id = s."bookId", jsonb_array_elements(s.phrases) WITH ORDINALITY AS a(e, ord)
WHERE b.title = :'title';
