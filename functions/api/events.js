function isAuthorized(request, env) {
  if (!env.TIMELINE_PASSWORD) return false;
  return request.headers.get('x-timeline-password') === env.TIMELINE_PASSWORD;
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

function normalizeEvent(row, supportsPlaces = true) {
  let tags = [];
  try { tags = JSON.parse(row.tags || '[]'); } catch (_) {}
  let visitedFields = [];
  try { visitedFields = JSON.parse(row.visited_fields || '[]'); } catch (_) {}
  return {
    id: row.id,
    title: row.title,
    year: row.year ?? null,
    endYear: row.end_year,
    location: row.location,
    entryType: ['building', 'place'].includes(row.entry_type) ? (supportsPlaces ? 'place' : 'building') : (row.entry_type || 'event'),
    birthLocation: row.birth_location || '',
    placeOfRest: row.place_of_rest || '',
    placeId: row.place_id ?? null,
    birthPlaceId: row.birth_place_id ?? null,
    restPlaceId: row.rest_place_id ?? null,
    category: row.category,
    description: row.description,
    tags,
    visitedFields
  };
}

const VISIT_KEYS = {
  person: ['birthLocation', 'placeOfRest', 'birthPlaceId', 'restPlaceId'],
  event: ['location', 'placeId'],
  place: ['location']
};

function validateEvent(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const year = body.year == null || body.year === '' ? null : Number(body.year);
  const endYear = body.endYear == null || body.endYear === '' ? null : Number(body.endYear);
  const requestedType = body.entryType == null || body.entryType === '' ? 'event' : body.entryType;
  const entryType = requestedType === 'building' ? 'place' : requestedType;
  if (!['person', 'event', 'place'].includes(entryType)) return null;
  if (!title || (year === null ? entryType !== 'place' : !Number.isFinite(year))) return null;
  if (endYear !== null && !Number.isFinite(endYear)) return null;
  for (const [field, type] of [['placeId', 'event'], ['birthPlaceId', 'person'], ['restPlaceId', 'person']]) {
    const value = body[field];
    if (value != null && typeof value !== 'string') return null;
    if (value && value.trim() && entryType !== type) return null;
  }
  const visitedFields = Array.isArray(body.visitedFields)
    ? [...new Set(body.visitedFields.filter(key => VISIT_KEYS[entryType].includes(key)))]
    : [];
  return {
    id: typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID(),
    title,
    year,
    endYear: entryType === 'place' ? null : endYear,
    location: entryType !== 'person' && typeof body.location === 'string' ? body.location.trim() : '',
    entryType,
    birthLocation: entryType === 'person' && typeof body.birthLocation === 'string' ? body.birthLocation.trim() : '',
    placeOfRest: entryType === 'person' && typeof body.placeOfRest === 'string' ? body.placeOfRest.trim() : '',
    placeId: typeof body.placeId === 'string' ? body.placeId.trim() || null : null,
    birthPlaceId: typeof body.birthPlaceId === 'string' ? body.birthPlaceId.trim() || null : null,
    restPlaceId: typeof body.restPlaceId === 'string' ? body.restPlaceId.trim() || null : null,
    category: typeof body.category === 'string' && body.category ? body.category : 'History',
    description: typeof body.description === 'string' ? body.description.trim() : '',
    tags: Array.isArray(body.tags) ? body.tags.filter(tag => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean) : [],
    visitedFields
  };
}

function databaseError(error) {
  // D1 may wrap the SQLite error in a cause.
  const message = [error?.message, error?.cause?.message].filter(Boolean).join(' ');
  if (message.includes('Place is referenced by other entries')) {
    return json({ error: 'Place is referenced by other entries and cannot be changed to another type' }, 409);
  }
  const invalidPlace = message.match(/Invalid (placeId|birthPlaceId|restPlaceId): must reference an existing place/);
  if (invalidPlace) return json({ error: invalidPlace[0] }, 400);
  throw error;
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!isAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  const supportsPlaces = request.headers.get('x-timeline-model') === 'places-v1';

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'allow': 'GET, POST, OPTIONS' } });
  }

  if (request.method === 'GET') {
    const result = await env.COMMONPLACE_DB.prepare(
      'SELECT id, title, year, end_year, location, entry_type, birth_location, place_of_rest, place_id, birth_place_id, rest_place_id, category, description, tags, visited_fields FROM events ORDER BY year ASC'
    ).all();
    return json((result.results || []).map(row => normalizeEvent(row, supportsPlaces)));
  }

  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (_) { return json({ error: 'Invalid JSON' }, 400); }
    const event = validateEvent(body);
    if (!event) return json({ error: 'A valid entry type, title, year (required for people and events), and place references for that entry type are required' }, 400);

    try {
      const saved = await env.COMMONPLACE_DB.prepare(`
      INSERT INTO events (id, title, year, end_year, location, entry_type, birth_location, place_of_rest, place_id, birth_place_id, rest_place_id, category, description, tags, visited_fields, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        year = excluded.year,
        end_year = excluded.end_year,
        location = excluded.location,
        entry_type = excluded.entry_type,
        birth_location = excluded.birth_location,
        place_of_rest = excluded.place_of_rest,
        place_id = CASE WHEN excluded.entry_type = 'event' AND ? = 0 THEN events.place_id ELSE excluded.place_id END,
        birth_place_id = CASE WHEN excluded.entry_type = 'person' AND ? = 0 THEN events.birth_place_id ELSE excluded.birth_place_id END,
        rest_place_id = CASE WHEN excluded.entry_type = 'person' AND ? = 0 THEN events.rest_place_id ELSE excluded.rest_place_id END,
        category = excluded.category,
        description = excluded.description,
        tags = excluded.tags,
        visited_fields = CASE WHEN ? = 0 THEN events.visited_fields ELSE excluded.visited_fields END,
        updated_at = CURRENT_TIMESTAMP
      RETURNING id, title, year, end_year, location, entry_type, birth_location, place_of_rest, place_id, birth_place_id, rest_place_id, category, description, tags, visited_fields
    `).bind(event.id, event.title, event.year, event.endYear, event.location, event.entryType, event.birthLocation, event.placeOfRest, event.placeId, event.birthPlaceId, event.restPlaceId, event.category, event.description, JSON.stringify(event.tags), JSON.stringify(event.visitedFields),
      Object.hasOwn(body, 'placeId') ? 1 : 0, Object.hasOwn(body, 'birthPlaceId') ? 1 : 0, Object.hasOwn(body, 'restPlaceId') ? 1 : 0, Object.hasOwn(body, 'visitedFields') ? 1 : 0).first();

      return json(normalizeEvent(saved, supportsPlaces), 200);
    } catch (error) {
      return databaseError(error);
    }
  }

  return json({ error: 'Method not allowed' }, 405);
}
