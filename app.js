let events = [];
let activeTag = 'All';
let timelinePassword = localStorage.getItem('commonplace-timeline-password') || '';

const elements = {
  timeline: document.querySelector('#timeline'), emptyState: document.querySelector('#emptyState'),
  eventCount: document.querySelector('#eventCount'), eraCount: document.querySelector('#eraCount'),
  categoryFilters: document.querySelector('#categoryFilters'), searchWrap: document.querySelector('#searchWrap'),
  entryTypeFilters: document.querySelector('#entryTypeFilters'),
  showPersonal: document.querySelector('#showPersonal'), showHistory: document.querySelector('#showHistory'),
  centuryRail: document.querySelector('#centuryRail'), centuryFilters: document.querySelector('#centuryFilters'),
  horizontalViewToggle: document.querySelector('#horizontalViewToggle'), horizontalTimeline: document.querySelector('#horizontalTimeline'),
  fullscreenToggle: document.querySelector('#fullscreenToggle'),
  horizontalViewport: document.querySelector('#horizontalViewport'), horizontalCanvas: document.querySelector('#horizontalCanvas'),
  zoomIn: document.querySelector('#zoomIn'), zoomOut: document.querySelector('#zoomOut'), zoomReset: document.querySelector('#zoomReset'),
  zoomLabel: document.querySelector('#zoomLabel'),
  searchInput: document.querySelector('#searchInput'), dialog: document.querySelector('#eventDialog'),
  form: document.querySelector('#eventForm'), dialogTitle: document.querySelector('#dialogTitle'),
  deleteButton: document.querySelector('#deleteEventButton'), tagsInput: document.querySelector('#tags'),
  tagSuggestions: document.querySelector('#tagSuggestions'), backToTop: document.querySelector('#backToTop')
};

let activeCentury = null;
let activeTagSuggestionIndex = -1;
let isHeaderCollapsed = false;
let collapseSupported = false;
let horizontalViewEnabled = false;
let timelineScale = 12;
let visibleEntryTypes = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('commonplace-visible-entry-types') || '{}');
    return { person: true, event: true, ...saved, place: saved.place ?? saved.building ?? true };
  } catch (_) {
    return { person: true, event: true, place: true };
  }
})();
let showPersonalEntries = localStorage.getItem('commonplace-show-personal') !== 'false';
let showHistoryEntries = localStorage.getItem('commonplace-show-history') !== 'false';
const BASE_TIMELINE_SCALE = 12;
const MIN_TIMELINE_SCALE = 2;
const MAX_TIMELINE_SCALE = 80;
const HORIZONTAL_LABEL_WIDTH = 260;

function eraLabel(year) {
  if (!Number.isFinite(year) || year === 0) return 'Unknown era';

  const suffix = value => {
    const mod100 = value % 100;
    if (mod100 >= 11 && mod100 <= 13) return 'th';
    const mod10 = value % 10;
    if (mod10 === 1) return 'st';
    if (mod10 === 2) return 'nd';
    if (mod10 === 3) return 'rd';
    return 'th';
  };

  if (year > 0) {
    const century = Math.floor((year - 1) / 100) + 1;
    return `${century}${suffix(century)} century`;
  }

  const bceYear = Math.abs(year);
  const century = Math.floor((bceYear - 1) / 100) + 1;
  return `${century}${suffix(century)} century BCE`;
}

function sortedEvents() {
  return [...events].sort((a, b) => {
    if (!hasYear(a)) return hasYear(b) ? 1 : a.title.localeCompare(b.title);
    if (!hasYear(b)) return -1;
    return Number(a.year) - Number(b.year);
  });
}

function hasYear(event) {
  return event.year !== null && event.year !== undefined && event.year !== '' && Number.isFinite(Number(event.year));
}

function entryTypeOf(event) {
  if (event.entryType === 'building') return 'place';
  return ['person', 'event', 'place'].includes(event.entryType) ? event.entryType : 'event';
}

function entryTypeLabel(type) {
  return ({ person: 'Person', event: 'Event', place: 'Place' })[type] || 'Event';
}

function linkedPlace(id) {
  return id ? events.find(item => item.id === id && entryTypeOf(item) === 'place') : null;
}

function placeText(id) {
  const place = linkedPlace(id);
  return place ? [place.title, place.location].filter(Boolean).join(', ') : '';
}

function entryTypeVisible(event) {
  return visibleEntryTypes[entryTypeOf(event)] !== false;
}

function entryVisible(event) {
  return entryTypeVisible(event)
    && (showPersonalEntries || event.category !== 'Personal')
    && (showHistoryEntries || event.category !== 'History');
}

function visibleEvents() {
  const query = elements.searchInput.value.trim().toLowerCase();
  return sortedEvents().filter(event => {
    if (!entryVisible(event)) return false;
    const eventTags = (event.tags || []).filter(Boolean).map(tag => String(tag).trim());
    const tagMatches = activeTag === 'All' || eventTags.some(tag => tag.toLowerCase() === activeTag.toLowerCase());
    const searchable = [
      event.title,
      event.location,
      event.birthLocation,
      event.placeOfRest,
      placeText(event.placeId),
      placeText(event.birthPlaceId),
      placeText(event.restPlaceId),
      event.description,
      event.category,
      entryTypeOf(event),
      event.year,
      event.endYear,
      ...(event.tags || [])
    ]
      .filter(Boolean).join(' ').toLowerCase();
    return tagMatches && (!query || searchable.includes(query));
  });
}

function eventsForActiveTag() {
  return sortedEvents().filter(event => {
    if (!entryVisible(event)) return false;
    if (activeTag === 'All') return true;
    return (event.tags || []).some(tag => String(tag || '').trim().toLowerCase() === activeTag.toLowerCase());
  });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;'
  })[character]);
}

