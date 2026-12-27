-- Adds the beta_visit and beta_active kinds so beta pings are counted apart from live ones.
-- SQLite cannot change a CHECK constraint in place, so both tables are rebuilt. Every existing
-- row is copied as it is (live visit/active counts, current-day dedupe hashes), and the count
-- trigger is recreated with the same body. The trigger is dropped while the copies run, so
-- copying dedupe rows does not count them twice.

DROP TRIGGER IF EXISTS telemetry_dedupe_counts_after_insert;

CREATE TABLE telemetry_daily_counts_next (
  kind TEXT NOT NULL CHECK (kind IN ('visit', 'active', 'beta_visit', 'beta_active')),
  day TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (kind, day)
);

INSERT INTO telemetry_daily_counts_next (kind, day, count)
SELECT kind, day, count FROM telemetry_daily_counts;

DROP TABLE telemetry_daily_counts;

ALTER TABLE telemetry_daily_counts_next RENAME TO telemetry_daily_counts;

CREATE TABLE telemetry_dedupe_next (
  kind TEXT NOT NULL CHECK (kind IN ('visit', 'active', 'beta_visit', 'beta_active')),
  day TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (kind, day, hash)
);

INSERT INTO telemetry_dedupe_next (kind, day, hash)
SELECT kind, day, hash FROM telemetry_dedupe;

DROP TABLE telemetry_dedupe;

ALTER TABLE telemetry_dedupe_next RENAME TO telemetry_dedupe;

CREATE INDEX telemetry_dedupe_day_idx ON telemetry_dedupe(day);

CREATE TRIGGER telemetry_dedupe_counts_after_insert
AFTER INSERT ON telemetry_dedupe
BEGIN
  INSERT INTO telemetry_daily_counts (kind, day, count)
  VALUES (NEW.kind, NEW.day, 1)
  ON CONFLICT(kind, day) DO UPDATE SET count = count + 1;
END;
