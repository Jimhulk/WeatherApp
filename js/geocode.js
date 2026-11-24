// Place names for a clicked point (reverse geocoding with Nominatim).
import { normName, sameOrContains } from './util.js';

// Lookup detail follows the map: zoomed in you're pointing at a village or
// neighbourhood, zoomed out at a city or area.
const DETAIL_MAP_ZOOM = 11;   // map zoom from which clicks resolve to villages
export const lookupZoomFor = (mapZoom) => (mapZoom >= DETAIL_MAP_ZOOM ? 14 : 10);

// Result types that are actual places (vs. a road, farm, building, ...).
const PLACE_TYPES = new Set([
  'city', 'town', 'village', 'hamlet', 'isolated_dwelling', 'suburb', 'neighbourhood', 'quarter',
  'city_district', 'borough', 'municipality', 'island', 'islet', 'locality', 'county', 'district',
  'subdistrict', 'state_district', 'region', 'province', 'archipelago',
]);
// Large areas: only used as a last resort ("showing the region"), after nearby articles.
const COARSE_TYPES = new Set(['state', 'territory', 'country']);
// Parts of a city or town (only treated as such when the address names that city).
const SUBDIVISION_TYPES = new Set([
  'suburb', 'quarter', 'neighbourhood', 'city_district', 'district', 'borough', 'subdistrict', 'city_block',
]);

// Address parts (and place types) that mean the spot is in a settlement.
export const SETTLEMENT_KEYS = [
  'city', 'town', 'village', 'hamlet', 'isolated_dwelling', 'suburb', 'neighbourhood', 'quarter', 'city_district', 'borough',
];

// Larger side of a Nominatim bounding box ([south, north, west, east]) in km;
// 0 when there is none. Big cities measure 40–80 km.
const MAX_SETTLEMENT_KM = 150;
export function extentKm(bbox) {
  const [s, n, w, e] = (bbox || []).map(Number);
  if (![s, n, w, e].every(Number.isFinite)) return 0;
  const ns = (n - s) * 111.3;
  const ew = (e - w) * 111.3 * Math.cos((((s + n) / 2) * Math.PI) / 180);
  return Math.max(ns, ew);
}

// Nominatim's usage policy allows at most 1 request per second; queue calls.
let nextNominatimAt = 0;
const NOMINATIM_BACKOFF_MS = 5000;

// When the service says "too many requests" (429, or its own 629 block), stop
// asking it for a while instead of retrying: requests during a block only
// prolong it. The pause doubles while blocks continue (1, 2, 4, then at most
// 5 minutes) and the escalation resets after a successful answer. Meanwhile
// every lookup fails at once with MapServiceBusy (callers show less).
export const nominatimPause = { until: 0, ms: 0 };
const PAUSE_FIRST_MS = 60 * 1000, PAUSE_MAX_MS = 5 * 60 * 1000;
export const mapServiceBusy = () => Date.now() < nominatimPause.until;
class MapServiceBusy extends Error {
  constructor() {
    super('The map service is busy (too many requests)');
    this.name = 'MapServiceBusy';
  }
}
function pauseNominatim() {
  nominatimPause.ms = Math.min(PAUSE_MAX_MS, nominatimPause.ms ? nominatimPause.ms * 2 : PAUSE_FIRST_MS);
  nominatimPause.until = Date.now() + nominatimPause.ms;
  return new MapServiceBusy();
}