function hasVisited(event) {
  return Array.isArray(event?.visitedFields) && event.visitedFields.length > 0;
}

function mapLink(location, label = location, visited = false) {
  if (!location) return '';
  if (visited) {
    return `<a data-map-link class="visited-location" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}" target="_blank" rel="noopener noreferrer" aria-label="Visited: open ${escapeHtml(location)} in Google Maps"><span class="visited-mark" aria-hidden="true">✓</span>${escapeHtml(label)}</a>`;
  }
  return `<a data-map-link href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${escapeHtml(location)} in Google Maps">${escapeHtml(label)}</a>`;
}

function renderFilters() {
  const includedEvents = events.filter(entryVisible);
  const tagMap = new Map();
  includedEvents.forEach(event => {
    (event.tags || []).forEach(rawTag => {
      const tag = String(rawTag || '').trim();
      if (!tag) return;
      const key = tag.toLowerCase();
      if (!tagMap.has(key)) tagMap.set(key, tag);
    });
  });

  const tags = ['All', ...[...tagMap.values()].sort((a, b) => a.localeCompare(b))];
  if (!tags.some(tag => tag.toLowerCase() === activeTag.toLowerCase())) activeTag = 'All';
  elements.categoryFilters.innerHTML = tags.map(tag => `
    <button class="filter-button ${tag === activeTag ? 'active' : ''}" type="button" data-tag="${escapeHtml(tag)}">
      ${escapeHtml(tag)}
    </button>`).join('');
}

function suffix(value) {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return 'th';
  const mod10 = value % 10;
  if (mod10 === 1) return 'st';
  if (mod10 === 2) return 'nd';
  if (mod10 === 3) return 'rd';
  return 'th';
}

function centuryStartFromYear(year) {
  if (!Number.isFinite(year) || year === 0) return null;
  if (year > 0) return Math.floor((year - 1) / 100) * 100 + 1;
  const century = Math.floor((Math.abs(year) - 1) / 100) + 1;
  return -century * 100;
}

function centuryLabelFromStart(start) {
  if (!Number.isFinite(start)) return '';
  if (start > 0) {
    const century = Math.floor((start - 1) / 100) + 1;
    return `${century}${suffix(century)} century`;
  }
  const century = Math.floor(Math.abs(start) / 100);
  return `${century}${suffix(century)} century BCE`;
}

function renderCenturyFilters(visible) {
  const centuries = [...new Set(visible
    .filter(hasYear)
    .map(event => Number(event.year))
    .filter(year => Number.isFinite(year))
    .map(year => centuryStartFromYear(year))
    .filter(year => year !== null))]
    .sort((a, b) => a - b);

  if (!centuries.length) {
    activeCentury = null;
    elements.centuryRail.hidden = true;
    elements.centuryFilters.innerHTML = '';
    return;
  }

  if (activeCentury === null || !centuries.includes(activeCentury)) activeCentury = centuries[0];
  elements.centuryRail.hidden = false;
  elements.centuryFilters.innerHTML = centuries.map(centuryStart => {
    const label = centuryLabelFromStart(centuryStart);
    return `<button class="century-button ${centuryStart === activeCentury ? 'active' : ''}" type="button" data-century="${centuryStart}">${escapeHtml(label)}</button>`;
  }).join('');
}

function existingTags() {
  const map = new Map();
  events.forEach(event => {
    (event.tags || []).forEach(rawTag => {
      const tag = String(rawTag || '').trim();
      if (!tag) return;
      const key = tag.toLowerCase();
      if (!map.has(key)) map.set(key, tag);
    });
  });
  return [...map.values()].sort((a, b) => a.localeCompare(b));
}

function currentTagToken() {
  const parts = elements.tagsInput.value.split(',');
  return parts[parts.length - 1].trim();
}

function hideTagSuggestions() {
  elements.tagSuggestions.hidden = true;
  elements.tagSuggestions.innerHTML = '';
  activeTagSuggestionIndex = -1;
}

function applyTagSuggestion(tag) {
  const parts = elements.tagsInput.value.split(',').map(part => part.trim());
  parts[parts.length - 1] = tag;
  elements.tagsInput.value = `${parts.filter(Boolean).join(', ')}, `;
  elements.tagsInput.focus();
  hideTagSuggestions();
}

function renderTagSuggestions() {
  const token = currentTagToken();
  if (!token) {
    hideTagSuggestions();
    return;
  }

  const lowerToken = token.toLowerCase();
  const suggestions = existingTags()
    .filter(tag => tag.toLowerCase().includes(lowerToken) && tag.toLowerCase() !== lowerToken)
    .slice(0, 6);

  if (!suggestions.length) {
    hideTagSuggestions();
    return;
  }

  if (activeTagSuggestionIndex >= suggestions.length) activeTagSuggestionIndex = 0;
  elements.tagSuggestions.hidden = false;
  elements.tagSuggestions.innerHTML = suggestions.map((tag, index) => `
    <button class="tag-suggestion ${index === activeTagSuggestionIndex ? 'active' : ''}" type="button" data-tag-suggestion="${escapeHtml(tag)}">
      ${escapeHtml(tag)}
    </button>
  `).join('');
}

