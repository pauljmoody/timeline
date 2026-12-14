import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const functions = source.slice(source.indexOf('function eraLabel('), source.indexOf('function jumpToClosestYear('));

function timeline(entries, { showHistory = true, showPersonal = true } = {}) {
  const context = {
    events: entries, activeTag: 'All', activeCentury: null, showPersonalEntries: showPersonal, showHistoryEntries: showHistory,
    visibleEntryTypes: { person: true, event: true, place: true },
    timelineScale: 12, BASE_TIMELINE_SCALE: 12, HORIZONTAL_LABEL_WIDTH: 260,
    elements: {
      searchInput: { value: '' }, categoryFilters: {}, centuryRail: {}, centuryFilters: {},
      horizontalCanvas: { style: {} }, zoomLabel: {}, eventCount: {}, eraCount: {}, emptyState: {}, timeline: {}
    },
    encodeURIComponent
  };
  vm.createContext(context);
  vm.runInContext(functions, context);
  context.render();
  return { ...context.elements, candidates: context.eventsForActiveTag().map(event => event.id) };
}

test('undated places remain editable and do not alter dated Gantt axis', () => {
  const elements = timeline([
    { id: 'place', title: 'Undated library', entryType: 'place', year: null, category: 'History' },
    { id: 'event', title: 'Event', entryType: 'event', year: 1900, category: 'History' }
  ]);
  assert.match(elements.timeline.innerHTML, /Undated places/);
  assert.match(elements.timeline.innerHTML, /Undated library/);
  assert.match(elements.horizontalCanvas.innerHTML, /1900 — 2000/);
  assert.match(elements.horizontalCanvas.innerHTML, /Place · Undated/);
  assert.equal(elements.eraCount.textContent, 1);
});

test('all-undated Gantt retains editable entries without an axis', () => {
  const elements = timeline([{ id: 'p', title: 'Museum', entryType: 'place', year: null, category: 'History' }]);
  assert.match(elements.horizontalCanvas.innerHTML, /Museum/);
  assert.match(elements.horizontalCanvas.innerHTML, /Place · Undated/);
  assert.doesNotMatch(elements.horizontalCanvas.innerHTML, /horizontal-ruler/);
  assert.equal(elements.eraCount.textContent, 0);
});

test('History and Personal visibility toggles filter independently', () => {
  const entries = [
    { id: 'history', title: 'History entry', entryType: 'event', year: 1900, category: 'History', tags: ['history-only'] },
    { id: 'personal', title: 'Personal entry', entryType: 'person', year: 2000, category: 'Personal', tags: ['personal-only'] }
  ];
  for (const [showHistory, showPersonal, expected] of [
    [true, true, ['history', 'personal']], [false, true, ['personal']],
    [true, false, ['history']], [false, false, []]
  ]) {
    const result = timeline(entries, { showHistory, showPersonal });
    assert.deepEqual([...result.candidates], expected);
    for (const entry of entries) {
      const visible = expected.includes(entry.id);
      assert.equal(result.timeline.innerHTML.includes(entry.title), visible);
      assert.equal(result.horizontalCanvas.innerHTML.includes(entry.title), visible);
      assert.equal(result.categoryFilters.innerHTML.includes(entry.tags[0]), visible);
    }
    assert.equal(result.emptyState.hidden, expected.length > 0);
  }
});