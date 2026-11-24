// Daily clouds: NASA's true-colour photo of the whole Earth for one day
// (VIIRS on NOAA-20, via NASA EOSDIS GIBS; free, no key). Each place is
// photographed about once a day around local midday, so this shows that day's
// real clouds, snow, smoke and dust, not live weather. A date bar steps
// through the last days.
//
// Where the satellite saw nothing (polar night, gaps between its passes) the
// image is plain black; those pixels are made transparent so the map shows
// through instead of a black blot. Tiles exist up to zoom 9; closer in, the
// zoom-9 tile is enlarged (like the satellite view's fallback).
/* global L */
import { map } from './map.js';
import { ancestorCrop } from './satellite.js';

const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default';
const MAX_NATIVE_ZOOM = 9;
const DAYS = 10; // how far back the date bar goes

// ---------- Dates ----------

// The last DAYS dates (UTC, 'YYYY-MM-DD'), oldest first. NASA's daily images
// are per UTC day; today's fills in as the satellite passes over.
export function cloudDates(now = new Date()) {
  const out = [];
  for (let k = DAYS - 1; k >= 0; k--) out.push(new Date(now.getTime() - k * 86400000).toISOString().slice(0, 10));
  return out;
}

// '2026-11-23' -> 'Mon, Nov 23'
export const dayLabel = (date) => new Date(`${date}T12:00:00Z`)
  .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

// ---------- "No data" black -> transparent ----------

// Measured on real tiles: "no data" is brightness 0-4; real pixels, even dark
// ocean, are almost all 13+. Pixels in between fade, so the edges of the black
// areas don't leave a dark rim.
const NO_DATA_MAX = 4, OPAQUE_FROM = 13;
export function clearNoData(px) { // RGBA bytes, changed in place
  for (let i = 0; i < px.length; i += 4) {
    const m = Math.max(px[i], px[i + 1], px[i + 2]);
    if (m <= NO_DATA_MAX) px[i + 3] = 0;
    else if (m < OPAQUE_FROM) px[i + 3] = Math.round((255 * (m - NO_DATA_MAX)) / (OPAQUE_FROM - NO_DATA_MAX));
  }
  return px;
}

// ---------- The layer ----------

const cloudsState = { date: null };

const CloudsLayer = L.GridLayer.extend({
  createTile(coords, done) {
    const size = this.getTileSize();
    const tile = document.createElement('canvas');
    tile.width = size.x;
    tile.height = size.y;
    const k = Math.max(0, coords.z - MAX_NATIVE_ZOOM);
    const c = ancestorCrop(coords.z, coords.y, coords.x, k, size.x);
    const img = new Image();
    img.crossOrigin = 'anonymous'; // needed to read the pixels (NASA allows it)
    img.onload = () => {
      const g = tile.getContext('2d');
      const f = 2 ** k; // draw the part of the (possibly enlarged) tile that is this one
      g.drawImage(img, -c.offsetX / f, -c.offsetY / f, size.x / f, size.y / f, 0, 0, size.x, size.y);
      const pixels = g.getImageData(0, 0, size.x, size.y);
      clearNoData(pixels.data);
      g.putImageData(pixels, 0, 0);
      tile.dataset.level = String(c.z); // for the tests: which zoom is shown
      done(null, tile);
    };
    // Not there (yet): today's image fills in during the day. Leave it empty.
    img.onerror = () => done(null, tile);
    img.src = `${GIBS}/${cloudsState.date}/GoogleMapsCompatible_Level9/${c.z}/${c.y}/${c.x}.jpg`;
    return tile;
  },
});

// Zoomed in past the photo's real detail (zoom 9) it is only an enlarged blur
// over the map, so it fades: a light veil of that day's clouds, with the
// streets showing through.
export const cloudOpacity = (zoom) => (zoom <= 8 ? 1 : zoom >= 12 ? 0.35 : 1 - (zoom - 8) * 0.1625);

// Clouds sit above the map (and satellite imagery), below the night shade,
// radar and labels; they let clicks through to the map.
map.createPane('clouds');
map.getPane('clouds').style.zIndex = 230;
map.getPane('clouds').style.pointerEvents = 'none';
export const cloudsLayer = new CloudsLayer({
  pane: 'clouds',
  maxZoom: 19,
  attribution: 'Clouds: NASA EOSDIS GIBS (VIIRS NOAA-20)',
});
const fadeWithZoom = () => cloudsLayer.setOpacity(cloudOpacity(map.getZoom()));
cloudsLayer.on('add', fadeWithZoom);
map.on('zoomend', fadeWithZoom);

// ---------- The date bar ----------

const CloudsBar = L.Control.extend({
  options: { position: 'bottomleft' },
  onAdd() {
    const el = L.DomUtil.create('div', 'map-bar clouds-bar');
    el.hidden = true;
    el.innerHTML = `
      <button type="button" class="map-bar-btn" data-step="-1" aria-label="The day before">◀</button>
      <div>
        <div class="clouds-date"></div>
        <div class="map-bar-note">NASA daily satellite photo, taken around midday local time; dark at night.</div>
      </div>
      <button type="button" class="map-bar-btn" data-step="1" aria-label="The day after">▶</button>`;
    L.DomEvent.disableClickPropagation(el);
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-step]');
      if (btn && !btn.disabled) showDate(stepDate(Number(btn.dataset.step)));
    });
    return el;
  },
});
export const cloudsBar = new CloudsBar().addTo(map).getContainer();

function stepDate(step) {
  const dates = cloudDates();
  const i = Math.min(dates.length - 1, Math.max(0, dates.indexOf(cloudsState.date) + step));
  return dates[i];
}

function showDate(date) {
  const dates = cloudDates();
  cloudsState.date = date;
  cloudsBar.querySelector('.clouds-date').textContent = `☁️ ${dayLabel(date)}${date === dates[dates.length - 1] ? ' (today, filling in)' : ''}`;
  cloudsBar.querySelector('[data-step="-1"]').disabled = date === dates[0];
  cloudsBar.querySelector('[data-step="1"]').disabled = date === dates[dates.length - 1];
  if (map.hasLayer(cloudsLayer)) cloudsLayer.redraw();
}

// Turned on: yesterday, the latest complete day. No memory between visits.
export function setClouds(on) {
  if (on) {
    const dates = cloudDates();
    showDate(dates[dates.length - 2]);
    cloudsBar.hidden = false;
    cloudsLayer.addTo(map);
  } else {
    cloudsBar.hidden = true;
    cloudsLayer.remove();
  }
}

export const cloudsDate = () => cloudsState.date; // for the tests
