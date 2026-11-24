// "Surprise me": jump to a random real place that has a Wikipedia article
// (an island, a volcano, a glacier, an ancient site, a village...) anywhere on
// Earth. A random point on the globe is ocean ~70% of the time; a random
// article is always somewhere worth seeing, and "About this place" has
// something to show. Wikipedia's search returns random articles that use a
// given infobox, with their coordinates, in one request.
/* global L */
import { map } from './map.js';
import { wikiApi } from './wiki.js';

// [infobox, what it is (shown in the panel), map zoom to show it at, weight]
export const SURPRISE_KINDS = [
  ['Infobox settlement', 'populated place', 12, 4], // towns, villages, cities, districts
  ['Infobox island', 'island', 10, 3],
  ['Infobox mountain', 'mountain', 11, 3], // volcanoes use this infobox too
  ['Infobox lake', 'lake', 11, 1],
  ['Infobox body of water', 'body of water', 9, 1],
  ['Infobox protected area', 'protected area', 9, 2],
  ['Infobox glacier', 'glacier', 11, 1],
  ['Infobox desert', 'desert', 6, 1],
  ['Infobox waterfall', 'waterfall', 13, 1],
  ['Infobox ancient site', 'ancient site', 15, 2],
  ['Infobox cave', 'cave', 13, 1],
  ['Infobox valley', 'valley', 10, 1],
  ['Infobox lighthouse', 'lighthouse', 14, 1],
];

// A kind, weighted; `rand` in [0, 1) (Math.random, or fixed in tests).
export function pickKind(rand = Math.random()) {
  const total = SURPRISE_KINDS.reduce((s, k) => s + k[3], 0);
  let r = rand * total;
  for (const kind of SURPRISE_KINDS) {
    r -= kind[3];
    if (r < 0) return kind;
  }
  return SURPRISE_KINDS[SURPRISE_KINDS.length - 1];
}

// Used when Wikipedia can't be reached, so the button always does something.
export const FALLBACK_PLACES = [
  ['Mount Everest', 'mountain', 27.9881, 86.925, 11],
  ['Uluru', 'rock formation', -25.3444, 131.0369, 12],
  ['Iguazu Falls', 'waterfall', -25.6953, -54.4367, 13],
  ['Machu Picchu', 'ancient site', -13.1631, -72.545, 15],
  ['Lake Baikal', 'lake', 53.5, 108.0, 7],
  ['Santorini', 'island', 36.4166, 25.4316, 11],
  ['Easter Island', 'island', -27.1127, -109.3497, 11],
  ['Perito Moreno Glacier', 'glacier', -50.4967, -73.1377, 11],
  ['Longyearbyen', 'town or village', 78.2232, 15.6267, 12],
  ['Edinburgh of the Seven Seas', 'town or village', -37.0675, -12.3105, 13],
  ['Grand Canyon', 'canyon', 36.1069, -112.1129, 11],
  ['Erg Chebbi', 'desert', 31.15, -3.9667, 10],
];

// Web maps (Web Mercator) end at ~85° north and south.
const MAX_MAP_LAT = 85;
const MAX_TRIES = 3;

// { title, what, lat, lon, zoom } of a random place, or one from the
// fallback list (`fallback: true`) when Wikipedia doesn't answer.
export async function findSurprise(rand = Math.random) {
  for (let i = 0; i < MAX_TRIES; i++) {
    const [infobox, what, zoom] = pickKind(rand());
    const j = await wikiApi('en', {
      action: 'query', generator: 'search', gsrsearch: `hastemplate:"${infobox}"`, gsrsort: 'random',
      gsrlimit: '5', gsrnamespace: '0', prop: 'coordinates', coprimary: 'primary',
    }, { timeoutMs: 10000 }).catch(() => null);
    // Some articles have no coordinates (or only off-map ones): skip those.
    const page = (j?.query?.pages || []).find((p) => {
      const c = p.coordinates?.[0];
      return c && Math.abs(c.lat) <= MAX_MAP_LAT && Math.abs(c.lon) <= 180;
    });
    if (page) return { title: page.title, what, lat: page.coordinates[0].lat, lon: page.coordinates[0].lon, zoom };
  }
  const [title, what, lat, lon, zoom] = FALLBACK_PLACES[Math.floor(rand() * FALLBACK_PLACES.length)];
  return { title, what, lat, lon, zoom, fallback: true };
}

// Show a place: fly there (or jump, for people who prefer less motion).
export function showOnMap(lat, lon, zoom) {
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (calm) map.setView([lat, lon], zoom, { animate: false });
  else map.flyTo([lat, lon], zoom, { duration: 1.6 });
}

// The button (top left, under the zoom buttons). `onClick` does the work and
// returns a promise; the button waits for it, so it can't be pressed twice.
const SurpriseButton = L.Control.extend({
  options: { position: 'topleft' },
  onAdd() {
    const el = L.DomUtil.create('div', 'map-toggles');
    el.innerHTML = '<button type="button" class="surprise-btn" title="Go to a random interesting place on Earth">🎲 Surprise me</button>';
    L.DomEvent.disableClickPropagation(el);
    const btn = el.querySelector('button');
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '🎲 Finding a place…';
      try {
        await this.options.onClick();
      } finally {
        btn.disabled = false;
        btn.textContent = '🎲 Surprise me';
      }
    });
    return el;
  },
});
export function addSurpriseButton(onClick) {
  return new SurpriseButton({ onClick }).addTo(map).getContainer().querySelector('button');
}
