// "Videos of <place>": links that open a YouTube search for walking tours and
// drives filmed there, to see what it's like on the ground (the idea behind
// WindowSwap and Drive & Listen). Only links: nothing is embedded and no
// YouTube code or key is involved until the user clicks.
import { SETTLEMENT_KEYS } from './geocode.js';
import { normName } from './util.js';

// The name people film and search for, plus the country to make the search
// unambiguous (Athens, Greece vs. Athens, Georgia) - or null where videos make
// no sense (the open sea, no name at all).
//  1. a "Surprise me" place: its own title, without "(…)" disambiguation
//  2. inside a city: the city ("Athens", not the district clicked)
//  3. a lake or river known enough to have an article (Lake Geneva: lakeside
//     walks and drives), not a small one (Tikopia's crater lake -> Tikopia)
//  4. the town / village itself (English where the map has it)
//  5. a land feature (an island rather than its district)
//  6. the place the address names, else the first part of the heading
// Seas, bays and straits outside a town get none.
const INLAND_WATER = /^(lake|reservoir|river|lagoon|water)$/; // "water": a lake the map tags generically
export function videoPlace(state) {
  const { geo, feature, surprise } = state;
  const inlandWater = feature?.water && INLAND_WATER.test(feature.type || '');
  if (feature?.water && !inlandWater && !geo?.inSettlement && !surprise) return null;
  const place = geo?.place && !geo.place.coarse ? geo.place : null;
  let name = surprise?.title.replace(/\s*\([^)]*\)\s*$/, '');
  if (!name && geo?.inCity) name = geo.parentNames?.[0];
  if (!name && inlandWater && feature.qid) name = feature.name;
  if (!name && SETTLEMENT_KEYS.includes(place?.type)) name = place.name;
  if (!name && feature && !feature.water) name = feature.name;
  if (!name) name = place?.name || (state.place || '').split(',')[0].trim();
  if (!name) return null;
  const country = geo?.country || '';
  return country && !normName(name).includes(normName(country)) ? `${name}, ${country}` : name;
}

const search = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;

// { place, walk, drive } (YouTube search URLs), or null.
export function videoSearch(state) {
  const place = videoPlace(state);
  if (!place) return null;
  const q = place.replace(/,/g, '');
  return { place, walk: search(`${q} 4K walking tour`), drive: search(`${q} 4K drive`) };
}