// A server error or a network blip is retried once, so a hiccup doesn't look
// like "nothing here".
async function nominatim(endpoint, params, signal, retry = true) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (mapServiceBusy()) throw new MapServiceBusy();
  const wait = Math.max(0, nextNominatimAt - Date.now());
  nextNominatimAt = Date.now() + wait + 1100;
  if (wait) {
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, wait);
      signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
    });
    if (mapServiceBusy()) throw new MapServiceBusy(); // a block began while this one waited
  }
  const q = new URLSearchParams({ format: 'jsonv2', extratags: '1', namedetails: '1', 'accept-language': 'en', ...params });
  let res;
  try {
    res = await fetch(`https://nominatim.openstreetmap.org/${endpoint}?${q}`, { signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    // In a browser a "too many requests" answer arrives without CORS headers,
    // so it looks exactly like a network blip: retry once after a few seconds;
    // a second failure is treated as a block.
    if (!retry) throw pauseNominatim();
    nextNominatimAt = Math.max(nextNominatimAt, Date.now() + NOMINATIM_BACKOFF_MS);
    return nominatim(endpoint, params, signal, false);
  }
  if (res.status === 429 || res.status === 629) throw pauseNominatim();
  if (res.status >= 500 && retry) return nominatim(endpoint, params, signal, false);
  if (res.ok) nominatimPause.ms = 0; // answering again: the next block starts at 1 minute
  return res.ok ? res.json() : null;
}

export async function nominatimReverse(lat, lon, zoom, signal) {
  const j = await nominatim('reverse', { lat, lon, zoom: String(zoom) }, signal);
  return !j || j.error || !j.address ? null : j;
}

// The natural feature at a spot (lake, glacier, bay, river...) with its outline,
// simplified to ~200 m — plenty to tell whether a click is inside it.
export async function nominatimNatural(lat, lon, signal) {
  const j = await nominatim('reverse', {
    lat, lon, zoom: '14', layer: 'natural', polygon_geojson: '1', polygon_threshold: '0.002',
  }, signal);
  return !j || j.error ? null : j;
}

// Outlines of map objects by id ("R3542196" = a relation, "W…" a way), up to
// 50 per call, simplified to `simplifyDeg` (0.01° ≈ 1 km: fine for big islands,
// too coarse for a 300 m islet).
export async function nominatimOutlines(osmIds, signal, simplifyDeg = 0.01) {
  if (!osmIds.length) return [];
  const j = await nominatim('lookup', {
    osm_ids: osmIds.join(','), polygon_geojson: '1', polygon_threshold: String(simplifyDeg),
  }, signal);
  return Array.isArray(j) ? j : [];
}

// Map objects of one category ("island") whose centre lies in a box around a
// point. Category searches return no outlines, only bounding boxes.
export async function nominatimNearby(category, lat, lon, halfKm, signal) {
  const dLat = halfKm / 111.3;
  const dLon = halfKm / (111.3 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  const clampLon = (x) => Math.max(-180, Math.min(180, x));
  const viewbox = [clampLon(lon - dLon), Math.min(90, lat + dLat), clampLon(lon + dLon), Math.max(-90, lat - dLat)].join(',');
  const j = await nominatim('search', { q: category, viewbox, bounded: '1', limit: '50' }, signal);
  return Array.isArray(j) ? j : [];
}

// The Wikidata / Wikipedia tags of a Nominatim result, if it is a real place.
export function placeTags(j) {
  if (!j || !(PLACE_TYPES.has(j.addresstype) || COARSE_TYPES.has(j.addresstype))) return null;
  const et = j.extratags || {};
  const nd = j.namedetails || {};
  const tag = /^([a-z][a-z0-9-]*):(.+)$/.exec(et.wikipedia || '');
  return {
    type: j.addresstype, // e.g. 'village', 'state', 'country'
    coarse: COARSE_TYPES.has(j.addresstype),
    name: nd['name:en'] || j.name,
    names: [j.name, nd['name:en'], nd.name].filter(Boolean),
    // every name variant the map has (all languages, old/alt names), for sanity checks
    allNames: [j.name, ...Object.values(nd)].filter(Boolean),
    qid: /^Q\d+$/.test(et.wikidata || '') ? et.wikidata : null,
    wikiLang: tag ? tag[1] : null,
    wikiTitle: tag ? tag[2] : null,
  };
}

// First-level region; some countries use territories (Australia, Canada, India).
const stateOf = (a) => a.state || a.territory || a.province || a.region;

export async function fetchPlace(lat, lon, zoom, signal) {
  try {
    const j = await nominatimReverse(lat, lon, zoom, signal);
    if (!j) return null;
    const a = j.address;
    const place = placeTags(j);
    const settlement = a.hamlet || a.village || a.town || a.city || a.suburb || a.neighbourhood || a.municipality || a.county;
    // Number-only names are map-data artefacts (a Moscow neighbourhood named "18").
    const meaningful = (s) => (s && !/^\d+$/.test(String(s).trim()) ? s : null);
    const primary = meaningful(place ? place.name : settlement);
    // Add the containing town/city when it says something new
    // ("Kolonaki, Athens", but not "Achladokampos, Municipal Unit of Achladokampos").
    const parent = a.city || a.town;
    const showParent = !!parent && (!primary || (!sameOrContains(parent, primary) && !sameOrContains(primary, parent)));
    // Drop repeats, e.g. "Cairo, Cairo, Egypt" (city and governorate share a name).
    const parts = [];
    for (const p of [primary, showParent ? parent : null, stateOf(a), a.country]) {
      if (p && !parts.some((q) => normName(q) === normName(p))) parts.push(p);
    }
    return {
      label: parts.join(', ') || j.display_name || null,
      // Containing town/city names, tried before the coarser area lookup
      // (e.g. "Longyearbyen" for a click on one of its neighbourhoods).
      parentNames: showParent ? [parent] : [],
      // The click resolved to a part of a city (e.g. Mirabad District of
      // Tashkent): "About this place" then shows the city first.
      // Also when the click hit a street / industrial area inside a city (no
      // named place), but never inside a village, hamlet or small town.
      inCity: !!(showParent && (place
        ? SUBDIVISION_TYPES.has(j.addresstype)
        : !a.village && !a.hamlet && !a.town && !!a.city)),
      // In a town, village, ... (vs. open country, a district, the sea): natural
      // features (islands, deserts) are only looked up outside settlements.
      // Some desert and tundra municipalities carry their village's name but
      // span hundreds of km (Tazrouk, Algeria: 360 × 460 km); those are open country.
      inSettlement: SETTLEMENT_KEYS.some((k) => a[k]) && extentKm(j.boundingbox) <= MAX_SETTLEMENT_KM,
      subName: primary, // the clicked part's name ("Mirabad District"), or null if meaningless
      zoom,
      at: [Number(j.lat), Number(j.lon)], // where the matched map object (village, road...) is
      // ...and whether it is just a point (a village's centre), rather than an
      // area or road that reaches the click
      atPoint: j.osm_type === 'node',
      place, // tags of the exact place, or null if the click resolved to e.g. a road
      // Names of the spot itself (not its parent city), for matching nearby articles.
      names: (place ? place.names : [settlement]).filter(Boolean),
      region: [stateOf(a), a.country].filter(Boolean).join(', '),
      stateName: stateOf(a) || '',
      country: a.country || '',
      cc: (a.country_code || '').toLowerCase(),
    };
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    return null; // place name is optional — weather still shows
  }
}
