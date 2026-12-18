CREATE TABLE IF NOT EXISTS nyvara_monthly_reports (
  month_start date PRIMARY KEY CHECK (extract(day FROM month_start) = 1),
  inputs jsonb NOT NULL CHECK (jsonb_typeof(inputs) = 'object'),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
