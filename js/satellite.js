// Satellite view: Esri World Imagery with Esri's place-name labels on top, in
// place of the street map. Both are free to use with the credit shown on the
// map (no key).
//
// Esri's close-up imagery stops at different zooms in different places
// (cities to 19+, most land to 17, ice sheets and open ocean to 13); past that
// it serves a grey "Map data not yet available" picture with an OK status. So
// each tile first asks Esri's availability index ("tilemap") whether it
// exists, and where it doesn't, shows the nearest lower zoom that does,
// enlarged and cropped: softer, but a real picture instead of a grey box.
/* global L */
import { map, streetLayer } from './map.js';
import { fetchRetry } from './net.js';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const IMAGERY = `${ESRI}/World_Imagery/MapServer`;
const LABELS = `${ESRI}/Reference/World_Boundaries_and_Places/MapServer`;

// ---------- Which tiles exist ----------

// The index answers for a block of tiles at once; blocks are cached, so
// neighbouring tiles (and the enlargement steps they share) cost one request.
const BLOCK = 8;
const MAX_CACHED_BLOCKS = 2000;
const blocks = new Map(); // "z/top/left" -> Promise<{ top, left, width, data } | null>

async function fetchBlock(z, top, left) {
  const size = 2 ** z;
  const width = Math.min(BLOCK, size - left), height = Math.min(BLOCK, size - top);
  const res = await fetchRetry(`${IMAGERY}/tilemap/${z}/${top}/${left}/${width}/${height}?f=json`, { timeoutMs: 8000 });
  if (!res.ok) return null;
  const j = await res.json();
  const loc = j.location;
  return j.valid && loc && Array.isArray(j.data) ? { top: loc.top, left: loc.left, width: loc.width, height: loc.height, data: j.data } : null;
}

// true / false, or null when the index can't say (then the tile is just tried).
async function tileExists(z, y, x) {
  const top = Math.floor(y / BLOCK) * BLOCK, left = Math.floor(x / BLOCK) * BLOCK;
  const key = `${z}/${top}/${left}`;
  if (!blocks.has(key)) {
    if (blocks.size >= MAX_CACHED_BLOCKS) blocks.clear();
    blocks.set(key, fetchBlock(z, top, left).catch(() => null));
  }
  const b = await blocks.get(key);
  if (!b || y < b.top || y >= b.top + b.height || x < b.left || x >= b.left + b.width) return null;
  return b.data[(y - b.top) * b.width + (x - b.left)] === 1;
}

// How many zoom levels to step back from a tile to reach existing imagery
// (0 = the tile itself). Imagery exists everywhere at the coarsest levels.
async function levelsBack(z, y, x) {
  for (let k = 0; k < z; k++) {
    if ((await tileExists(z - k, y >> k, x >> k)) !== false) return k;
  }
  return z;
}

// The tile `k` levels up that covers tile (z, y, x), and how to crop it:
// it is drawn `2^k` times larger and shifted so the right part shows.
export function ancestorCrop(z, y, x, k, tileSize = 256) {
  const f = 2 ** k;
  return {
    z: z - k, y: y >> k, x: x >> k,
    size: tileSize * f,
    offsetX: -(x - ((x >> k) << k)) * tileSize,
    offsetY: -(y - ((y >> k) << k)) * tileSize,
  };
}

// ---------- The layers ----------

const SatelliteLayer = L.GridLayer.extend({
  // Each tile is a <div> showing its picture as a background, so an enlarged
  // ancestor tile can be cropped with background-size/position.
  createTile(coords, done) {
    const tile = document.createElement('div');
    const size = this.getTileSize();
    levelsBack(coords.z, coords.y, coords.x).then((k) => {
      const c = ancestorCrop(coords.z, coords.y, coords.x, k, size.x);
      const url = `${IMAGERY}/tile/${c.z}/${c.y}/${c.x}`;
      const img = new Image();
      img.onload = () => {
        tile.style.backgroundImage = `url("${url}")`;
        tile.style.backgroundSize = `${c.size}px ${c.size}px`;
        tile.style.backgroundPosition = `${c.offsetX}px ${c.offsetY}px`;
        tile.style.backgroundRepeat = 'no-repeat';
        tile.dataset.level = String(c.z); // for the tests: which zoom is shown
        done(null, tile);
      };
      img.onerror = () => done(new Error(`satellite tile ${c.z}/${c.y}/${c.x} failed`), tile);
      img.src = url;
    });
    return tile;
  },
});

export const satelliteLayer = new SatelliteLayer({
  maxZoom: 19,
  attribution: 'Imagery: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
});

// Labels sit above the night shade and the radar so they stay readable, and
// let clicks through to the map.
map.createPane('labels');
map.getPane('labels').style.zIndex = 450;
map.getPane('labels').style.pointerEvents = 'none';
export const labelsLayer = L.tileLayer(`${LABELS}/tile/{z}/{y}/{x}`, {
  pane: 'labels',
  maxZoom: 19,
  attribution: 'Labels: Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
});

export function setSatellite(on) {
  if (on) {
    streetLayer.remove();
    satelliteLayer.addTo(map);
    labelsLayer.addTo(map);
  } else {
    satelliteLayer.remove();
    labelsLayer.remove();
    streetLayer.addTo(map);
  }
}
