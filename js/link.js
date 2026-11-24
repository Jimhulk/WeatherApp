// Shareable links: the chosen spot lives in the page address, e.g.
//   #lat=79.4000&lon=97.0000&z=10
// (+ &pick=<article>&kind=<what> for a "Surprise me" place), so a link or
// bookmark opens the same spot, at the same zoom, with the same detail. Only
// the spot is kept: units, theme and map layers stay out (no memory).
import { SURPRISE_KINDS, FALLBACK_PLACES } from './surprise.js';

const MIN_ZOOM = 2, MAX_ZOOM = 19;
const MAX_TITLE = 200;
// The kinds a surprise link may name: anything else is dropped, so a crafted
// link can't put arbitrary words in the "🎲 Surprise: … · a random …" note.
const KINDS = new Set([...SURPRISE_KINDS.map((k) => k[1]), ...FALLBACK_PLACES.map((p) => p[1])]);

// The address fragment for a spot: { lat, lon, zoom, surprise? }.
export function spotToHash({ lat, lon, zoom, surprise = null }) {
  const q = new URLSearchParams({ lat: lat.toFixed(4), lon: lon.toFixed(4), z: String(Math.round(zoom)) });
  if (surprise) { q.set('pick', surprise.title); q.set('kind', surprise.what); }
  return `#${q}`;
}

// The spot in an address fragment, or null if there is none or it is invalid.
// Longitude is wrapped into -180..180; the zoom is kept within the map's range.
export function hashToSpot(hash) {
  const q = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const num = (k) => (/^-?\d+(\.\d+)?$/.test(q.get(k) || '') ? Number(q.get(k)) : NaN);
  const lat = num('lat'), lon = num('lon'), z = num('z');
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90) return null;
  const spot = {
    lat,
    // (only wrapped when outside the range: the arithmetic would blur exact values)
    lon: lon >= -180 && lon < 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180,
    zoom: Number.isFinite(z) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z))) : 10,
    surprise: null,
  };
  const title = (q.get('pick') || '').trim();
  if (title && title.length <= MAX_TITLE && KINDS.has(q.get('kind'))) spot.surprise = { title, what: q.get('kind') };
  return spot;
}

// Put a spot in the address without adding a back-button step per click.
export function showInAddress(spot) {
  history.replaceState(null, '', spotToHash(spot));
}

// "Copy link": to the clipboard, with a moment's "copied" on the button; where
// the browser refuses clipboard access, the link is shown, selected, to copy
// by hand.
const COPIED_MS = 2000;
let restoreTimer = null;
export async function copyLink(button) {
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    const label = button.dataset.label || button.textContent;
    button.dataset.label = label;
    button.textContent = '✓ Link copied';
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => { button.textContent = label; }, COPIED_MS);
  } catch (_) {
    const place = button.closest('.place');
    let field = place.querySelector('.share-field');
    if (!field) {
      field = document.createElement('input');
      field.className = 'share-field';
      field.readOnly = true;
      field.setAttribute('aria-label', 'Link to this spot');
      place.appendChild(field);
    }
    field.value = url;
    field.focus();
    field.select();
  }
}