function render() {
  renderFilters();
  const visible = visibleEvents();
  renderCenturyFilters(visible);
  renderHorizontalTimeline(visible);
  elements.eventCount.textContent = visible.length;
  elements.eraCount.textContent = new Set(visible.filter(hasYear).map(event => eraLabel(Number(event.year)))).size;
  elements.emptyState.hidden = visible.length !== 0;

  let previousEra = null;
  elements.timeline.innerHTML = visible.map(event => {
    const type = entryTypeOf(event);
    const era = hasYear(event) ? eraLabel(Number(event.year)) : 'Undated places';
    const heading = era !== previousEra
      ? `<div class="era-heading"><span>${escapeHtml(era)}</span></div>`
      : '';
    previousEra = era;
    const year = hasYear(event) ? formatTimelineYear(event.year) : 'Undated';
    const endYear = event.endYear ? (Number(event.endYear) < 0 ? `${Math.abs(event.endYear)} BCE` : event.endYear) : '';
    const rangeLabel = type === 'person'
      ? `${year} – ${endYear || 'present'}`
      : endYear ? `${year} – ${endYear}` : '';
    const birth = placeText(event.birthPlaceId);
    const rest = placeText(event.restPlaceId);
    const eventPlace = placeText(event.placeId);
    const visit = key => (event.visitedFields || []).includes(key);
    const locations = type === 'person'
      ? [birth && mapLink(birth, `Born · ${birth}`, visit('birthPlaceId')), event.birthLocation && mapLink(event.birthLocation, `Birth location · ${event.birthLocation}`, visit('birthLocation')), rest && mapLink(rest, `Resting place · ${rest}`, visit('restPlaceId')), event.placeOfRest && mapLink(event.placeOfRest, `Rest location · ${event.placeOfRest}`, visit('placeOfRest'))].filter(Boolean)
      : [eventPlace && mapLink(eventPlace, `⌖ ${eventPlace}`, visit('placeId')), event.location && mapLink(event.location, `⌖ ${event.location}`, visit('location'))].filter(Boolean);
    const visited = hasVisited(event);
    const location = locations.join('');
    const description = event.description ? `<p class="event-description">${escapeHtml(event.description)}</p>` : '';

    return `${heading}<article class="event-row" ${hasYear(event) ? `data-year="${escapeHtml(event.year)}"` : ''} data-event-id="${escapeHtml(event.id)}" data-entry-type="${type}"${visited ? ' data-visited="true"' : ''}>
      <div class="event-year">${escapeHtml(year)}</div>
      <div class="event-card${visited ? ' visited' : ''}" role="button" tabindex="0" data-id="${escapeHtml(event.id)}" aria-label="Edit ${escapeHtml(event.title)}">
        <div>
          <h2>${escapeHtml(event.title)} ${rangeLabel ? `<small style="color:var(--muted);font-size:.7em">${escapeHtml(rangeLabel)}</small>` : ''}</h2>
          <div class="event-meta">${location}</div>
          ${description}
        </div>
        <div class="event-badges">${visited ? '<span class="visited-badge">✓ Visited</span>' : ''}<span class="entry-type-tag">${entryTypeLabel(type)}</span><span class="category-tag">${escapeHtml(event.category)}</span></div>
      </div>
    </article>`;
  }).join('');
}

function formatTimelineYear(year) {
  const numericYear = Number(year);
  if (numericYear < 0) return `${Math.abs(numericYear)} BCE`;
  return String(numericYear);
}

function formatCenturyTick(year) {
  if (year <= 0) {
    const century = Math.max(1, Math.ceil(Math.abs(year) / 100));
    return `${century}${suffix(century)} c. BCE`;
  }
  const century = Math.max(1, Math.ceil(year / 100));
  return `${century}${suffix(century)} c.`;
}

function niceStep(rawStep) {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, rawStep)));
  const normalized = rawStep / magnitude;
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return factor * magnitude;
}

function renderUndatedGanttRows(entries) {
  return entries.filter(event => !hasYear(event)).map(event => `
    <article class="horizontal-event-row${hasVisited(event) ? ' visited' : ''}" data-id="${escapeHtml(event.id)}">
      <button class="horizontal-event-label" type="button" data-id="${escapeHtml(event.id)}" title="Edit ${escapeHtml(event.title)}">
        <strong>${hasVisited(event) ? '<span class="visited-mark" aria-label="Visited">✓</span> ' : ''}${escapeHtml(event.title)}</strong><span>${entryTypeLabel(entryTypeOf(event))} · Undated</span>
      </button>
      <div class="horizontal-event-track"></div>
    </article>`).join('');
}

