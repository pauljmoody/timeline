ALTER TABLE events ADD COLUMN place_id TEXT;
ALTER TABLE events ADD COLUMN birth_place_id TEXT;
ALTER TABLE events ADD COLUMN rest_place_id TEXT;

CREATE INDEX IF NOT EXISTS idx_events_place_id ON events(place_id);
CREATE INDEX IF NOT EXISTS idx_events_birth_place_id ON events(birth_place_id);
CREATE INDEX IF NOT EXISTS idx_events_rest_place_id ON events(rest_place_id);

-- Triggers protect references even when an older API is still writing to D1.
-- Buildings written by an older deployment remain valid reference targets.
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

-- Older clients do not know to clear links when changing an entry's type.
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