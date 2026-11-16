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

// Nominatim's usage policy allows at most 1 request per second; queue calls.
let nextNominatimAt = 0;
export async function nominatimReverse(lat, lon, zoom, signal) {
  const wait = Math.max(0, nextNominatimAt - Date.now());
  nextNominatimAt = Date.now() + wait + 1100;
  if (wait) {
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, wait);
      signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
    });
  }
  const params = new URLSearchParams({
    format: 'jsonv2', lat, lon, zoom: String(zoom), extratags: '1', namedetails: '1', 'accept-language': 'en',
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, { signal });
  if (!res.ok) return null;
  const j = await res.json();
  return j.error || !j.address ? null : j;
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
      subName: primary, // the clicked part's name ("Mirabad District"), or null if meaningless
      zoom,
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