function renderHorizontalTimeline(visible) {
  if (!visible.length) {
    elements.horizontalCanvas.innerHTML = '';
    return;
  }

  const dated = visible.filter(hasYear);
  const startYears = dated.map(event => Number(event.year));
  const years = dated.flatMap(event => {
    const year = Number(event.year);
    const endYear = event.endYear == null || event.endYear === '' ? null : Number(event.endYear);
    if (entryTypeOf(event) === 'person' && endYear === null) {
      return [year, Math.max(year, new Date().getFullYear())];
    }
    return endYear !== null && Number.isFinite(endYear) ? [year, endYear] : [year];
  }).filter(Number.isFinite);
  if (!years.length) {
    elements.horizontalCanvas.style.width = '';
    elements.horizontalCanvas.innerHTML = renderUndatedGanttRows(visible);
    elements.zoomLabel.textContent = `${Math.round((timelineScale / BASE_TIMELINE_SCALE) * 100)}%`;
    return;
  }

  // The axis begins at the first event's start year, not at year zero or a century boundary.
  const minYear = Math.min(...startYears);
  const maxYear = Math.max(minYear + 100, Math.ceil(Math.max(...years) / 100) * 100);
  const totalYears = Math.max(100, maxYear - minYear);
  const rulerWidth = totalYears * timelineScale;
  const canvasWidth = HORIZONTAL_LABEL_WIDTH + rulerWidth + 80;
  const yearStep = Math.max(1, niceStep(totalYears / (420 * (timelineScale / BASE_TIMELINE_SCALE))));
  const centuryStep = Math.max(100, niceStep(totalYears / 420 / 100) * 100);
  const decadeStep = Math.max(10, niceStep(totalYears / 180));

  const yearTicks = [];
  const firstYearTick = Math.ceil(minYear / yearStep) * yearStep;
  for (let year = firstYearTick; year <= maxYear; year += yearStep) {
    const x = (year - minYear) * timelineScale;
    const isDecade = year % 10 === 0;
    yearTicks.push(`<div class="time-tick ${isDecade ? 'decade' : 'year'}" style="left:${x}px" aria-hidden="true">${isDecade && yearStep <= decadeStep && timelineScale >= 6 ? `<span>${escapeHtml(formatTimelineYear(year))}</span>` : ''}</div>`);
  }

  const centuryTicks = [];
  const firstCenturyTick = Math.ceil(minYear / centuryStep) * centuryStep;
  for (let year = firstCenturyTick; year <= maxYear; year += centuryStep) {
    const x = (year - minYear) * timelineScale;
    centuryTicks.push(`<div class="time-tick century" style="left:${x}px" aria-hidden="true"><span>${escapeHtml(formatCenturyTick(year))}</span></div>`);
  }

  const decadeTicks = [];
  const firstDecade = Math.ceil(minYear / decadeStep) * decadeStep;
  for (let year = firstDecade; year <= maxYear; year += decadeStep) {
    if (year % centuryStep === 0) continue;
    const x = (year - minYear) * timelineScale;
    decadeTicks.push(`<div class="ruler-decade-tick" style="left:${x}px" aria-hidden="true"></div>`);
  }

  const rows = dated.map(event => {
    const year = Number(event.year);
    const endYear = event.endYear == null ? null : Number(event.endYear);
    const ongoingPerson = entryTypeOf(event) === 'person' && endYear === null;
    const barEndYear = ongoingPerson ? Math.max(year, new Date().getFullYear()) : endYear;
    const left = (year - minYear) * timelineScale;
    const label = formatTimelineYear(year);
    const title = escapeHtml(event.title);
    const dateLabel = ongoingPerson
      ? `${label} – present`
      : endYear !== null && Number.isFinite(endYear) ? `${label} – ${formatTimelineYear(endYear)}`
      : label;
    const marker = barEndYear !== null && Number.isFinite(barEndYear)
      ? `<div class="horizontal-period" style="left:${left}px;width:${Math.max(timelineScale, (barEndYear - year) * timelineScale)}px" title="${escapeHtml(dateLabel)}"><span>${escapeHtml(dateLabel)}</span></div>`
      : `<div class="horizontal-year-marker" style="left:${left}px" title="${escapeHtml(dateLabel)}"><span>${escapeHtml(dateLabel)}</span></div>`;

    const visited = hasVisited(event);
    return `<article class="horizontal-event-row${visited ? ' visited' : ''}" data-id="${escapeHtml(event.id)}">
      <button class="horizontal-event-label" type="button" data-id="${escapeHtml(event.id)}" title="Edit ${title}">
        <strong>${visited ? '<span class="visited-mark" aria-label="Visited">✓</span> ' : ''}${title}</strong><span>${entryTypeLabel(entryTypeOf(event))} · ${escapeHtml(dateLabel)}</span>
      </button>
      <div class="horizontal-event-track">${marker}</div>
    </article>`;
  }).join('');

  elements.horizontalCanvas.style.width = `${canvasWidth}px`;
  elements.horizontalCanvas.innerHTML = `
    <div class="horizontal-ruler" style="width:${canvasWidth}px">
      <div class="ruler-label">${formatTimelineYear(minYear)} — ${formatTimelineYear(maxYear)}</div>
      <div class="ruler-track" style="left:${HORIZONTAL_LABEL_WIDTH}px;width:${rulerWidth}px">${yearTicks.join('')}${decadeTicks.join('')}${centuryTicks.join('')}</div>
    </div>
    ${rows}${renderUndatedGanttRows(visible)}`;

  elements.zoomLabel.textContent = `${Math.round((timelineScale / BASE_TIMELINE_SCALE) * 100)}%`;
}

function jumpToClosestYear(targetYear) {
  const numericTarget = Number(targetYear);
  if (!Number.isFinite(numericTarget)) return;

  const candidates = eventsForActiveTag().filter(hasYear);
  if (!candidates.length) return;

  const closest = candidates.reduce((best, event) => {
    if (!best) return event;
    const diff = Math.abs(Number(event.year) - numericTarget);
    const bestDiff = Math.abs(Number(best.year) - numericTarget);
    if (diff < bestDiff) return event;
    if (diff > bestDiff) return best;
    return Number(event.year) < Number(best.year) ? event : best;
  }, null);

  if (!closest) return;

  if (elements.searchInput.value.trim()) {
    elements.searchInput.value = '';
    render();
  }

  requestAnimationFrame(() => {
    const rows = [...elements.timeline.querySelectorAll('.event-row[data-event-id]')];
    const target = rows.find(row => row.dataset.eventId === closest.id);
    if (!target) return;

    scrollToTimelineRow(target);

    target.classList.remove('year-match');
    void target.offsetWidth;
    target.classList.add('year-match');
    setTimeout(() => target.classList.remove('year-match'), 1200);
  });
}

