// Map layers: day/night shading and the rain radar; the map's buttons for all
// layers (incl. satellite.js and clouds.js); and keeping the bottom-left bars
// clear of the map credits.
/* global L */
import { map } from './map.js';
import { setSatellite } from './satellite.js';
import { setClouds } from './clouds.js';

// Panes keep the stacking order: map tiles < night shade < radar < markers.
// Neither pane takes mouse events, so map clicks pass straight through.
for (const [name, z] of [['night', 250], ['radar', 350]]) {
  map.createPane(name);
  map.getPane(name).style.zIndex = z;
  map.getPane(name).style.pointerEvents = 'none';
}

// ---------- Day / night ----------
// The line where the sun is on the horizon, from the standard solar-position
// formulas (same approach as the Leaflet.Terminator plugin).
const RAD = Math.PI / 180;
export function nightPolygon(date = new Date()) {
  const jd = date.valueOf() / 86400000 + 2440587.5;  // Julian day
  const n = jd - 2451545.0;                           // days since J2000
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const L0 = (280.460 + 0.9856474 * n) % 360;         // sun's mean longitude
  const g = (357.528 + 0.9856003 * n) % 360;          // mean anomaly
  const lambda = L0 + 1.915 * Math.sin(g * RAD) + 0.02 * Math.sin(2 * g * RAD); // ecliptic longitude
  const T = n / 36525;
  const eps = 23.43929111 - T * (46.836769 / 3600 - T * (0.0001831 / 3600 + T * (0.0020034 / 3600))); // obliquity
  let alpha = Math.atan(Math.cos(eps * RAD) * Math.tan(lambda * RAD)) / RAD;  // right ascension
  alpha += Math.floor(lambda / 90) * 90 - Math.floor(alpha / 90) * 90;
  const delta = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD; // declination

  const pts = [];
  for (let lng = -360; lng <= 360; lng += 0.5) {      // two world widths, for panning
    const ha = (gmst + lng / 15) * 15 - alpha;        // hour angle
    pts.push([Math.atan(-Math.cos(ha * RAD) / Math.tan(delta * RAD)) / RAD, lng]);
  }
  // Close the shape over the pole that is in darkness.
  const pole = delta < 0 ? 90 : -90;
  return [[pole, -360], ...pts, [pole, 360]];
}

const nightLayer = L.polygon(nightPolygon(), {
  pane: 'night', interactive: false, stroke: false, fillColor: '#0b1a3a', fillOpacity: 0.28,
});
let nightTimer = null;
export function setNight(on) {
  clearInterval(nightTimer);
  if (on) {
    nightLayer.setLatLngs(nightPolygon()).addTo(map);
    nightTimer = setInterval(() => nightLayer.setLatLngs(nightPolygon()), 60 * 1000);
  } else {
    nightLayer.remove();
  }
}

// ---------- Rain radar ----------
// From RainViewer (free, no key): the past ~2 hours in 10-minute frames. Their
// tiles only exist up to zoom 7 (beyond that they serve a "Zoom Level Not
// Supported" image), so Leaflet enlarges the zoom-7 tiles.
export const radar = { on: false, host: '', frames: [], layers: [], index: 0, playTimer: null, refreshTimer: null };

function radarTileLayer(frame) {
  return L.tileLayer(`${radar.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`, {
    pane: 'radar', opacity: 0, maxNativeZoom: 7, maxZoom: 19, tileSize: 256,
    attribution: 'Radar &copy; <a href="https://www.rainviewer.com/">RainViewer</a>',
  });
}

