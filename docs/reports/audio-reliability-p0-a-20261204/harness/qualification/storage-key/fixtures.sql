-- NEM-027 A.1 synthetic rows for prod-readonly-storage-key-shape.sql (disposable DB only).
CREATE TABLE books (id uuid PRIMARY KEY, title varchar NOT NULL, "audioStreamKey" varchar, "audioFileKey" varchar, "isPublished" boolean NOT NULL DEFAULT false);
CREATE TABLE sync_maps (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "bookId" uuid NOT NULL UNIQUE REFERENCES books(id), phrases jsonb NOT NULL DEFAULT '[]');
INSERT INTO books VALUES
 ('30000000-0000-0000-0000-000000000001','k1','books/a-audio.mp3','books/a.zip',true),
 ('30000000-0000-0000-0000-000000000002','k2','books/b-audio.mp3',NULL,true),
 ('30000000-0000-0000-0000-000000000003','u1','https://archive.org/download/x/y.m4b','https://archive.org/download/x/y.zip',true),
 ('30000000-0000-0000-0000-000000000004','u2','https://ia800.us.archive.org/1/items/x/y.mp3',NULL,false),
 ('30000000-0000-0000-0000-000000000005','u3','http://storage.noetia.app/audio/c.mp3',NULL,true),
 ('30000000-0000-0000-0000-000000000006','u4','https://cdn.example.invalid/d',NULL,true),
 ('30000000-0000-0000-0000-000000000007','n1',NULL,NULL,true),
 ('30000000-0000-0000-0000-000000000008','e1','  ',NULL,true),
 ('30000000-0000-0000-0000-000000000009','s1','s3://bucket/e.mp3',NULL,true),
 ('30000000-0000-0000-0000-000000000010','p1','/data/f.ogg',NULL,true);
INSERT INTO sync_maps ("bookId") VALUES ('30000000-0000-0000-0000-000000000001'),('30000000-0000-0000-0000-000000000003');