function scrollToTimelineRow(target) {
  if (collapseSupported && !document.body.classList.contains('scrolled')) {
    isHeaderCollapsed = true;
    document.body.classList.add('scrolled');
  }

  requestAnimationFrame(() => {
    const topbar = document.querySelector('.topbar');
    const viewportPadding = window.matchMedia('(max-width: 700px)').matches ? 18 : 24;
    const baseOffset = (topbar?.getBoundingClientRect().height || 0) + viewportPadding;
    const y = window.scrollY + target.getBoundingClientRect().top - baseOffset;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });

    const correctOverlap = () => {
      const liveOffset = (topbar?.getBoundingClientRect().height || 0) + viewportPadding;
      const delta = target.getBoundingClientRect().top - liveOffset;
      if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: 'auto' });
    };

    window.setTimeout(correctOverlap, 240);
    window.setTimeout(correctOverlap, 520);
  });
}

function jumpToCentury(centuryStart) {
  const numericCenturyStart = Number(centuryStart);
  if (!Number.isFinite(numericCenturyStart)) return;

  if (horizontalViewEnabled) {
    jumpToGanttCentury(numericCenturyStart);
    return;
  }

  const rows = [...elements.timeline.querySelectorAll('.event-row[data-year]')];
  const target = rows.find(row => {
    const year = Number(row.dataset.year);
    return Number.isFinite(year) && year >= numericCenturyStart && year < numericCenturyStart + 100;
  });
  if (!target) return;

  activeCentury = numericCenturyStart;
  elements.centuryFilters.querySelectorAll('.century-button').forEach(button => {
    button.classList.toggle('active', Number(button.dataset.century) === activeCentury);
  });

  scrollToTimelineRow(target);
}

function jumpToGanttCentury(centuryStart) {
  const visible = visibleEvents();
  const firstInCentury = visible.find(event => {
    if (!hasYear(event)) return false;
    const year = Number(event.year);
    return Number.isFinite(year) && year >= centuryStart && year < centuryStart + 100;
  });
  if (!firstInCentury) return;

  activeCentury = centuryStart;
  elements.centuryFilters.querySelectorAll('.century-button').forEach(button => {
    button.classList.toggle('active', Number(button.dataset.century) === activeCentury);
  });

  const minYear = Math.min(...visible.filter(hasYear).map(event => Number(event.year)));
  const targetLeft = (centuryStart - minYear) * timelineScale;
  const maxScroll = Math.max(0, elements.horizontalViewport.scrollWidth - elements.horizontalViewport.clientWidth);
  const targetScroll = Math.max(0, Math.min(maxScroll, targetLeft));
  elements.horizontalViewport.scrollTo({ left: targetScroll, behavior: 'smooth' });

  const eventRow = [...elements.horizontalCanvas.querySelectorAll('.horizontal-event-row')]
    .find(row => row.querySelector(`[data-id="${CSS.escape(firstInCentury.id)}"]`));
  if (!eventRow) return;
  eventRow.classList.remove('year-match');
  void eventRow.offsetWidth;
  eventRow.classList.add('year-match');
  window.setTimeout(() => eventRow.classList.remove('year-match'), 1200);
}

function updateHeaderCollapseState() {
  const y = Math.max(0, window.scrollY || 0);

  if (!collapseSupported) {
    isHeaderCollapsed = false;
  } else if (!isHeaderCollapsed && y > 96) {
    isHeaderCollapsed = true;
  } else if (isHeaderCollapsed && y < 44) {
    isHeaderCollapsed = false;
  }

  document.body.classList.toggle('scrolled', isHeaderCollapsed);
  elements.backToTop.hidden = window.scrollY < 360;
}

function setHorizontalView(enabled) {
  horizontalViewEnabled = enabled && window.matchMedia('(min-width: 701px)').matches;
  document.body.classList.toggle('horizontal-view', horizontalViewEnabled);
  elements.horizontalTimeline.hidden = !horizontalViewEnabled;
  elements.fullscreenToggle.hidden = !horizontalViewEnabled;
  if (horizontalViewEnabled) renderHorizontalTimeline(visibleEvents());
  elements.horizontalViewToggle.setAttribute('aria-pressed', String(horizontalViewEnabled));
  elements.horizontalViewToggle.setAttribute('aria-label', horizontalViewEnabled ? 'Show standard timeline' : 'Show Gantt view');
  elements.horizontalViewToggle.title = horizontalViewEnabled ? 'Standard timeline' : 'Gantt view';
}

function syncFullscreenControl() {
  const active = Boolean(document.fullscreenElement);
  elements.fullscreenToggle.setAttribute('aria-pressed', String(active));
  elements.fullscreenToggle.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
  elements.fullscreenToggle.title = active ? 'Exit fullscreen' : 'Enter fullscreen';
}

async function toggleFullscreen() {
  try {
    const fullscreenTarget = horizontalViewEnabled ? elements.horizontalTimeline : document.documentElement;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await fullscreenTarget.requestFullscreen();
    }
  } catch (error) {
    console.error('Fullscreen is unavailable in this browser context.', error);
  }
  syncFullscreenControl();
}

function changeTimelineScale(nextScale) {
  const oldScale = timelineScale;
  const viewport = elements.horizontalViewport;
  const center = viewport.scrollLeft + viewport.clientWidth / 2;
  timelineScale = Math.min(MAX_TIMELINE_SCALE, Math.max(MIN_TIMELINE_SCALE, nextScale));
  renderHorizontalTimeline(visibleEvents());
  const newCenter = center * (timelineScale / oldScale);
  viewport.scrollLeft = Math.max(0, newCenter - viewport.clientWidth / 2);
}

function recalculateCollapseSupport() {
  const wasCollapsed = document.body.classList.contains('scrolled');
  if (wasCollapsed) document.body.classList.remove('scrolled');

  const maxScrollable = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  collapseSupported = maxScrollable > 140;

  if (wasCollapsed && isHeaderCollapsed) document.body.classList.add('scrolled');
}