function showRadarFrame(i) {
  radar.index = i;
  if (!radar.layers[i]) radar.layers[i] = radarTileLayer(radar.frames[i]).addTo(map);
  radar.layers.forEach((layer, k) => layer && layer.setOpacity(k === i ? 0.7 : 0));
  const mins = Math.max(0, Math.round((Date.now() / 1000 - radar.frames[i].time) / 60));
  const clock = new Date(radar.frames[i].time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  radarBar.querySelector('.radar-time').textContent = `${clock} · ${mins < 1 ? 'just now' : `${mins} min ago`}`;
}

function clearRadarLayers() {
  radar.layers.forEach((layer) => layer && layer.remove());
  radar.layers = [];
}

async function loadRadarFrames() {
  const res = await fetch('https://api.rainviewer.com/public/weather-maps.json');
  if (!res.ok) throw new Error(`RainViewer returned ${res.status}`);
  const d = await res.json();
  const frames = d.radar?.past || [];
  if (!d.host || !frames.length) throw new Error('no radar frames available');
  stopRadarPlay();
  clearRadarLayers();
  radar.host = d.host;
  radar.frames = frames;
  if (radar.on) showRadarFrame(frames.length - 1); // latest frame
}

function stopRadarPlay() {
  clearTimeout(radar.playTimer);
  radar.playTimer = null;
  radarBar.querySelector('.radar-play').textContent = '▶';
  radarBar.querySelector('.radar-play').setAttribute('aria-label', 'Play the past 2 hours');
}

function playRadar() {
  const btn = radarBar.querySelector('.radar-play');
  btn.textContent = '⏸';
  btn.setAttribute('aria-label', 'Pause');
  // Preload every frame (invisible) so the animation doesn't flicker.
  radar.frames.forEach((f, k) => { if (!radar.layers[k]) radar.layers[k] = radarTileLayer(f).addTo(map); });
  let i = 0;
  const step = () => {
    showRadarFrame(i);
    const last = i === radar.frames.length - 1;
    i = last ? 0 : i + 1;
    radar.playTimer = setTimeout(step, last ? 1500 : 500); // pause on the newest frame
  };
  step();
}

export async function setRadar(on) {
  radar.on = on;
  clearInterval(radar.refreshTimer);
  if (!on) {
    stopRadarPlay();
    clearRadarLayers();
    radarBar.hidden = true;
    return;
  }
  radarBar.hidden = false;
  radarBar.querySelector('.radar-time').textContent = 'Loading radar…';
  try {
    await loadRadarFrames();
    // New frames arrive every 10 minutes.
    radar.refreshTimer = setInterval(() => loadRadarFrames().catch(() => {}), 10 * 60 * 1000);
  } catch (err) {
    radarBar.querySelector('.radar-time').textContent = `Radar unavailable (${err.message})`;
  }
}

// ---------- Controls ----------
// The layer toggles (top right) and the radar bar (bottom left). No memory:
// every visit starts on the street map with day/night shading.
const LayerToggles = L.Control.extend({
  options: { position: 'topright' },
  onAdd() {
    const el = L.DomUtil.create('div', 'map-toggles');
    el.innerHTML = `
      <button type="button" data-layer="night" aria-pressed="true" title="Shade the half of the Earth where it is night">🌗 Day / night</button>
      <button type="button" data-layer="radar" aria-pressed="false" title="Rain radar for the past 2 hours">🌧️ Rain radar</button>
      <button type="button" data-layer="satellite" aria-pressed="false" title="Satellite imagery with place names">🛰️ Satellite</button>
      <button type="button" data-layer="clouds" aria-pressed="false" title="NASA's daily satellite photo: real clouds, day by day">☁️ Clouds</button>`;
    L.DomEvent.disableClickPropagation(el);
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-layer]');
      if (!btn) return;
      const on = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(on));
      if (btn.dataset.layer === 'night') setNight(on);
      else if (btn.dataset.layer === 'satellite') setSatellite(on);
      else if (btn.dataset.layer === 'clouds') setClouds(on);
      else setRadar(on);
    });
    return el;
  },
});
const RadarBar = L.Control.extend({
  options: { position: 'bottomleft' },
  onAdd() {
    const el = L.DomUtil.create('div', 'map-bar radar-bar');
    el.hidden = true;
    el.innerHTML = `
      <button type="button" class="map-bar-btn radar-play" aria-label="Play the past 2 hours">▶</button>
      <div class="radar-info">
        <div class="radar-time">Loading radar…</div>
        <div class="radar-legend"><span>light</span><span class="radar-scale"></span><span>heavy</span></div>
        <div class="map-bar-note">Rain radar exists only where countries run weather radars.</div>
      </div>`;
    L.DomEvent.disableClickPropagation(el);
    el.querySelector('.radar-play').addEventListener('click', () => {
      if (radar.playTimer) { stopRadarPlay(); showRadarFrame(radar.frames.length - 1); } else if (radar.frames.length) playRadar();
    });
    return el;
  },
});
new LayerToggles().addTo(map);
export const radarBar = new RadarBar().addTo(map).getContainer();

// On a narrow screen the map's credit line wraps across the whole bottom edge
// and would cover the bars (radar, clouds): lift the bottom-left controls above
// it whenever the two overlap. Re-measured on what changes either: a layer
// added or removed (it changes the credits), a bar shown or hidden, the map
// resized. (A ResizeObserver alone isn't enough: browsers deliver it with
// screen updates, which can lag; it stays as a backstop for re-wrapped text.)
const credits = map.attributionControl.getContainer();
const bottomLeft = map.getContainer().querySelector('.leaflet-bottom.leaflet-left');
function clearCredits() {
  bottomLeft.style.bottom = '';
  const c = credits.getBoundingClientRect(), b = bottomLeft.getBoundingClientRect();
  if (b.width && c.left < b.right && c.top < b.bottom) bottomLeft.style.bottom = `${c.height}px`;
}
map.on('layeradd layerremove resize', clearCredits);
new MutationObserver(clearCredits).observe(bottomLeft, { subtree: true, childList: true, attributeFilter: ['hidden'] });
new ResizeObserver(clearCredits).observe(credits);
setNight(true); // day/night shading is on by default; the radar loads only when asked for
