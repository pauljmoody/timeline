-- D1 applies each migration as a transaction; do not use BEGIN or COMMIT here.
-- Drop these first: dropping events can otherwise invoke the delete protection.
DROP TRIGGER events_validate_places_insert;
DROP TRIGGER events_validate_places_update;
DROP TRIGGER events_prevent_referenced_place_update;
DROP TRIGGER events_prevent_referenced_place_delete;
DROP TRIGGER events_clear_incompatible_places;

CREATE TABLE events_new (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  year INTEGER,
  end_year INTEGER,
  location TEXT,
  category TEXT NOT NULL,
  description TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  entry_type TEXT NOT NULL DEFAULT 'event',
  birth_location TEXT,
  place_of_rest TEXT,
  place_id TEXT,
  birth_place_id TEXT,
  rest_place_id TEXT,
  CHECK (year IS NOT NULL OR entry_type IN ('place', 'building'))
);

INSERT INTO events_new (id, title, year, end_year, location, category, description, tags,
  created_at, updated_at, entry_type, birth_location, place_of_rest, place_id, birth_place_id, rest_place_id)
SELECT id, title, year, end_year, location, category, description, tags,
  created_at, updated_at, entry_type, birth_location, place_of_rest, place_id, birth_place_id, rest_place_id
FROM events;

DROP TABLE events;
ALTER TABLE events_new RENAME TO events;

CREATE INDEX idx_events_year ON events(year);
CREATE INDEX idx_events_category ON events(category);
CREATE INDEX idx_events_entry_type ON events(entry_type);
CREATE INDEX idx_events_place_id ON events(place_id);
CREATE INDEX idx_events_birth_place_id ON events(birth_place_id);
CREATE INDEX idx_events_rest_place_id ON events(rest_place_id);

-- Restore all reference protections only after every row has been copied.
CREATE TRIGGER events_validate_places_insert BEFORE INSERT ON events
BEGIN
  SELECT RAISE(ABORT, 'Invalid placeId: must reference an existing place')
    WHERE NEW.place_id IS NOT NULL AND (NEW.place_id = NEW.id OR NOT EXISTS
      (SELECT 1 FROM events WHERE id = NEW.place_id AND entry_type IN ('place', 'building')));
  SELECT RAISE(ABORT, 'Invalid birthPlaceId: must reference an existing place')
    WHERE NEW.birth_place_id IS NOT NULL AND (NEW.birth_place_id = NEW.id OR NOT EXISTS
      (SELECT 1 FROM events WHERE id = NEW.birth_place_id AND entry_type IN ('place', 'building')));
  SELECT RAISE(ABORT, 'Invalid restPlaceId: must reference an existing place')
    WHERE NEW.rest_place_id IS NOT NULL AND (NEW.rest_place_id = NEW.id OR NOT EXISTS
      (SELECT 1 FROM events WHERE id = NEW.rest_place_id AND entry_type IN ('place', 'building')));
END;

CREATE TRIGGER events_validate_places_update BEFORE UPDATE ON events
BEGIN
  SELECT RAISE(ABORT, 'Invalid placeId: must reference an existing place')
    WHERE NEW.place_id IS NOT NULL AND (NEW.place_id = NEW.id OR NOT EXISTS
      (SELECT 1 FROM events WHERE id = NEW.place_id AND entry_type IN ('place', 'building')));
  SELECT RAISE(ABORT, 'Invalid birthPlaceId: must reference an existing place')
    WHERE NEW.birth_place_id IS NOT NULL AND (NEW.birth_place_id = NEW.id OR NOT EXISTS
      (SELECT 1 FROM events WHERE id = NEW.birth_place_id AND entry_type IN ('place', 'building')));
  SELECT RAISE(ABORT, 'Invalid restPlaceId: must reference an existing place')
    WHERE NEW.rest_place_id IS NOT NULL AND (NEW.rest_place_id = NEW.id OR NOT EXISTS
      (SELECT 1 FROM events WHERE id = NEW.rest_place_id AND entry_type IN ('place', 'building')));
END;

CREATE TRIGGER events_prevent_referenced_place_update BEFORE UPDATE OF id, entry_type ON events
WHEN (NEW.id != OLD.id OR NEW.entry_type NOT IN ('place', 'building'))
  AND EXISTS (SELECT 1 FROM events WHERE place_id = OLD.id OR birth_place_id = OLD.id OR rest_place_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'Place is referenced by other entries');
END;

CREATE TRIGGER events_prevent_referenced_place_delete BEFORE DELETE ON events
WHEN EXISTS (SELECT 1 FROM events WHERE place_id = OLD.id OR birth_place_id = OLD.id OR rest_place_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'Place is referenced by other entries');
END;

CREATE TRIGGER events_clear_incompatible_places AFTER UPDATE OF entry_type ON events
WHEN (NEW.entry_type != 'event' AND NEW.place_id IS NOT NULL)
  OR (NEW.entry_type != 'person' AND (NEW.birth_place_id IS NOT NULL OR NEW.rest_place_id IS NOT NULL))
BEGIN
  UPDATE events SET
    place_id = CASE WHEN NEW.entry_type = 'event' THEN NEW.place_id ELSE NULL END,
    birth_place_id = CASE WHEN NEW.entry_type = 'person' THEN NEW.birth_place_id ELSE NULL END,
    rest_place_id = CASE WHEN NEW.entry_type = 'person' THEN NEW.rest_place_id ELSE NULL END
  WHERE id = NEW.id;
END;