function syncEntryTypeFields() {
  const type = document.querySelector('#entryType').value;
  const startLabel = document.querySelector('#startYearField span');
  const endLabel = document.querySelector('#endYearField span');
  startLabel.innerHTML = type === 'person' ? 'Birth year' : type === 'place' ? 'Built / opened / established year <em>optional</em>' : 'Start year';
  document.querySelector('#year').required = type !== 'place';
  endLabel.innerHTML = type === 'person' ? 'End year <em>optional · blank means present</em>' : 'End year <em>optional</em>';
  document.querySelector('#endYearField').hidden = type === 'place';
  document.querySelector('#locationField').hidden = type === 'person';
  document.querySelector('#location').required = false;
  document.querySelector('#locationLabel').innerHTML = 'Location <em>optional</em>';
  document.querySelector('#eventPlaceField').hidden = type !== 'event';
  document.querySelector('#birthLocationField').hidden = type !== 'person';
  document.querySelector('#placeOfRestField').hidden = type !== 'person';
  document.querySelector('#birthPlaceField').hidden = type !== 'person';
  document.querySelector('#restPlaceField').hidden = type !== 'person';
  document.querySelector('#title').placeholder = type === 'person' ? 'Person’s name' : type === 'place' ? 'Place name' : 'What happened?';
  const label = entryTypeLabel(type).toLowerCase();
  elements.dialogTitle.textContent = `${document.querySelector('#eventId').value ? 'Edit' : 'New'} ${label}`;
  elements.form.querySelector('[type="submit"]').textContent = `Save ${label}`;
}

const placePickerIds = ['eventPlace', 'birthPlace', 'restPlace'];
let placePickersReady = false;
let placePickerExcludeId = '';

function placeLabel(place) {
  return place.title;
}

function searchPlaces(query, excludeId = '') {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return events
    .filter(item => entryTypeOf(item) === 'place' && item.id !== excludeId)
    .filter(item => {
      const text = item.title.toLowerCase();
      return terms.every(term => text.includes(term));
    })
    .sort((a, b) => a.title.localeCompare(b.title) || (a.location || '').localeCompare(b.location || ''));
}

function setPlacePicker(id, placeId) {
  const hidden = document.querySelector(`#${id}`);
  const search = document.querySelector(`#${id}Search`);
  const place = placeId ? events.find(item => item.id === placeId) : null;
  hidden.value = place ? place.id : '';
  search.value = place ? placeLabel(place) : '';
  document.querySelector(`#${id}Field .place-clear`).hidden = !place;
}

function closePlaceList(id) {
  const list = document.querySelector(`#${id}List`);
  const search = document.querySelector(`#${id}Search`);
  list.hidden = true;
  list.innerHTML = '';
  search.setAttribute('aria-expanded', 'false');
  search.removeAttribute('aria-activedescendant');
}

function renderPlaceList(id) {
  const search = document.querySelector(`#${id}Search`);
  const list = document.querySelector(`#${id}List`);
  const query = search.value.trim();
  const matches = searchPlaces(document.querySelector(`#${id}`).value ? '' : query, placePickerExcludeId);
  const shown = matches.slice(0, 8);
  list.innerHTML = shown.length
    ? shown.map((place, index) => `<li role="option" id="${id}Option${index}" data-id="${escapeHtml(place.id)}" aria-selected="false">${escapeHtml(placeLabel(place))}</li>`).join('')
    : '<li class="place-empty" role="presentation">No matching places</li>';
  if (matches.length > shown.length) {
    list.insertAdjacentHTML('beforeend', `<li class="place-empty" role="presentation">${matches.length - shown.length} more — keep typing to narrow</li>`);
  }
  list.hidden = false;
  search.setAttribute('aria-expanded', 'true');
  search.removeAttribute('aria-activedescendant');
}

function highlightPlaceOption(id, delta) {
  const options = [...document.querySelectorAll(`#${id}List [role="option"]`)];
  if (!options.length) return;
  const current = options.findIndex(option => option.getAttribute('aria-selected') === 'true');
  const next = (current + delta + options.length) % options.length;
  options.forEach((option, index) => option.setAttribute('aria-selected', String(index === next)));
  document.querySelector(`#${id}Search`).setAttribute('aria-activedescendant', options[next].id);
  options[next].scrollIntoView({ block: 'nearest' });
}

function setupPlacePickers() {
  if (placePickersReady) return;
  placePickersReady = true;
  for (const id of placePickerIds) {
    const search = document.querySelector(`#${id}Search`);
    const list = document.querySelector(`#${id}List`);
    const choose = placeId => {
      setPlacePicker(id, placeId);
      closePlaceList(id);
    };
    search.addEventListener('input', () => {
      document.querySelector(`#${id}`).value = '';
      document.querySelector(`#${id}Field .place-clear`).hidden = !search.value;
      renderPlaceList(id);
    });
    search.addEventListener('focus', () => {
      if (!document.querySelector(`#${id}`).value) renderPlaceList(id);
    });
    search.addEventListener('keydown', event => {
      const open = !list.hidden;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (!open) renderPlaceList(id);
        highlightPlaceOption(id, 1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (!open) renderPlaceList(id);
        highlightPlaceOption(id, -1);
      } else if (event.key === 'Enter' && open) {
        event.preventDefault();
        const active = list.querySelector('[aria-selected="true"]') || (list.querySelectorAll('[role="option"]').length === 1 ? list.querySelector('[role="option"]') : null);
        if (active) choose(active.dataset.id);
      } else if (event.key === 'Escape' && open) {
        event.preventDefault();
        event.stopPropagation();
        closePlaceList(id);
      }
    });
    search.addEventListener('blur', () => setTimeout(() => {
      closePlaceList(id);
      if (!document.querySelector(`#${id}`).value) search.value = '';
      document.querySelector(`#${id}Field .place-clear`).hidden = !document.querySelector(`#${id}`).value;
    }, 150));
    list.addEventListener('mousedown', event => event.preventDefault());
    list.addEventListener('click', event => {
      const option = event.target.closest('[role="option"]');
      if (option) choose(option.dataset.id);
    });
    document.querySelector(`#${id}Field .place-clear`).addEventListener('click', () => {
      setPlacePicker(id, null);
      closePlaceList(id);
      search.focus();
    });
  }
}

