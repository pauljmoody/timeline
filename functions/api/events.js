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

function normalizeEvent(row) {
  let tags = [];
  try { tags = JSON.parse(row.tags || '[]'); } catch (_) {}
  return {
    id: row.id,
    title: row.title,
    year: row.year,
    endYear: row.end_year,
    location: row.location,
    entryType: row.entry_type || 'event',
    birthLocation: row.birth_location || '',
    placeOfRest: row.place_of_rest || '',
    category: row.category,
    description: row.description,
    tags
  };
}

function validateEvent(body) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const year = Number(body.year);
  const endYear = body.endYear == null || body.endYear === '' ? null : Number(body.endYear);
  const entryType = body.entryType == null || body.entryType === '' ? 'event' : body.entryType;
  if (!['person', 'event', 'building'].includes(entryType)) return null;
  if (!title || !Number.isFinite(year)) return null;
  if (endYear !== null && !Number.isFinite(endYear)) return null;
  if (entryType === 'building' && !(typeof body.location === 'string' && body.location.trim())) return null;
  return {
    id: typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID(),
    title,
    year,
    endYear: entryType === 'building' ? null : endYear,
    location: entryType !== 'person' && typeof body.location === 'string' ? body.location.trim() : '',
    entryType,
    birthLocation: entryType === 'person' && typeof body.birthLocation === 'string' ? body.birthLocation.trim() : '',
    placeOfRest: entryType === 'person' && typeof body.placeOfRest === 'string' ? body.placeOfRest.trim() : '',
    category: typeof body.category === 'string' && body.category ? body.category : 'History',
    description: typeof body.description === 'string' ? body.description.trim() : '',
    tags: Array.isArray(body.tags) ? body.tags.filter(tag => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean) : []
  };
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!isAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'allow': 'GET, POST, OPTIONS' } });
  }

  if (request.method === 'GET') {
    const result = await env.COMMONPLACE_DB.prepare(
      'SELECT id, title, year, end_year, location, entry_type, birth_location, place_of_rest, category, description, tags FROM events ORDER BY year ASC'
    ).all();
    return json((result.results || []).map(normalizeEvent));
  }

  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch (_) { return json({ error: 'Invalid JSON' }, 400); }
    const event = validateEvent(body);
    if (!event) return json({ error: 'A valid entry type, title, and year are required; buildings also need a location' }, 400);

    await env.COMMONPLACE_DB.prepare(`
      INSERT INTO events (id, title, year, end_year, location, entry_type, birth_location, place_of_rest, category, description, tags, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        year = excluded.year,
        end_year = excluded.end_year,
        location = excluded.location,
        entry_type = excluded.entry_type,
        birth_location = excluded.birth_location,
        place_of_rest = excluded.place_of_rest,
        category = excluded.category,
        description = excluded.description,
        tags = excluded.tags,
        updated_at = CURRENT_TIMESTAMP
    `).bind(event.id, event.title, event.year, event.endYear, event.location, event.entryType, event.birthLocation, event.placeOfRest, event.category, event.description, JSON.stringify(event.tags)).run();

    return json(event, 200);
  }

  return json({ error: 'Method not allowed' }, 405);
}
