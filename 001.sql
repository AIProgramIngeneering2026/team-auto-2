CREATE TABLE jobs (
  id uuid PRIMARY KEY,
  status text NOT NULL CHECK(status IN ('running','done','failed')),
  result jsonb, error text, creation_id uuid NOT NULL
);
INSERT INTO jobs(id,status,result,creation_id)
VALUES ('00000000-0000-4000-8000-000000000001','done','{"available":true}',
        '00000000-0000-4000-8000-000000000002');