function populatePlaceSelectors(event) {
  setupPlacePickers();
  placePickerExcludeId = event?.id || '';
  setPlacePicker('eventPlace', event?.placeId);
  setPlacePicker('birthPlace', event?.birthPlaceId);
  setPlacePicker('restPlace', event?.restPlaceId);
  for (const id of placePickerIds) closePlaceList(id);
}

function openForm(event = null) {
  hideTagSuggestions();
  elements.form.reset();
  document.querySelector('#eventId').value = event?.id || '';
  document.querySelector('#entryType').value = entryTypeOf(event || { entryType: 'event' });
  document.querySelector('#title').value = event?.title || '';
  document.querySelector('#year').value = event?.year ?? '';
  document.querySelector('#endYear').value = event?.endYear ?? '';
  document.querySelector('#location').value = event?.location || '';
  document.querySelector('#birthLocation').value = event?.birthLocation || '';
  document.querySelector('#placeOfRest').value = event?.placeOfRest || '';
  document.querySelector('#category').value = event?.category || 'History';
  document.querySelector('#description').value = event?.description || '';
  document.querySelector('#tags').value = (event?.tags || []).join(', ');
  for (const box of document.querySelectorAll('[data-visit]')) box.checked = (event?.visitedFields || []).includes(box.dataset.visit);
  populatePlaceSelectors(event);
  syncEntryTypeFields();
  elements.deleteButton.hidden = !event;
  elements.dialog.showModal();
  if (!window.matchMedia('(max-width: 700px)').matches) {
    document.querySelector('#title').focus();
  }
}

function closeDialog() { elements.dialog.close(); }

document.querySelector('#newEventButton').addEventListener('click', () => openForm());
document.querySelector('#emptyAddButton').addEventListener('click', () => openForm());
document.querySelector('#closeDialog').addEventListener('click', closeDialog);
document.querySelector('#cancelButton').addEventListener('click', closeDialog);

document.querySelector('#searchToggle').addEventListener('click', () => {
  elements.searchWrap.hidden = !elements.searchWrap.hidden;
  if (!elements.searchWrap.hidden) elements.searchInput.focus();
});

elements.searchInput.addEventListener('input', render);

elements.entryTypeFilters.querySelectorAll('[data-entry-type]').forEach(input => {
  input.checked = visibleEntryTypes[input.dataset.entryType] !== false;
});
elements.entryTypeFilters.addEventListener('change', event => {
  const input = event.target.closest('[data-entry-type]');
  if (!input) return;
  visibleEntryTypes[input.dataset.entryType] = input.checked;
  localStorage.setItem('commonplace-visible-entry-types', JSON.stringify(visibleEntryTypes));
  render();
});
elements.showPersonal.checked = showPersonalEntries;
elements.showPersonal.addEventListener('change', () => {
  showPersonalEntries = elements.showPersonal.checked;
  localStorage.setItem('commonplace-show-personal', String(showPersonalEntries));
  render();
});
elements.showHistory.checked = showHistoryEntries;
elements.showHistory.addEventListener('change', () => {
  showHistoryEntries = elements.showHistory.checked;
  localStorage.setItem('commonplace-show-history', String(showHistoryEntries));
  render();
});

document.querySelector('#entryType').addEventListener('change', syncEntryTypeFields);

elements.searchInput.addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  const raw = elements.searchInput.value.trim();
  if (!/^-?\d+$/.test(raw)) return;
  event.preventDefault();
  jumpToClosestYear(Number(raw));
});

elements.categoryFilters.addEventListener('click', event => {
  const button = event.target.closest('[data-tag]');
  if (!button) return;
  activeTag = button.dataset.tag;
  render();
});

elements.centuryFilters.addEventListener('click', event => {
  const button = event.target.closest('[data-century]');
  if (!button) return;
  jumpToCentury(button.dataset.century);
});

elements.backToTop.addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

elements.timeline.addEventListener('click', event => {
  if (event.target.closest('[data-map-link]')) return;
  const card = event.target.closest('[data-id]');
  if (!card) return;
  openForm(events.find(item => item.id === card.dataset.id));
});

elements.timeline.addEventListener('keydown', event => {
  const card = event.target.closest('[data-id]');
  if (!card) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  openForm(events.find(item => item.id === card.dataset.id));
});

elements.horizontalCanvas.addEventListener('click', event => {
  const eventButton = event.target.closest('[data-id]');
  if (!eventButton) return;
  openForm(events.find(item => item.id === eventButton.dataset.id));
});

elements.horizontalViewToggle.addEventListener('click', () => {
  setHorizontalView(!horizontalViewEnabled);
});

setHorizontalView(false);

elements.fullscreenToggle.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', syncFullscreenControl);

elements.zoomIn.addEventListener('click', () => changeTimelineScale(timelineScale * 1.5));
elements.zoomOut.addEventListener('click', () => changeTimelineScale(timelineScale / 1.5));
elements.zoomReset.addEventListener('click', () => changeTimelineScale(BASE_TIMELINE_SCALE));

