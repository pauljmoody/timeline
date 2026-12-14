import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../functions/api/events.js';
import { onRequestDelete } from '../functions/api/events/[id].js';

const migration = name => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8');

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(migration('0001_create_events.sql'));
  db.exec(migration('0002_add_entry_types.sql'));
  db.exec("INSERT INTO events (id, title, year, entry_type, location, category) VALUES ('old-building', 'Old building', 1900, 'building', 'Somewhere', 'History')");
  db.exec(migration('0003_place_references.sql'));
  const binding = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async run() { return db.prepare(sql).run(...args); }
      };
    }
  };
  return { db, env: { COMMONPLACE_DB: binding, TIMELINE_PASSWORD: 'secret' } };
}

async function request(env, method, body, password = 'secret') {
  const response = await onRequest({
    env,
    request: new Request('https://example.test/api/events', {
      method,
      headers: { 'x-timeline-password': password, 'x-timeline-model': 'places-v1', 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
  });
  return { status: response.status, body: await response.json() };
}

async function remove(env, id, password = 'secret') {
  const response = await onRequestDelete({
    env, params: { id },
    request: new Request(`https://example.test/api/events/${id}`, {
      method: 'DELETE', headers: { 'x-timeline-password': password }
    })
  });
  return { status: response.status, body: await response.json() };
}

const entry = (id, entryType, fields = {}) => ({ id, entryType, title: id, year: 2000, ...fields });

test('migration and legacy buildings remain compatible with reference targets', async () => {
  const { db, env } = setup();
  assert.equal(db.prepare("SELECT entry_type FROM events WHERE id = 'old-building'").get().entry_type, 'building');
  // An old deployment can still insert a building after migration.
  db.exec("INSERT INTO events (id, title, year, entry_type, location, category) VALUES ('late-building', 'Late building', 1901, 'building', 'Here', 'History')");
  const result = await request(env, 'POST', entry('e', 'event', { location: 'Text location', placeId: 'late-building' }));
  assert.equal(result.status, 200);
  assert.equal(result.body.location, 'Text location');
  assert.equal(result.body.placeId, 'late-building');
  const rows = (await request(env, 'GET')).body;
  assert.equal(rows.find(row => row.id === 'late-building').entryType, 'place');
  assert.equal((await request(env, 'POST', entry('alias', 'building'))).body.entryType, 'place');
  assert.equal((await request(env, 'POST', entry('empty-place', 'place'))).status, 200);
  const legacyResponse = await onRequest({ env, request: new Request('https://example.test/api/events', { headers: { 'x-timeline-password': 'secret' } }) });
  const legacyRows = await legacyResponse.json();
  assert.equal(legacyRows.find(row => row.id === 'alias').entryType, 'building');
  db.close();
});

test('references round-trip, survive legacy upserts, and can be cleared or changed', async () => {
  const { db, env } = setup();
  await request(env, 'POST', entry('other', 'place'));
  const person = entry('person', 'person', {
    birthLocation: 'Birth text', placeOfRest: 'Rest text', birthPlaceId: 'old-building', restPlaceId: 'other'
  });
  let result = await request(env, 'POST', person);
  assert.equal(result.body.birthLocation, 'Birth text');
  assert.equal(result.body.placeOfRest, 'Rest text');
  assert.equal(result.body.birthPlaceId, 'old-building');
  assert.equal(result.body.restPlaceId, 'other');
  result = await request(env, 'POST', entry('person', 'person', { birthLocation: 'Updated', placeOfRest: 'Rest text' }));
  assert.equal(result.body.birthPlaceId, 'old-building');
  assert.equal(result.body.restPlaceId, 'other');
  // The old API's upsert updates only legacy columns, leaving new columns intact.
  db.exec(`INSERT INTO events (id, title, year, entry_type, category)
    VALUES ('person', 'Legacy edit', 2000, 'person', 'History')
    ON CONFLICT(id) DO UPDATE SET title = excluded.title, entry_type = excluded.entry_type`);
  assert.equal(db.prepare("SELECT birth_place_id FROM events WHERE id = 'person'").get().birth_place_id, 'old-building');
  result = await request(env, 'POST', { ...person, birthPlaceId: null, restPlaceId: 'old-building' });
  assert.equal(result.body.birthPlaceId, null);
  assert.equal(result.body.restPlaceId, 'old-building');
  await request(env, 'POST', entry('event', 'event', { placeId: 'other' }));
  result = await request(env, 'POST', entry('event', 'event'));
  assert.equal(result.body.placeId, 'other');
  result = await request(env, 'POST', entry('event', 'person'));
  assert.equal(result.body.placeId, null);
  await request(env, 'POST', entry('legacy-change', 'event', { placeId: 'other' }));
  db.exec("UPDATE events SET entry_type = 'person' WHERE id = 'legacy-change'");
  assert.equal(db.prepare("SELECT place_id FROM events WHERE id = 'legacy-change'").get().place_id, null);
  const listed = (await request(env, 'GET')).body.find(row => row.id === 'person');
  assert.equal(listed.birthPlaceId, null);
  assert.equal(listed.restPlaceId, 'old-building');
  db.close();
});

test('invalid, self, wrong-type, and non-place references are rejected atomically', async () => {
  const { db, env } = setup();
  await request(env, 'POST', entry('event', 'event'));
  for (const [field, type] of [['placeId', 'event'], ['birthPlaceId', 'person'], ['restPlaceId', 'person']]) {
    for (const value of ['missing', 'event']) {
      const result = await request(env, 'POST', entry(`bad-${field}`, type, { [field]: value }));
      assert.equal(result.status, 400);
      assert.match(result.body.error, new RegExp(field));
    }
    assert.equal((await request(env, 'POST', entry(`self-${field}`, type, { [field]: `self-${field}` }))).status, 400);
    assert.equal((await request(env, 'POST', entry(`number-${field}`, type, { [field]: 5 }))).status, 400);
  }
  assert.equal((await request(env, 'POST', entry('wrong', 'place', { placeId: 'old-building' }))).status, 400);
  assert.equal((await request(env, 'POST', null)).status, 400);
  assert.throws(() => db.exec("INSERT INTO events (id, title, year, category, place_id) VALUES ('bad-direct', 'Bad', 1, 'History', 'missing')"), /Invalid placeId/);
  assert.throws(() => db.exec("UPDATE events SET place_id = 'missing' WHERE id = 'event'"), /Invalid placeId/);
  assert.equal(db.prepare("SELECT place_id FROM events WHERE id = 'event'").get().place_id, null);
  db.close();
});

test('referenced places cannot be deleted or retyped, including by legacy SQL', async () => {
  const { db, env } = setup();
  await request(env, 'POST', entry('event', 'event', { placeId: 'old-building' }));
  await request(env, 'POST', entry('person', 'person', { birthPlaceId: 'old-building', restPlaceId: 'old-building' }));
  let result = await remove(env, 'old-building');
  assert.equal(result.status, 409);
  assert.match(result.body.error, /referenced/);
  result = await request(env, 'POST', entry('old-building', 'event'));
  assert.equal(result.status, 409);
  assert.match(result.body.error, /referenced/);
  assert.throws(() => db.exec("DELETE FROM events WHERE id = 'old-building'"), /referenced/);
  assert.throws(() => db.exec("UPDATE events SET entry_type = 'event' WHERE id = 'old-building'"), /referenced/);
  assert.equal((await request(env, 'POST', entry('old-building', 'building'))).status, 200);
  await request(env, 'POST', entry('event', 'event', { placeId: null }));
  assert.equal((await remove(env, 'old-building')).status, 409);
  await request(env, 'POST', entry('person', 'person', { birthPlaceId: '', restPlaceId: null }));
  assert.equal((await remove(env, 'old-building')).status, 200);
  db.close();
});

test('all endpoints require authentication', async () => {
  const { db, env } = setup();
  assert.equal((await request(env, 'GET', undefined, 'wrong')).status, 401);
  assert.equal((await request(env, 'POST', entry('x', 'event'), 'wrong')).status, 401);
  assert.equal((await remove(env, 'old-building', 'wrong')).status, 401);
  assert.equal((await request({ ...env, TIMELINE_PASSWORD: '' }, 'GET')).status, 401);
  db.close();
});