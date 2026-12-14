ALTER TABLE events ADD COLUMN entry_type TEXT NOT NULL DEFAULT 'event';
ALTER TABLE events ADD COLUMN birth_location TEXT;
ALTER TABLE events ADD COLUMN place_of_rest TEXT;

CREATE INDEX IF NOT EXISTS idx_events_entry_type ON events(entry_type);