elements.tagsInput.addEventListener('input', () => {
  activeTagSuggestionIndex = -1;
  renderTagSuggestions();
});

elements.tagsInput.addEventListener('focus', renderTagSuggestions);

elements.tagsInput.addEventListener('blur', () => {
  setTimeout(hideTagSuggestions, 120);
});

elements.tagsInput.addEventListener('keydown', event => {
  if (elements.tagSuggestions.hidden) return;
  const suggestionButtons = [...elements.tagSuggestions.querySelectorAll('[data-tag-suggestion]')];
  if (!suggestionButtons.length) return;

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    activeTagSuggestionIndex = (activeTagSuggestionIndex + 1 + suggestionButtons.length) % suggestionButtons.length;
    renderTagSuggestions();
    return;
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault();
    activeTagSuggestionIndex = (activeTagSuggestionIndex - 1 + suggestionButtons.length) % suggestionButtons.length;
    renderTagSuggestions();
    return;
  }

  if (event.key === 'Enter' || event.key === 'Tab') {
    const index = activeTagSuggestionIndex < 0 ? 0 : activeTagSuggestionIndex;
    const selected = suggestionButtons[index]?.dataset.tagSuggestion;
    if (!selected) return;
    event.preventDefault();
    applyTagSuggestion(selected);
  }
});

elements.tagSuggestions.addEventListener('click', event => {
  const button = event.target.closest('[data-tag-suggestion]');
  if (!button) return;
  applyTagSuggestion(button.dataset.tagSuggestion);
});

elements.form.addEventListener('submit', async event => {
  event.preventDefault();
  const id = document.querySelector('#eventId').value;
  const tags = document.querySelector('#tags').value.split(',').map(tag => tag.trim()).filter(Boolean);
  const type = document.querySelector('#entryType').value;
  const entry = {
    id: id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
    title: document.querySelector('#title').value.trim(),
    entryType: type,
    year: document.querySelector('#year').value === '' ? null : Number(document.querySelector('#year').value),
    endYear: document.querySelector('#endYear').value ? Number(document.querySelector('#endYear').value) : null,
    location: document.querySelector('#location').value.trim(),
    birthLocation: document.querySelector('#birthLocation').value.trim(),
    placeOfRest: document.querySelector('#placeOfRest').value.trim(),
    placeId: type === 'event' ? document.querySelector('#eventPlace').value || null : null,
    birthPlaceId: type === 'person' ? document.querySelector('#birthPlace').value || null : null,
    restPlaceId: type === 'person' ? document.querySelector('#restPlace').value || null : null,
    category: document.querySelector('#category').value,
    description: document.querySelector('#description').value.trim(),
    tags,
    visitedFields: [...document.querySelectorAll('[data-visit]')].filter(box => box.checked && !box.closest('[hidden]')).map(box => box.dataset.visit)
  };

  try {
    await apiRequest('/api/events', { method: 'POST', body: JSON.stringify(entry) });
    rememberPassword();
    closeDialog();
    await loadRemoteEvents();
  } catch (error) {
    alert(error.message);
  }
});

elements.deleteButton.addEventListener('click', async () => {
  const id = document.querySelector('#eventId').value;
  if (!id) return;
  if (confirm('Delete this entry?')) {
    try {
      await apiRequest(`/api/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
      rememberPassword();
      closeDialog();
      await loadRemoteEvents();
    } catch (error) {
      alert(error.message);
    }
  }
});

elements.dialog.addEventListener('click', event => {
  if (event.target === elements.dialog) closeDialog();
});

const themeColorMeta = document.querySelector('meta[name="theme-color"]');
const colorPreference = window.matchMedia('(prefers-color-scheme: dark)');

function updateThemeColor() {
  if (themeColorMeta) themeColorMeta.content = colorPreference.matches ? '#1d1e1a' : '#f4f1ea';
}

updateThemeColor();
colorPreference.addEventListener?.('change', updateThemeColor);
window.addEventListener('scroll', updateHeaderCollapseState, { passive: true });
window.addEventListener('resize', () => {
  if (!window.matchMedia('(min-width: 701px)').matches) setHorizontalView(false);
  recalculateCollapseSupport();
  updateHeaderCollapseState();
}, { passive: true });
updateHeaderCollapseState();

async function apiRequest(url, options = {}) {
  if (!timelinePassword) {
    const password = window.prompt('Enter the timeline password');
    if (!password) throw new Error('Timeline password is required');
    timelinePassword = password;
  }

  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      'x-timeline-password': timelinePassword,
      'x-timeline-model': 'places-v1',
      'content-type': 'application/json'
    }
  });

  if (response.status === 401) {
    localStorage.removeItem('commonplace-timeline-password');
    const password = window.prompt('Password not accepted. Try again');
    if (!password) throw new Error('Unauthorized');
    timelinePassword = password;
    return apiRequest(url, options);
  }

  if (!response.ok) {
    let message = 'The timeline could not be updated';
    try { message = (await response.json()).error || message; } catch (_) {}
    throw new Error(message);
  }

  return response.json();
}

function rememberPassword() {
  localStorage.setItem('commonplace-timeline-password', timelinePassword);
}

async function loadRemoteEvents() {
  try {
    events = await apiRequest('/api/events');
    rememberPassword();
  } catch (error) {
    console.error(error);
  }
  render();
  recalculateCollapseSupport();
  updateHeaderCollapseState();
}

render();
recalculateCollapseSupport();
updateHeaderCollapseState();
loadRemoteEvents();
