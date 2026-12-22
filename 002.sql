CREATE TABLE proposals (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL UNIQUE REFERENCES jobs(id),
  advice jsonb NOT NULL
);
CREATE TABLE decisions (
  proposal_id uuid PRIMARY KEY REFERENCES proposals(id),
  choice text NOT NULL CHECK(choice IN ('accept','reject')),
  comment text NOT NULL CHECK(length(btrim(comment)) BETWEEN 1 AND 500),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
