'use strict';

// ---------- Weather code (WMO) descriptions & icons ----------
const WMO = {
  0: ['Clear sky', '☀️', '🌙'],
  1: ['Mainly clear', '🌤️', '🌙'],
  2: ['Partly cloudy', '⛅', '☁️'],
  3: ['Overcast', '☁️'],
  45: ['Fog', '🌫️'],
  48: ['Freezing fog (rime)', '🌫️'],
  51: ['Light drizzle', '🌦️'],
  53: ['Drizzle', '🌦️'],
  55: ['Dense drizzle', '🌧️'],
  56: ['Light freezing drizzle', '🧊'],
  57: ['Freezing drizzle', '🧊'],
  61: ['Light rain', '🌦️'],
  63: ['Rain', '🌧️'],
  65: ['Heavy rain', '🌧️'],
  66: ['Light freezing rain', '🧊'],
  67: ['Freezing rain', '🧊'],
  71: ['Light snow', '🌨️'],
  73: ['Snow', '🌨️'],
  75: ['Heavy snow', '❄️'],
  77: ['Snow grains', '🌨️'],
  80: ['Light rain showers', '🌦️'],
  81: ['Rain showers', '🌧️'],
  82: ['Violent rain showers', '⛈️'],
  85: ['Light snow showers', '🌨️'],
  86: ['Heavy snow showers', '❄️'],
  95: ['Thunderstorm', '⛈️'],
  96: ['Thunderstorm with hail', '⛈️'],
  99: ['Thunderstorm with heavy hail', '⛈️'],
};
const FREEZING_CODES = new Set([48, 56, 57, 66, 67]);

function weatherInfo(code, isDay = true) {
  const entry = WMO[code] || ['Unknown', '❔'];
  const icon = !isDay && entry[2] ? entry[2] : entry[1];
  return { desc: entry[0], icon };
}

// ---------- Units ----------
const UNITS_KEY = 'weather-units';
let units = 'metric';
try { units = localStorage.getItem(UNITS_KEY) || 'metric'; } catch (_) { /* storage unavailable */ }
const isMetric = () => units === 'metric';

// Raw API values are metric: °C, km/h, mm (rain), cm (snow), m (visibility).
const conv = {
  temp: (c) => isMetric() ? c : c * 9 / 5 + 32,
  speed: (k) => isMetric() ? k : k * 0.621371,
  precip: (mm) => isMetric() ? mm : mm / 25.4,
  snow: (cm) => isMetric() ? cm : cm / 2.54,
  dist: (m) => isMetric() ? m / 1000 : m / 1609.344,
};
const unit = {
  temp: () => isMetric() ? '°C' : '°F',
  speed: () => isMetric() ? 'km/h' : 'mph',
  precip: () => isMetric() ? 'mm' : 'in',
  snow: () => isMetric() ? 'cm' : 'in',
  dist: () => isMetric() ? 'km' : 'mi',
};
const missing = (v) => v == null || Number.isNaN(v);
const fmt = {
  temp: (c) => missing(c) ? '–' : `${Math.round(conv.temp(c))}${unit.temp()}`,
  tempShort: (c) => missing(c) ? '–' : `${Math.round(conv.temp(c))}°`,
  speed: (k) => missing(k) ? '–' : `${Math.round(conv.speed(k))} ${unit.speed()}`,
  precip: (mm) => missing(mm) ? '–' : `${isMetric() ? round1(conv.precip(mm)) : round2(conv.precip(mm))} ${unit.precip()}`,
  snow: (cm) => missing(cm) ? '–' : `${round1(conv.snow(cm))} ${unit.snow()}`,
  dist: (m) => {
    if (missing(m)) return '–';
    const v = conv.dist(m);
    return `${v >= 10 ? Math.round(v) : round1(v)} ${unit.dist()}`;
  },
  pct: (v) => missing(v) ? '–' : `${Math.round(v)}%`,
};
function round1(n) { return Math.round(n * 10) / 10; }
function round2(n) { return Math.round(n * 100) / 100; }

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function compass(deg) { return missing(deg) ? '' : COMPASS[Math.round(deg / 45) % 8]; }
// Wind direction is where wind comes FROM; arrow points where it blows TO.
function windArrow(deg) {
  if (missing(deg)) return '';
  return `<span class="wind-arrow" style="transform: rotate(${deg + 180}deg)">↑</span>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 'YYYY-MM-DDTHH:MM' -> fractional hour of day
function hourOf(iso) {
  const [h, m] = iso.slice(11, 16).split(':').map(Number);
  return h + m / 60;
}
const timeOf = (iso) => iso.slice(11, 16); // already local to the location

// Sunrise/sunset for daily index i. In polar night / midnight sun the API
// reports "00:00" for both, so use the daylight duration to tell.
function sunInfo(daily, i) {
  const dl = daily.daylight_duration?.[i];
  if (dl === 0) return { polar: 'night', rise: 'None', set: 'None', note: 'Polar night' };
  if (dl >= 86340) return { polar: 'day', rise: 'None', set: 'None', note: 'Midnight sun' };
  return { polar: null, rise: timeOf(daily.sunrise[i]), set: timeOf(daily.sunset[i]) };
}

function parseDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// ---------- Map ----------
const map = L.map('map', { worldCopyJump: true, minZoom: 2 }).setView([20, 0], 2);

// OpenStreetMap tiles. OSM's tile policy requires a Referer header, which the
// browser only sends when the page is served over http(s) — opening index.html
// directly from disk (file://) gets every tile blocked with a 403.
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

if (location.protocol === 'file:') {
  const note = document.createElement('div');
  note.className = 'file-warning';
  note.innerHTML = 'Map tiles can\'t load when this page is opened as a file.<br>' +
    'Double-click <code>start-weather.bat</code> in the project folder instead.';
  document.getElementById('map').appendChild(note);
}

// ---------- Map layers: day/night shading and rain radar ----------
// Panes keep the stacking order: map tiles < night shade < radar < markers.
// Neither pane takes mouse events, so map clicks pass straight through.
for (const [name, z] of [['night', 250], ['radar', 350]]) {
  map.createPane(name);
  map.getPane(name).style.zIndex = z;
  map.getPane(name).style.pointerEvents = 'none';
}

// Day/night: the line where the sun is on the horizon, from the standard
// solar-position formulas (same approach as the Leaflet.Terminator plugin).
const RAD = Math.PI / 180;
function nightPolygon(date = new Date()) {
  const jd = date.valueOf() / 86400000 + 2440587.5;  // Julian day
  const n = jd - 2451545.0;                           // days since J2000
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const L = (280.460 + 0.9856474 * n) % 360;          // sun's mean longitude
  const g = (357.528 + 0.9856003 * n) % 360;          // mean anomaly
  const lambda = L + 1.915 * Math.sin(g * RAD) + 0.02 * Math.sin(2 * g * RAD); // ecliptic longitude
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
function setNight(on) {
  clearInterval(nightTimer);
  if (on) {
    nightLayer.setLatLngs(nightPolygon()).addTo(map);
    nightTimer = setInterval(() => nightLayer.setLatLngs(nightPolygon()), 60 * 1000);
  } else {
    nightLayer.remove();
  }
}

// Rain radar from RainViewer (free, no key): the past ~2 hours in 10-minute
// frames. Their tiles only exist up to zoom 7 (beyond that they serve a
// "Zoom Level Not Supported" image), so Leaflet enlarges the zoom-7 tiles.
const radar = { on: false, host: '', frames: [], layers: [], index: 0, playTimer: null, refreshTimer: null };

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

async function setRadar(on) {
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

// Map controls: the two layer toggles (top right) and the radar bar (bottom left).
const LayerToggles = L.Control.extend({
  options: { position: 'topright' },
  onAdd() {
    const el = L.DomUtil.create('div', 'map-toggles');
    el.innerHTML = `
      <button type="button" data-layer="night" aria-pressed="true" title="Shade the half of the Earth where it is night">🌗 Day / night</button>
      <button type="button" data-layer="radar" aria-pressed="false" title="Rain radar for the past 2 hours">🌧️ Rain radar</button>`;
    L.DomEvent.disableClickPropagation(el);
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-layer]');
      if (!btn) return;
      const on = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(on));
      if (btn.dataset.layer === 'night') setNight(on);
      else setRadar(on);
    });
    return el;
  },
});
const RadarBar = L.Control.extend({
  options: { position: 'bottomleft' },
  onAdd() {
    const el = L.DomUtil.create('div', 'radar-bar');
    el.hidden = true;
    el.innerHTML = `
      <button type="button" class="radar-play" aria-label="Play the past 2 hours">▶</button>
      <div class="radar-info">
        <div class="radar-time">Loading radar…</div>
        <div class="radar-legend"><span>light</span><span class="radar-scale"></span><span>heavy</span></div>
        <div class="radar-note">Rain radar exists only where countries run weather radars.</div>
      </div>`;
    L.DomEvent.disableClickPropagation(el);
    el.querySelector('.radar-play').addEventListener('click', () => {
      if (radar.playTimer) { stopRadarPlay(); showRadarFrame(radar.frames.length - 1); } else if (radar.frames.length) playRadar();
    });
    return el;
  },
});
new LayerToggles().addTo(map);
const radarBar = new RadarBar().addTo(map).getContainer();
setNight(true); // day/night shading is on by default; the radar loads only when asked for

let marker = null;
map.on('click', (e) => {
  const { lat, lng } = e.latlng.wrap();
  if (marker) marker.setLatLng(e.latlng);
  else marker = L.marker(e.latlng).addTo(map);
  loadLocation(lat, lng, lookupZoomFor(map.getZoom()));
});

// ---------- Data fetching ----------
const content = document.getElementById('content');
const detail = document.getElementById('detail');
let state = null;        // { lat, lon, place, data }
let selectedDay = null;  // index into daily arrays, or null
let controller = null;   // aborts stale requests when clicking quickly

async function fetchWeather(lat, lon, signal) {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,snowfall,weather_code,cloud_cover,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,uv_index_max,sunrise,sunset,daylight_duration',
    timezone: 'auto',
    forecast_days: '7',
  });
  const url = `https://api.open-meteo.com/v1/forecast?${params}`;
  let res = await fetch(url, { signal });
  if (res.status === 429 || res.status >= 500) {
    // Temporary hiccup (busy / rate-limited): wait a moment and retry once.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    res = await fetch(url, { signal });
  }
  if (!res.ok) throw new Error(`Weather service returned ${res.status}`);
  return res.json();
}

// ---------- Reverse geocoding (Nominatim) ----------
// Lookup detail follows the map: zoomed in you're pointing at a village or
// neighbourhood, zoomed out at a city or area.
const DETAIL_MAP_ZOOM = 11;   // map zoom from which clicks resolve to villages
const lookupZoomFor = (mapZoom) => (mapZoom >= DETAIL_MAP_ZOOM ? 14 : 10);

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
async function nominatimReverse(lat, lon, zoom, signal) {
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
function placeTags(j) {
  if (!j || !(PLACE_TYPES.has(j.addresstype) || COARSE_TYPES.has(j.addresstype))) return null;
  const et = j.extratags || {};
  const nd = j.namedetails || {};
  const tag = /^([a-z][a-z0-9-]*):(.+)$/.exec(et.wikipedia || '');
  return {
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

const sameOrContains = (outer, inner) => normName(outer).includes(normName(inner));
// First-level region; some countries use territories (Australia, Canada, India).
const stateOf = (a) => a.state || a.territory || a.province || a.region;

async function fetchPlace(lat, lon, zoom, signal) {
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
      cc: (a.country_code || '').toLowerCase(),
    };
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    return null; // place name is optional — weather still shows
  }
}

// ---------- Air quality (European AQI) ----------
// Open-Meteo forecasts air quality ~4–5 days ahead; pollen only in Europe (~4 days).
const POLLUTANTS = [
  ['pm2_5', 'PM2.5'], ['pm10', 'PM10'], ['nitrogen_dioxide', 'NO₂'], ['ozone', 'O₃'], ['sulphur_dioxide', 'SO₂'],
];
const POLLEN = [
  ['grass_pollen', 'Grass'], ['birch_pollen', 'Birch'], ['alder_pollen', 'Alder'],
  ['olive_pollen', 'Olive'], ['ragweed_pollen', 'Ragweed'], ['mugwort_pollen', 'Mugwort'],
];
// European Environment Agency bands and colours.
const AQI_BANDS = [
  [20, 'Good', '#50f0e6'], [40, 'Fair', '#50ccaa'], [60, 'Moderate', '#f0e641'],
  [80, 'Poor', '#ff5050'], [100, 'Very poor', '#960032'], [Infinity, 'Extremely poor', '#7d2181'],
];
function aqiBand(v) {
  if (missing(v)) return null;
  const [, label, color] = AQI_BANDS.find(([limit]) => v <= limit);
  return { label, color };
}
function aqiBadge(v) {
  const b = aqiBand(v);
  if (!b) return '–';
  return `<span class="aqi"><span class="aqi-dot" style="background:${b.color}"></span>${b.label} (${Math.round(v)})</span>`;
}
// Approximate grains/m³ levels (species differ; good enough for a quick read).
function pollenLevel(v) {
  if (v < 10) return 'low';
  if (v < 50) return 'moderate';
  if (v < 200) return 'high';
  return 'very high';
}

async function fetchAirQuality(lat, lon, signal) {
  try {
    const subIndices = POLLUTANTS.map(([k]) => `european_aqi_${k}`).join(',');
    const params = new URLSearchParams({
      latitude: lat.toFixed(4),
      longitude: lon.toFixed(4),
      current: 'european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide',
      // Raw values for the pollutants shown in the table; SO₂ only counts via its sub-index.
      hourly: `european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,${subIndices},${POLLEN.map(([k]) => k).join(',')}`,
      timezone: 'auto',
      forecast_days: '7',
    });
    const res = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`, { signal });
    if (!res.ok) return null;
    const j = await res.json();
    if (j.error || !j.hourly) return null;
    j.index = new Map(j.hourly.time.map((t, k) => [t, k]));
    return j;
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    return null; // air quality is optional — weather still shows
  }
}

// Values of an air-quality field aligned to the given weather-hour timestamps.
function airSeries(air, times, key) {
  return times.map((t) => {
    if (!air) return null;
    const j = air.index.get(t);
    return j == null ? null : air.hourly[key][j];
  });
}

function dailyWorstAqi(air, date) {
  if (!air) return null;
  let worst = null;
  air.hourly.time.forEach((t, k) => {
    const v = air.hourly.european_aqi[k];
    if (t.startsWith(date) && !missing(v) && (worst == null || v > worst)) worst = v;
  });
  return worst;
}

async function loadLocation(lat, lon, lookupZoom = 10) {
  if (controller) controller.abort();
  controller = new AbortController();
  const { signal } = controller;

  closeDay();
  closeAbout();
  // Forget the previous spot right away, so nothing (e.g. the °C/°F toggle)
  // can redraw its weather while this one loads or after it fails.
  state = null;
  lastRequest = { lat, lon, lookupZoom };
  content.innerHTML = '<div class="status"><div class="spinner"></div>Loading weather…</div>';
  try {
    const [data, geo, air] = await Promise.all([
      fetchWeather(lat, lon, signal),
      fetchPlace(lat, lon, lookupZoom, signal),
      fetchAirQuality(lat, lon, signal),
    ]);
    state = { lat, lon, place: geo && geo.label, geo, data, air };
    render();
  } catch (err) {
    if (err.name === 'AbortError') return;
    content.innerHTML = `<div class="status error">Couldn't load weather: ${escapeHtml(err.message)}<br><br>
      <button type="button" class="about-btn" id="retry-weather">Try again</button></div>`;
  }
}
let lastRequest = null; // for "Try again" after a failed load

// ---------- Side panel ----------
function dailyMeans(hourly, dates) {
  const sums = {};
  hourly.time.forEach((t, i) => {
    const d = t.slice(0, 10);
    const s = sums[d] || (sums[d] = { hum: 0, cloud: 0, n: 0 });
    s.hum += hourly.relative_humidity_2m[i] ?? 0;
    s.cloud += hourly.cloud_cover[i] ?? 0;
    s.n++;
  });
  return dates.map((d) => {
    const s = sums[d];
    return s && s.n ? { hum: Math.round(s.hum / s.n), cloud: Math.round(s.cloud / s.n) } : { hum: null, cloud: null };
  });
}

function dayLabel(dateStr, index) {
  const date = parseDate(dateStr);
  const name = index === 0 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short' });
  const sub = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${name}<small>${sub}</small>`;
}

function longDayLabel(dateStr, index) {
  const s = parseDate(dateStr).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return index === 0 ? `Today · ${s}` : s;
}

function render() {
  if (!state) return;
  const { lat, lon, place, data, air } = state;
  const c = data.current;
  const d = data.daily;
  const now = weatherInfo(c.weather_code, c.is_day === 1);
  const means = dailyMeans(data.hourly, d.time);
  const coords = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;

  const stat = (label, value) => `<div class="stat"><div class="label">${label}</div><div class="value">${value}</div></div>`;

  const days = d.time.map((date, i) => {
    const info = weatherInfo(d.weather_code[i]);
    const iceRisk = FREEZING_CODES.has(d.weather_code[i]) || d.temperature_2m_min[i] <= 0;
    const details = [
      `💧 ${fmt.pct(d.precipitation_probability_max[i])} chance`,
      // total (rain + showers + snow as water), so it matches the hourly view
      d.precipitation_sum[i] > 0 ? `🌧️ ${fmt.precip(d.precipitation_sum[i])}` : null,
      d.snowfall_sum[i] > 0 ? `❄️ ${fmt.snow(d.snowfall_sum[i])}` : null,
      `💨 ${fmt.speed(d.wind_speed_10m_max[i])} ${compass(d.wind_direction_10m_dominant[i])} ${windArrow(d.wind_direction_10m_dominant[i])}`,
      `Gusts ${fmt.speed(d.wind_gusts_10m_max[i])}`,
      means[i].hum != null ? `Humidity ${means[i].hum}%` : null,
      means[i].cloud != null ? `☁️ ${means[i].cloud}%` : null,
      d.uv_index_max[i] != null ? `UV ${round1(d.uv_index_max[i])}` : null,
      (() => { const b = aqiBand(dailyWorstAqi(air, date)); return b ? `🍃 Air ${b.label.toLowerCase()}` : null; })(),
      iceRisk ? '<span class="badge">🧊 Ice / frost risk</span>' : null,
    ].filter(Boolean);

    const selected = i === selectedDay;
    return `
      <div class="day selectable${selected ? ' selected' : ''}" data-day="${i}" role="button" tabindex="0"
           aria-pressed="${selected}" aria-label="Hourly breakdown for ${longDayLabel(date, i)}">
        <div class="day-top">
          <div class="day-name">${dayLabel(date, i)}</div>
          <div class="day-icon" title="${info.desc}">${info.icon}</div>
          <div class="day-desc">${info.desc}</div>
          <div class="day-temps"><span class="max">${fmt.tempShort(d.temperature_2m_max[i])}</span><span class="min">${fmt.tempShort(d.temperature_2m_min[i])}</span></div>
          <div class="day-chevron" aria-hidden="true">›</div>
        </div>
        <div class="day-details">${details.map((x) => `<span>${x}</span>`).join('')}</div>
      </div>`;
  }).join('');

  content.innerHTML = `
    <div class="place">
      <h2>${escapeHtml(place || 'Unnamed location')}</h2>
      <div class="coords">${coords} · local time ${timeOf(c.time)} (${escapeHtml(data.timezone_abbreviation || data.timezone)})</div>
      <div class="place-actions">
        <button type="button" class="about-btn" id="about-btn">📖 About this place</button>
        <button type="button" class="about-btn" id="listen-btn">📻 Listen to local radio</button>
      </div>
    </div>

    <div class="current">
      <div class="icon">${now.icon}</div>
      <div>
        <div class="temp">${fmt.temp(c.temperature_2m)}</div>
        <div class="desc">${now.desc} · feels like ${fmt.temp(c.apparent_temperature)}</div>
      </div>
    </div>

    <div class="stats">
      ${stat('Humidity', fmt.pct(c.relative_humidity_2m))}
      ${stat('Wind', `${fmt.speed(c.wind_speed_10m)} ${compass(c.wind_direction_10m)} ${windArrow(c.wind_direction_10m)}`)}
      ${stat('Gusts', fmt.speed(c.wind_gusts_10m))}
      ${stat('Cloud cover', fmt.pct(c.cloud_cover))}
      ${stat('Precipitation', fmt.precip(c.precipitation))}
      ${stat('Rain chance today', fmt.pct(d.precipitation_probability_max[0]))}
      ${stat('Pressure', `${Math.round(c.pressure_msl)} hPa`)}
      ${(() => {
        const sun = sunInfo(d, 0);
        return sun.polar
          ? stat('Sunrise', `${sun.rise} <span class="muted">· ${sun.note.toLowerCase()}</span>`) + stat('Sunset', sun.set)
          : stat('Sunrise', sun.rise) + stat('Sunset', sun.set);
      })()}
    </div>

    ${air && air.current && !missing(air.current.european_aqi) ? `
    <div class="air-card">
      <div class="label">Air quality now <span class="muted">· European AQI</span></div>
      <div class="air-main">${aqiBadge(air.current.european_aqi)}</div>
      <div class="air-pollutants">
        <span>PM2.5 ${missing(air.current.pm2_5) ? '–' : round1(air.current.pm2_5)}</span>
        <span>PM10 ${missing(air.current.pm10) ? '–' : round1(air.current.pm10)}</span>
        <span>O₃ ${missing(air.current.ozone) ? '–' : Math.round(air.current.ozone)}</span>
        <span>NO₂ ${missing(air.current.nitrogen_dioxide) ? '–' : round1(air.current.nitrogen_dioxide)}</span>
        <span class="muted">µg/m³</span>
      </div>
    </div>` : ''}

    <h3>7-day forecast</h3>
    <p class="hint">Select a day for its hour-by-hour breakdown.</p>
    ${days}
  `;
}

content.addEventListener('click', (e) => {
  if (e.target.closest('#about-btn')) { openAbout(); return; }
  if (e.target.closest('#listen-btn')) { listenHere(); return; }
  if (e.target.closest('#retry-weather') && lastRequest) {
    loadLocation(lastRequest.lat, lastRequest.lon, lastRequest.lookupZoom);
    return;
  }
  const card = e.target.closest('.day.selectable');
  if (card) openDay(Number(card.dataset.day));
});
content.addEventListener('keydown', (e) => {
  const card = e.target.closest('.day.selectable');
  if (card && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openDay(Number(card.dataset.day));
  }
});

// ---------- Day detail (hour by hour, 00:00–23:59) ----------
let charts = [];
function destroyCharts() {
  charts.forEach((c) => c.destroy());
  charts = [];
}

function openDay(i) {
  if (!state) return;
  selectedDay = i;
  renderDetail();
  detail.hidden = false;
  detail.scrollTop = 0;
  syncSelectedCard();
  detail.querySelector('.detail-close')?.focus({ preventScroll: true });
}

function closeDay() {
  if (selectedDay == null) return;
  const prev = selectedDay;
  selectedDay = null;
  destroyCharts();
  detail.hidden = true;
  detail.innerHTML = '';
  syncSelectedCard();
  content.querySelector(`.day[data-day="${prev}"]`)?.focus({ preventScroll: true });
}

function syncSelectedCard() {
  content.querySelectorAll('.day.selectable').forEach((el) => {
    const on = Number(el.dataset.day) === selectedDay;
    el.classList.toggle('selected', on);
    el.setAttribute('aria-pressed', String(on));
  });
}

detail.addEventListener('click', (e) => {
  if (e.target.closest('.detail-close')) closeDay();
  const nav = e.target.closest('[data-nav]');
  if (nav && !nav.disabled) openDay(selectedDay + Number(nav.dataset.nav));
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!aboutModal.hidden) closeAbout();      // the modal sits on top, close it first
  else if (selectedDay != null) closeDay();
});

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Draws night-time shading behind the data and a "now" marker on today.
const dayShadePlugin = {
  id: 'dayShade',
  beforeDatasetsDraw(chart, _args, opts) {
    const { ctx, chartArea: a, scales: { x } } = chart;
    if (!opts || !opts.night || !a) return;
    ctx.save();
    ctx.fillStyle = opts.nightColor;
    for (const [from, to] of opts.night) {
      const x0 = from <= 0 ? a.left : Math.max(a.left, hourToX(x, from));
      const x1 = to >= 24 ? a.right : Math.min(a.right, hourToX(x, to));
      if (x1 > x0) ctx.fillRect(x0, a.top, x1 - x0, a.bottom - a.top);
    }
    ctx.restore();
  },
  afterDatasetsDraw(chart, _args, opts) {
    const { ctx, chartArea: a, scales: { x } } = chart;
    if (!opts || opts.now == null || !a) return;
    const px = hourToX(x, opts.now);
    if (px < a.left || px > a.right) return;
    ctx.save();
    ctx.strokeStyle = opts.nowColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, a.top);
    ctx.lineTo(px, a.bottom);
    ctx.stroke();
    ctx.fillStyle = opts.nowColor;
    ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = px > a.right - 30 ? 'right' : 'left';
    ctx.fillText('Now', px + (ctx.textAlign === 'right' ? -4 : 4), a.top + 11);
    ctx.restore();
  },
};

// Fractional hour -> pixel, interpolating between the hourly category positions.
function hourToX(scale, h) {
  const n = scale.chart.data.labels.length;
  const i = Math.max(0, Math.min(n - 1, Math.floor(h)));
  const step = n > 1 ? scale.getPixelForValue(1) - scale.getPixelForValue(0) : 0;
  return scale.getPixelForValue(i) + (h - i) * step;
}

if (window.Chart) {
  Chart.register(dayShadePlugin);
  Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  Chart.defaults.font.size = 12;
}

function lineSeries(label, data, color) {
  return {
    type: 'line', label, data,
    borderColor: color, backgroundColor: color,
    borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, pointHitRadius: 12,
    pointHoverBorderWidth: 2, pointHoverBorderColor: cssVar('--panel'),
    tension: 0.3, spanGaps: true,
  };
}
function barSeries(label, data, color) {
  return {
    type: 'bar', label, data,
    backgroundColor: color,
    borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom',
    categoryPercentage: 0.9, barPercentage: 0.85,
  };
}

function makeChart(canvas, { labels, datasets, valueUnit, decimals = 0, min, max, suggestedMax, stepSize, describe, shade }) {
  const muted = cssVar('--muted');
  return new Chart(canvas, {
    type: datasets[0].type,
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: datasets.length > 1,
          position: 'top',
          align: 'start',
          labels: { color: cssVar('--text'), usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 14 },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed.y;
              if (missing(v)) return ` ${ctx.dataset.label}: –`;
              const extra = describe ? describe(v) : null;
              return ` ${ctx.dataset.label}: ${v.toFixed(decimals)}${valueUnit ? ` ${valueUnit}` : ''}${extra ? ` (${extra})` : ''}`;
            },
          },
        },
        dayShade: shade,
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: cssVar('--axis-line') },
          ticks: { color: muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 9 },
        },
        y: {
          min, max, suggestedMax,
          grace: min == null ? '8%' : 0,
          grid: { color: cssVar('--grid') },
          border: { display: false },
          ticks: stepSize ? { color: muted, stepSize } : { color: muted, maxTicksLimit: 5 },
        },
      },
    },
  });
}

function rangeText(hours, values, test) {
  // Group consecutive hours that pass `test` into "HH:00–HH:59" spans.
  const spans = [];
  let start = null;
  values.forEach((v, k) => {
    const ok = !missing(v) && test(v);
    if (ok && start == null) start = k;
    if ((!ok || k === values.length - 1) && start != null) {
      const end = ok ? k : k - 1;
      spans.push(`${hours[start]}–${hours[end].slice(0, 2)}:59`);
      start = null;
    }
  });
  return spans;
}

function argMax(values) {
  let best = -1;
  values.forEach((v, k) => { if (!missing(v) && (best < 0 || v > values[best])) best = k; });
  return best;
}
function argMin(values) {
  let best = -1;
  values.forEach((v, k) => { if (!missing(v) && (best < 0 || v < values[best])) best = k; });
  return best;
}
const sum = (values) => values.reduce((a, v) => a + (missing(v) ? 0 : v), 0);
const avg = (values) => {
  const ok = values.filter((v) => !missing(v));
  return ok.length ? sum(ok) / ok.length : null;
};

function renderDetail() {
  destroyCharts();
  const { place, data } = state;
  const i = selectedDay;
  const d = data.daily;
  const H = data.hourly;
  const date = d.time[i];

  const idx = [];
  H.time.forEach((t, k) => { if (t.startsWith(date)) idx.push(k); });
  const col = (key) => idx.map((k) => H[key][k]);
  const hours = idx.map((k) => timeOf(H.time[k]));
  const temp = col('temperature_2m');
  const feels = col('apparent_temperature');
  const prob = col('precipitation_probability');
  const precip = col('precipitation');
  const snow = col('snowfall');
  const code = col('weather_code');
  const cloud = col('cloud_cover');
  const hum = col('relative_humidity_2m');
  const vis = col('visibility');
  const wind = col('wind_speed_10m');
  const wdir = col('wind_direction_10m');
  const gust = col('wind_gusts_10m');
  const uv = col('uv_index');
  const isDay = col('is_day');

  const times = idx.map((k) => H.time[k]);
  const aCol = (key) => airSeries(state.air, times, key);
  const aqi = aCol('european_aqi');
  const hasAir = aqi.some((v) => !missing(v));
  const pm25 = aCol('pm2_5'), pm10 = aCol('pm10'), o3 = aCol('ozone'), no2 = aCol('nitrogen_dioxide');
  const pollen = POLLEN.map(([key, name]) => ({ name, values: aCol(key) }))
    .map((p) => ({ ...p, k: argMax(p.values) }))
    .filter((p) => p.k >= 0 && p.values[p.k] > 0)
    .sort((a, b) => b.values[b.k] - a.values[a.k]);

  // Night shading: precise sunrise/sunset when they fall on this date, else polar day/night.
  let night = null;
  const sr = d.sunrise[i], ss = d.sunset[i];
  if (sr && ss && sr.startsWith(date) && ss.startsWith(date) && hourOf(ss) > hourOf(sr)) {
    night = [[0, hourOf(sr)], [hourOf(ss), 24]];
  } else if (isDay.every((v) => v === 0)) {
    night = [[0, 24]];
  }
  const nowIso = data.current.time;
  const now = nowIso.startsWith(date) ? hourOf(nowIso) : null;
  const nowHour = now == null ? -1 : Math.floor(now);

  // ----- Highlights (the "what will happen today" read-out) -----
  const hi = [];
  const kMax = argMax(temp), kMin = argMin(temp);
  if (kMax >= 0) hi.push(`🌡️ Warmest around <b>${hours[kMax]}</b> (${fmt.temp(temp[kMax])}), coldest around <b>${hours[kMin]}</b> (${fmt.temp(temp[kMin])}).`);

  const wet = rangeText(hours, prob, (v) => v >= 50);
  const kWet = argMax(prob);
  if (wet.length) hi.push(`🌧️ Precipitation likely (≥50% chance) <b>${wet.join(', ')}</b>, peaking at ${fmt.pct(prob[kWet])} around ${hours[kWet]}.`);
  else if (kWet >= 0 && prob[kWet] >= 20) hi.push(`🌦️ Low chance of precipitation; highest is ${fmt.pct(prob[kWet])} around ${hours[kWet]}.`);
  else hi.push('☀️ No precipitation expected.');

  const totalPrecip = sum(precip);
  if (totalPrecip > 0) hi.push(`💧 About <b>${fmt.precip(totalPrecip)}</b> of precipitation in total.`);

  const totalSnow = sum(snow);
  if (totalSnow > 0) {
    const snowy = rangeText(hours, snow, (v) => v > 0);
    hi.push(`❄️ <b>${fmt.snow(totalSnow)}</b> of snow, falling ${snowy.join(', ')}.`);
  }

  const freezing = rangeText(hours, temp, (v) => v <= 0);
  const icy = code.some((c) => FREEZING_CODES.has(c));
  if (icy) hi.push(`🧊 <b>Freezing rain, drizzle or fog</b> in the forecast — roads and paths may be icy.`);
  if (freezing.length) hi.push(`🧊 At or below freezing ${freezing.join(', ')} — watch for frost and ice.`);

  const kGust = argMax(gust);
  if (kGust >= 0) {
    const strong = gust[kGust] >= 50 ? ' — <b>strong</b>, take care outdoors' : '';
    hi.push(`💨 Strongest gusts around <b>${hours[kGust]}</b>: ${fmt.speed(gust[kGust])} from the ${compass(wdir[kGust])}${strong}.`);
  }

  const kUv = argMax(uv);
  if (kUv >= 0 && uv[kUv] >= 3) {
    const highUv = rangeText(hours, uv, (v) => v >= 3);
    hi.push(`🧴 UV index 3 or higher ${highUv.join(', ')} (peak ${round1(uv[kUv])}) — sun protection advised.`);
  }

  const kVis = argMin(vis);
  if (kVis >= 0 && vis[kVis] < 1000) hi.push(`🌫️ Poor visibility around <b>${hours[kVis]}</b> (${fmt.dist(vis[kVis])}).`);

  const kAqi = argMax(aqi);
  let mainPollutant = null;
  if (hasAir) {
    const subs = POLLUTANTS.map(([key, name]) => ({ name, v: aCol(`european_aqi_${key}`)[kAqi] }))
      .filter((s) => !missing(s.v)).sort((a, b) => b.v - a.v);
    mainPollutant = subs.length ? subs[0].name : null;
    const best = aqiBand(aqi[argMin(aqi)]).label;
    const worst = aqiBand(aqi[kAqi]).label;
    const span = best === worst ? `<b>${worst}</b> all day` : `between <b>${best}</b> and <b>${worst}</b>`;
    const lastAir = aqi.reduce((last, v, k) => (missing(v) ? last : k), -1);
    const partial = lastAir < hours.length - 1 ? ` (forecast only runs until ${hours[lastAir]})` : '';
    const worstText = best === worst ? '' : `, worst around ${hours[kAqi]} (${Math.round(aqi[kAqi])})`;
    const warn = aqi[kAqi] > 60 ? ' — consider limiting time outdoors' : '';
    hi.push(`🍃 Air quality ${span}${worstText}${mainPollutant ? `, mainly ${mainPollutant}` : ''}${partial}${warn}.`);
  } else {
    hi.push('🍃 No air-quality forecast for this day yet (it covers about the next 4–5 days).');
  }

  const notablePollen = pollen.filter((p) => p.values[p.k] >= 10);
  if (notablePollen.length) {
    const parts = notablePollen.map((p) => `${p.name} <b>${pollenLevel(p.values[p.k])}</b> (peak ${Math.round(p.values[p.k])} grains/m³ around ${hours[p.k]})`);
    hi.push(`🌼 Pollen: ${parts.join(', ')}.`);
  } else if (pollen.length) {
    hi.push('🌼 Pollen levels low.');
  }

  // ----- Summary tiles -----
  const daylight = d.daylight_duration[i];
  const sun = sunInfo(d, i);
  const dlText = missing(daylight) ? '–'
    : sun.polar === 'night' ? 'None'
    : sun.polar === 'day' ? '24h'
    : `${Math.floor(daylight / 3600)}h ${Math.round((daylight % 3600) / 60)}m`;
  if (sun.polar === 'night') hi.push('🌑 <b>Polar night</b> — the sun does not rise today.');
  if (sun.polar === 'day') hi.push('🌞 <b>Midnight sun</b> — the sun does not set today.');
  const tile = (label, value, sub = '') => `<div class="stat"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  const minOf = (vals) => { const k = argMin(vals); return k < 0 ? null : vals[k]; };
  const maxOf = (vals) => { const k = argMax(vals); return k < 0 ? null : vals[k]; };
  const tiles = [
    tile('High / low', `${fmt.tempShort(d.temperature_2m_max[i])} / ${fmt.tempShort(d.temperature_2m_min[i])}`,
      `Feels ${fmt.tempShort(minOf(feels))} to ${fmt.tempShort(maxOf(feels))}`),
    tile('Rain chance', fmt.pct(d.precipitation_probability_max[i]), 'highest of the day'),
    tile('Precipitation', fmt.precip(d.precipitation_sum[i]), totalSnow > 0 ? `incl. ${fmt.snow(totalSnow)} snow` : 'total'),
    tile('Wind', fmt.speed(d.wind_speed_10m_max[i]), `gusts ${fmt.speed(d.wind_gusts_10m_max[i])}`),
    tile('Humidity', `${fmt.pct(minOf(hum))}–${fmt.pct(maxOf(hum))}`, 'range'),
    tile('Cloud cover', fmt.pct(avg(cloud)), 'average'),
    tile('Daylight', dlText, sun.polar ? sun.note : `${sun.rise} – ${sun.set}`),
    tile('UV index', missing(d.uv_index_max[i]) ? '–' : round1(d.uv_index_max[i]), 'max'),
    tile('Air quality', hasAir ? aqiBadge(aqi[kAqi]) : '–',
      hasAir ? `worst${mainPollutant ? ` · ${mainPollutant}` : ''}` : 'no forecast yet'),
  ].join('');

  // ----- Hour strip -----
  const strip = hours.map((h, k) => {
    const w = weatherInfo(code[k], isDay[k] === 1);
    return `
      <div class="hour${k === nowHour ? ' now' : ''}" title="${w.desc}">
        <div class="h-time">${k === nowHour ? 'Now' : h}</div>
        <div class="h-icon">${w.icon}</div>
        <div class="h-temp">${fmt.tempShort(temp[k])}</div>
        <div class="h-rain">💧${fmt.pct(prob[k])}</div>
      </div>`;
  }).join('');

  // ----- Table -----
  const hasSnow = totalSnow > 0;
  const rows = hours.map((h, k) => {
    const w = weatherInfo(code[k], isDay[k] === 1);
    return `
      <tr${k === nowHour ? ' class="now"' : ''}>
        <td>${h}</td>
        <td class="cond"><span aria-hidden="true">${w.icon}</span> ${w.desc}</td>
        <td>${fmt.temp(temp[k])}</td>
        <td>${fmt.temp(feels[k])}</td>
        <td>${fmt.pct(prob[k])}</td>
        <td>${fmt.precip(precip[k])}</td>
        ${hasSnow ? `<td>${fmt.snow(snow[k])}</td>` : ''}
        <td>${fmt.speed(wind[k])} ${compass(wdir[k])} ${windArrow(wdir[k])}</td>
        <td>${fmt.speed(gust[k])}</td>
        <td>${fmt.pct(hum[k])}</td>
        <td>${fmt.pct(cloud[k])}</td>
        <td>${missing(uv[k]) ? '–' : round1(uv[k])}</td>
        <td>${fmt.dist(vis[k])}</td>
        ${hasAir ? `
        <td>${aqiBadge(aqi[k])}</td>
        <td>${missing(pm25[k]) ? '–' : round1(pm25[k])}</td>
        <td>${missing(pm10[k]) ? '–' : round1(pm10[k])}</td>
        <td>${missing(o3[k]) ? '–' : Math.round(o3[k])}</td>
        <td>${missing(no2[k]) ? '–' : round1(no2[k])}</td>` : ''}
        ${pollen.length ? `<td>${(() => {
          const top = pollen.map((p) => ({ name: p.name, v: p.values[k] })).filter((p) => !missing(p.v))
            .sort((a, b) => b.v - a.v)[0];
          return top && top.v > 0 ? `${top.name} ${Math.round(top.v)}` : '–';
        })()}</td>` : ''}
      </tr>`;
  }).join('');

  const chartCard = (id, title) => `
    <figure class="chart-card">
      <figcaption>${title}</figcaption>
      <div class="chart-box"><canvas id="${id}" role="img" aria-label="${title} by hour"></canvas></div>
    </figure>`;

  detail.innerHTML = `
    <div class="detail-inner">
      <header class="detail-header">
        <div>
          <h2>${longDayLabel(date, i)}</h2>
          <div class="coords">${escapeHtml(place || 'Unnamed location')} · hour by hour, 00:00–23:59 local time</div>
        </div>
        <div class="detail-actions">
          <button type="button" class="icon-btn" data-nav="-1" ${i === 0 ? 'disabled' : ''} aria-label="Previous day">‹</button>
          <button type="button" class="icon-btn" data-nav="1" ${i === d.time.length - 1 ? 'disabled' : ''} aria-label="Next day">›</button>
          <button type="button" class="icon-btn detail-close" aria-label="Close hourly view">✕</button>
        </div>
      </header>

      <section class="highlights">
        <h3>What to expect</h3>
        <ul>${hi.map((x) => `<li>${x}</li>`).join('')}</ul>
      </section>

      <div class="stats stats-wide">${tiles}</div>

      <div class="hour-strip" aria-label="Hourly conditions">${strip}</div>

      <p class="legend-note"><span class="night-swatch"></span> Shaded areas are night (before sunrise / after sunset).</p>

      <div class="chart-grid">
        ${chartCard('ch-temp', `Temperature (${unit.temp()})`)}
        ${chartCard('ch-prob', 'Chance of precipitation (%)')}
        ${chartCard('ch-precip', `Precipitation amount (${unit.precip()})`)}
        ${hasSnow ? chartCard('ch-snow', `Snowfall (${unit.snow()})`) : ''}
        ${chartCard('ch-wind', `Wind (${unit.speed()})`)}
        ${chartCard('ch-air', 'Humidity & cloud cover (%)')}
        ${hasAir ? chartCard('ch-aqi', 'Air quality (European AQI)') : ''}
        ${hasAir ? chartCard('ch-pm', 'Particulate matter (µg/m³)') : ''}
      </div>
      ${hasAir ? '<p class="legend-note">European AQI bands: 0–20 good · 20–40 fair · 40–60 moderate · 60–80 poor · 80–100 very poor · 100+ extremely poor. Pollutant values in µg/m³.</p>' : ''}

      <section class="table-section">
        <h3>Hourly table</h3>
        <div class="table-wrap">
          <table class="hourly-table">
            <thead><tr>
              <th>Time</th><th>Conditions</th><th>Temp</th><th>Feels like</th><th>Rain chance</th><th>Precip.</th>
              ${hasSnow ? '<th>Snow</th>' : ''}<th>Wind</th><th>Gusts</th><th>Humidity</th><th>Clouds</th><th>UV</th><th>Visibility</th>
              ${hasAir ? '<th>Air (EU AQI)</th><th>PM2.5</th><th>PM10</th><th>O₃</th><th>NO₂</th>' : ''}
              ${pollen.length ? '<th>Top pollen</th>' : ''}
            </tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>
    </div>`;

  if (!window.Chart) return; // charts library failed to load; table still shows everything

  const s1 = cssVar('--series-1');
  const s2 = cssVar('--series-2');
  const shade = { night, now, nightColor: cssVar('--night-shade'), nowColor: cssVar('--text') };
  const map2 = (arr, f) => arr.map((v) => (missing(v) ? null : f(v)));
  const r = (n, dp) => Math.round(n * 10 ** dp) / 10 ** dp;
  const pDp = isMetric() ? 1 : 2;

  charts.push(makeChart(document.getElementById('ch-temp'), {
    labels: hours, valueUnit: unit.temp(), decimals: 1, shade,
    datasets: [
      lineSeries('Temperature', map2(temp, (v) => r(conv.temp(v), 1)), s1),
      lineSeries('Feels like', map2(feels, (v) => r(conv.temp(v), 1)), s2),
    ],
  }));
  charts.push(makeChart(document.getElementById('ch-prob'), {
    labels: hours, valueUnit: '%', min: 0, max: 100, shade,
    datasets: [barSeries('Chance of precipitation', prob, s1)],
  }));
  charts.push(makeChart(document.getElementById('ch-precip'), {
    labels: hours, valueUnit: unit.precip(), decimals: pDp, min: 0, suggestedMax: isMetric() ? 1 : 0.04, shade,
    datasets: [barSeries('Precipitation', map2(precip, (v) => r(conv.precip(v), pDp)), s1)],
  }));
  if (hasSnow) {
    charts.push(makeChart(document.getElementById('ch-snow'), {
      labels: hours, valueUnit: unit.snow(), decimals: 1, min: 0, suggestedMax: 1, shade,
      datasets: [barSeries('Snowfall', map2(snow, (v) => r(conv.snow(v), 1)), s1)],
    }));
  }
  charts.push(makeChart(document.getElementById('ch-wind'), {
    labels: hours, valueUnit: unit.speed(), min: 0, shade,
    datasets: [
      lineSeries('Wind speed', map2(wind, (v) => r(conv.speed(v), 1)), s1),
      lineSeries('Gusts', map2(gust, (v) => r(conv.speed(v), 1)), s2),
    ],
  }));
  charts.push(makeChart(document.getElementById('ch-air'), {
    labels: hours, valueUnit: '%', min: 0, max: 100, shade,
    datasets: [
      lineSeries('Humidity', hum, s1),
      lineSeries('Cloud cover', cloud, s2),
    ],
  }));
  if (hasAir) {
    charts.push(makeChart(document.getElementById('ch-aqi'), {
      labels: hours, valueUnit: '', min: 0, suggestedMax: 60, stepSize: 20, shade,
      describe: (v) => aqiBand(v)?.label,
      datasets: [barSeries('European AQI', aqi, s1)],
    }));
    charts.push(makeChart(document.getElementById('ch-pm'), {
      labels: hours, valueUnit: 'µg/m³', decimals: 1, min: 0, shade,
      datasets: [
        lineSeries('PM2.5', pm25, s1),
        lineSeries('PM10', pm10, s2),
      ],
    }));
  }
}

// ---------- Light / dark theme ----------
// Starts from the OS setting; the button flips it for this visit only.
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const themeButton = document.getElementById('theme-toggle');
const isDark = () => {
  const forced = document.documentElement.dataset.theme;
  return forced ? forced === 'dark' : darkQuery.matches;
};
function syncThemeButton() {
  const dark = isDark();
  themeButton.textContent = dark ? '☀️' : '🌙';
  themeButton.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  themeButton.setAttribute('aria-label', themeButton.title);
}
themeButton.addEventListener('click', () => {
  document.documentElement.dataset.theme = isDark() ? 'light' : 'dark';
  syncThemeButton();
  if (selectedDay != null) renderDetail(); // charts read colors when drawn
});
// Re-draw charts in the right colors when the OS switches light/dark.
darkQuery.addEventListener('change', () => {
  syncThemeButton();
  if (selectedDay != null) renderDetail();
});
syncThemeButton();

// ---------- About this place (Wikipedia + Wikidata, loaded on demand) ----------
const aboutModal = document.getElementById('about');
const aboutDialog = aboutModal.querySelector('.modal-dialog');
const aboutCache = new Map(); // "lat,lon" -> Promise<result|null>
let aboutKey = null;          // which spot the open modal is showing
let aboutResult = null;       // last rendered result (re-rendered on unit change)

// Main Wikipedia language per country, for the "local language" fallback when
// the place itself carries no language hint. English is always tried first.
const COUNTRY_LANG = {
  gr: 'el', cy: 'el', ru: 'ru', by: 'be', ua: 'uk', de: 'de', at: 'de', li: 'de', fr: 'fr', mc: 'fr',
  es: 'es', mx: 'es', ar: 'es', co: 'es', cl: 'es', pe: 'es', ve: 'es', ec: 'es', bo: 'es',
  py: 'es', uy: 'es', cu: 'es', gt: 'es', hn: 'es', ni: 'es', cr: 'es', pa: 'es', do: 'es', sv: 'es',
  pt: 'pt', br: 'pt', ao: 'pt', mz: 'pt', it: 'it', sm: 'it', nl: 'nl', pl: 'pl', cz: 'cs', sk: 'sk',
  hu: 'hu', ro: 'ro', md: 'ro', bg: 'bg', rs: 'sr', me: 'sr', hr: 'hr', ba: 'bs', si: 'sl', mk: 'mk',
  al: 'sq', xk: 'sq', tr: 'tr', se: 'sv', no: 'no', dk: 'da', fi: 'fi', is: 'is', ee: 'et', lv: 'lv',
  lt: 'lt', ge: 'ka', am: 'hy', az: 'az', kz: 'kk', uz: 'uz', kg: 'ky', tj: 'tg', tm: 'tk', mn: 'mn',
  cn: 'zh', tw: 'zh', jp: 'ja', kr: 'ko', kp: 'ko', vn: 'vi', th: 'th', la: 'lo', kh: 'km', mm: 'my',
  id: 'id', my: 'ms', ph: 'tl', ir: 'fa', af: 'fa', iq: 'ar', sa: 'ar', ae: 'ar', qa: 'ar', kw: 'ar',
  bh: 'ar', om: 'ar', ye: 'ar', jo: 'ar', sy: 'ar', lb: 'ar', eg: 'ar', ly: 'ar', tn: 'ar', dz: 'ar',
  ma: 'ar', sd: 'ar', il: 'he', in: 'hi', pk: 'ur', bd: 'bn', np: 'ne', lk: 'si', et: 'am', so: 'so',
};

const normName = (s) => ` ${(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
function languageName(code) {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code; } catch (_) { return code; }
}

// Fetch with one retry on a temporary failure (busy / rate-limited / network
// blip). Without it, a hiccup silently looks like "no articles here".
async function fetchRetry(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url);
      if ((res.status === 429 || res.status >= 500) && attempt === 0) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      if (attempt > 0) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

async function wikiApi(lang, params) {
  if (!/^[a-z][a-z0-9-]*$/.test(lang)) throw new Error(`Unexpected wiki language "${lang}"`);
  const q = new URLSearchParams({ ...params, format: 'json', formatversion: '2', origin: '*' });
  const res = await fetchRetry(`https://${lang}.wikipedia.org/w/api.php?${q}`);
  if (!res.ok) throw new Error(`Wikipedia returned ${res.status}`);
  return res.json();
}

// withClaims=false fetches only the article links: a country's full entry is ~1 MB.
async function wikidataEntity(qid, withClaims = true) {
  if (!qid) return null;
  const q = new URLSearchParams({
    action: 'wbgetentities', ids: qid, props: withClaims ? 'sitelinks|claims|labels|aliases' : 'sitelinks', format: 'json', origin: '*',
  });
  const res = await fetchRetry(`https://www.wikidata.org/w/api.php?${q}`);
  if (!res.ok) throw new Error(`Wikidata returned ${res.status}`);
  const e = (await res.json()).entities?.[qid];
  return e && !('missing' in e) ? e : null;
}

// Best statement for a property: the most recent one (by its P585 "point in
// time"), preferring "preferred" rank on ties. Rank alone isn't enough — e.g.
// Yakutsk's preferred population is from 2018 while a 2021 census exists.
function bestClaim(entity, pid) {
  const all = (entity?.claims?.[pid] || []).filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue);
  if (!all.length) return null;
  const when = (c) => c.qualifiers?.P585?.[0]?.datavalue?.value?.time || '';
  const pref = (c) => (c.rank === 'preferred' ? 1 : 0);
  return all.slice().sort((a, b) => when(b).localeCompare(when(a)) || pref(b) - pref(a))[0];
}

function entityFacts(entity) {
  const facts = {};
  const pop = bestClaim(entity, 'P1082');
  if (pop) {
    facts.population = Number(pop.mainsnak.datavalue.value.amount);
    const t = pop.qualifiers?.P585?.[0]?.datavalue?.value?.time;
    if (t) facts.populationYear = t.slice(1, 5);
  }
  const elev = bestClaim(entity, 'P2044');
  if (elev) {
    const v = elev.mainsnak.datavalue.value;
    const n = Number(v.amount);
    if (/Q11573$/.test(v.unit)) facts.elevationM = n;          // metre
    else if (/Q3710$/.test(v.unit)) facts.elevationM = n * 0.3048; // foot
  }
  const img = bestClaim(entity, 'P18');
  if (img) facts.image = img.mainsnak.datavalue.value;
  return facts;
}

// Local languages to try after English: the country's main language first,
// then the language the map data links to (which is sometimes an odd one,
// e.g. Tajik for a Russian village).
const localLangs = (p, cc) => [...new Set([COUNTRY_LANG[cc], p?.wikiLang].filter(Boolean))];

// The map data occasionally links a place to the wrong Wikidata item (e.g.
// "Tesker" in Niger -> Dakoro Department, ~500 km away). Accept the article if
//  - its title shares one of the place's names, or
//  - one of Wikidata's own names for the item (any language) matches one of the
//    map's names (e.g. "Мамско-Чуйский район" for "Mamsko-Chuysky District"), or
//  - it lies within 100 km of the click.
async function plausibleArticle(a, p, lat, lon) {
  const mapNames = (p.allNames || p.names || []).map(coreName).filter((c) => c.length >= 3);
  const t = ` ${coreName(a.title)} `;
  if (mapNames.some((c) => t.includes(` ${c} `))) return true;
  const e = a.entity;
  if (e) {
    const wdNames = [
      ...Object.values(e.labels || {}).map((l) => l.value),
      ...Object.values(e.aliases || {}).flat().map((l) => l.value),
    ].map(coreName);
    if (wdNames.some((w) => mapNames.includes(w))) return true;
  }
  const j = await wikiApi(a.lang, {
    action: 'query', prop: 'coordinates', coprimary: 'primary', titles: a.title, redirects: '1',
  }).catch(() => null);
  const c = j?.query?.pages?.[0]?.coordinates?.[0];
  return !c || distanceM(lat, lon, c.lat, c.lon) <= 100000;
}

// The article for one place's tags: English, else a local-language one.
async function articleForPlace(p, cc, lat, lon) {
  let a = null;
  if (p.qid) {
    const entity = await wikidataEntity(p.qid, !p.coarse).catch(() => null);
    const links = entity?.sitelinks || {};
    if (links.enwiki) a = { lang: 'en', title: links.enwiki.title, entity };
    else {
      for (const lang of localLangs(p, cc)) {
        const local = links[`${lang.replace(/-/g, '_')}wiki`];
        if (local) { a = { lang, title: local.title, entity }; break; }
      }
    }
  } else if (p.wikiLang && p.wikiTitle) {
    // Only a Wikipedia tag: look for an English version, then the country's language.
    const j = await wikiApi(p.wikiLang, {
      action: 'query', prop: 'langlinks', lllimit: 'max', titles: p.wikiTitle, redirects: '1',
    }).catch(() => null);
    const page = j?.query?.pages?.[0];
    // The map data can point at a page that doesn't exist (e.g. "pt:Pante-Macassar",
    // the real one is "Pante Macassar"): then move on to the other fallbacks.
    if (!page || page.missing || page.invalid) return null;
    const links = page.langlinks || [];
    const find = (lang) => links.find((l) => l.lang === lang)?.title;
    const country = COUNTRY_LANG[cc];
    if (find('en')) a = { lang: 'en', title: find('en') };
    else if (country && country !== p.wikiLang && find(country)) a = { lang: country, title: find(country) };
    else a = { lang: p.wikiLang, title: page.title };
  }
  if (a && !p.coarse && !(await plausibleArticle(a, p, lat, lon))) return null;
  return a;
}

// Great-circle distance in metres.
function distanceM(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(a));
}

// Places the map data doesn't link to Wikidata (e.g. Florencia, Colombia):
// search Wikipedia by name, accepting only an article whose title carries the
// name and whose coordinates are within 50 km of the click.
// Generic administrative words that aren't part of a place's actual name
// ("Tazhong Town" -> "Tazhong", "Municipal Unit of Lerna" -> "Lerna").
const ADMIN_WORDS = /\b(municipal unit of|municipality of|rural district|subdistrict|district|township|town|village|municipality|county|city|commune|parish|rayon|prefecture)\b/g;
const coreName = (name) => normName(name).replace(ADMIN_WORDS, ' ').replace(/\s+/g, ' ').trim();

async function searchByName(lat, lon, names, langs, context = '') {
  // "Florencia" alone returns actresses; "Florencia Caquetá" returns the city.
  const queries = names.flatMap((name) => (context ? [[name, `${name} ${context}`], [name, name]] : [[name, name]]));
  for (const lang of langs) {
    // Keep the best match across all queries: "Warsaw Masovian Voivodeship"
    // finds "Warsaw Voivodeship (1975–1998)", plain "Warsaw" finds "Warsaw".
    let best = null;
    for (const [name, query] of queries) {
      const n = ` ${coreName(name)} `;
      if (n.trim().length < 3) continue;
      const j = await wikiApi(lang, {
        action: 'query', generator: 'search', gsrsearch: query, gsrlimit: '10', gsrnamespace: '0',
        prop: 'coordinates', coprimary: 'primary',
      }).catch(() => null);
      // Rank: the name itself ("Tashkent", "New York City"), then "Name, Region" /
      // "Name (…)" titles ("Florencia, Caquetá"), then anything containing the
      // name — so "New York Stock Exchange" can't win just by being closest.
      const rank = (title) => {
        if (coreName(title) === n.trim()) return 0;
        if (new RegExp(`^\\s*${n.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[,(]`).test(title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''))) return 1;
        return 2;
      };
      const hits = (j?.query?.pages || [])
        .filter((p) => p.coordinates?.[0] && normName(p.title).includes(n))
        .map((p) => ({ title: p.title, rank: rank(p.title), dist: distanceM(lat, lon, p.coordinates[0].lat, p.coordinates[0].lon) }))
        .filter((h) => h.dist <= 50000)
        .sort((a, b) => a.rank - b.rank || a.dist - b.dist);
      if (hits.length && (!best || hits[0].rank < best.rank)) best = { lang, ...hits[0] };
      if (best?.rank === 0) return best;
    }
    if (best) return best;
  }
  return null;
}

// Decide which article describes the clicked spot:
//  0. a click inside a city (district / neighbourhood): the city, with the part as a link
//  1. the exact place's own article (village, town, ...)
//  2. a nearby article whose title matches the place's name, or a name search
//  3. the containing town/city, or the wider area's article — zoomed-in clicks
//  4. the nearest article within 10 km
//  5. the region (state / province) as a last resort
async function chooseArticle(lat, lon, geo) {
  const cc = geo?.cc;
  const langs = ['en', ...localLangs(geo?.place, cc)].filter((l, i, arr) => arr.indexOf(l) === i);

  // Nearby articles (10 km), fetched once and reused by several steps. A title
  // matching a known name wins over a merely closer one ("Tikopia" beats
  // "Tikopia language" at 0 m).
  let nearby;
  const nearbyHits = async () => {
    if (nearby) return nearby;
    nearby = [];
    for (const lang of langs) {
      const j = await wikiApi(lang, {
        action: 'query', list: 'geosearch', gscoord: `${lat}|${lon}`, gsradius: '10000', gslimit: '20', gsprop: 'dim|type',
      }).catch(() => null);
      const hits = j?.query?.geosearch || [];
      if (hits.length) { nearby = hits.map((h) => ({ ...h, lang })); break; }
    }
    return nearby;
  };
  const bestMatch = (hits, names) => {
    const ns = names.map(normName);
    const score = (title) => {
      const t = normName(title);
      if (ns.includes(t)) return 0;
      if (ns.some((n) => n.includes(t))) return 1;
      return 2;
    };
    const sorted = hits.slice().sort((a, b) => score(a.title) - score(b.title) || a.dist - b.dist);
    return sorted.length ? { hit: sorted[0], matched: score(sorted[0].title) < 2 } : null;
  };
  // Without a name match: among articles close to the nearest one, prefer the
  // biggest feature (a mountain or island over a museum or statue), then the
  // nearest, and on an exact tie the shortest title — so "Mount Everest" beats
  // "1963 American Mount Everest expedition" (same spot), and "McMurdo Station"
  // (185 m) beats "Icestock" (239 m).
  const bestNearby = (hits) => {
    if (!hits.length) return null;
    // Countries (incl. historic ones like "Gran Colombia") are pinned to their
    // capital, and events ("2003 El Nogal Club bombing") aren't places — neither
    // is a "nearby" answer.
    const usable = hits.filter((h) => h.type !== 'country' && h.type !== 'event');
    if (!usable.length) return null;
    const nearestUsable = Math.min(...usable.map((h) => h.dist));
    const close = usable.filter((h) => h.dist <= Math.max(500, nearestUsable * 2));
    // Features over 50 km across (regions, states) get no size bonus either.
    const dim = (h) => { const d = Number.parseFloat(h.dim) || 0; return d > 50000 ? 0 : d; };
    return close.sort((a, b) => dim(b) - dim(a) || a.dist - b.dist || a.title.length - b.title.length)[0];
  };

  // 0. Clicked inside a city: people mean the city ("Tashkent", not "Mirabad
  //    District"). The district's own article stays one click away.
  if (geo?.inCity) {
    const m = bestMatch(await nearbyHits(), geo.parentNames);
    const city = m?.matched ? { lang: m.hit.lang, title: m.hit.title }
      : await searchByName(lat, lon, geo.parentNames, langs, geo.stateName);
    if (city) {
      const sub = geo.place ? await articleForPlace(geo.place, cc, lat, lon).catch(() => null) : null;
      return { lang: city.lang, title: city.title, kind: 'city', subName: geo.subName, sub: geo.subName ? sub : null };
    }
  }

  // 1. The exact place's own article.
  if (geo?.place && !geo.place.coarse) {
    const a = await articleForPlace(geo.place, cc, lat, lon);
    if (a) return { ...a, kind: 'place' };
  }

  const ownNames = geo?.place?.coarse ? [] : (geo?.names || []);
  const own = bestMatch(await nearbyHits(), ownNames);
  if (own?.matched) return { lang: own.hit.lang, title: own.hit.title, kind: 'place', dist: own.hit.dist };

  // The place has a name but no Wikidata link: search for it by name.
  if (ownNames.length && !geo.place?.qid) {
    const s = await searchByName(lat, lon, ownNames, langs, geo.stateName);
    if (s) return { lang: s.lang, title: s.title, kind: 'place', dist: s.dist };
  }

  // The containing town/city named in the panel, e.g. Longyearbyen.
  if (geo?.parentNames?.length) {
    const m = bestMatch(await nearbyHits(), geo.parentNames);
    if (m?.matched) {
      return { lang: m.hit.lang, title: m.hit.title, kind: geo.place ? 'wider' : 'place', narrowName: geo.place?.name, dist: m.hit.dist };
    }
  }

  if (geo && geo.zoom > 10) {
    const wider = placeTags(await nominatimReverse(lat, lon, 10).catch(() => null));
    if (wider && !wider.coarse && (!geo.place || wider.qid !== geo.place.qid)) {
      const a = await articleForPlace(wider, cc, lat, lon);
      if (a) return { ...a, kind: geo.place ? 'wider' : 'place', narrowName: geo.place?.name };
      const m = bestMatch(await nearbyHits(), wider.names);
      if (m?.matched) {
        return { lang: m.hit.lang, title: m.hit.title, kind: geo.place ? 'wider' : 'place', narrowName: geo.place?.name, dist: m.hit.dist };
      }
    }
  }

  const near = bestNearby(await nearbyHits());
  if (near) return { lang: near.lang, title: near.title, kind: 'nearby', dist: near.dist };

  // Last resort on land: the state / province the spot lies in.
  if (geo) {
    const region = geo.place?.coarse ? geo.place : placeTags(await nominatimReverse(lat, lon, 5).catch(() => null));
    if (region) {
      const a = await articleForPlace(region, cc, lat, lon);
      if (a) return { ...a, kind: 'region' };
    }
  }
  return null;
}

async function imageCredit(lang, file) {
  const j = await wikiApi(lang, {
    action: 'query', titles: `File:${file}`, prop: 'imageinfo', iiprop: 'extmetadata|url',
    iiextmetadatafilter: 'Artist|LicenseShortName',
  }).catch(() => null);
  const ii = j?.query?.pages?.[0]?.imageinfo?.[0];
  if (!ii) return null;
  const meta = ii.extmetadata || {};
  // Artist is HTML; keep only its text.
  const artist = meta.Artist?.value
    ? new DOMParser().parseFromString(meta.Artist.value, 'text/html').body.textContent.trim().replace(/\s+/g, ' ')
    : '';
  return { artist: artist.slice(0, 120), license: meta.LicenseShortName?.value || '', page: ii.descriptionurl };
}

async function fetchAbout(lat, lon, geo) {
  const pick = await chooseArticle(lat, lon, geo);
  if (!pick) return null;

  // A local-language pick may have an English version the earlier steps
  // couldn't see (e.g. the map says "Hà Nội", the English article is "Hanoi").
  if (pick.lang !== 'en') {
    const ll = await wikiApi(pick.lang, {
      action: 'query', prop: 'langlinks', lllang: 'en', titles: pick.title, redirects: '1',
    }).catch(() => null);
    const en = ll?.query?.pages?.[0]?.langlinks?.[0]?.title;
    if (en) { pick.lang = 'en'; pick.title = en; pick.entity = null; }
  }

  const j = await wikiApi(pick.lang, {
    action: 'query', prop: 'extracts|pageimages|info|pageprops', exintro: '1', explaintext: '1',
    piprop: 'thumbnail|name', pithumbsize: '1000', inprop: 'url', ppprop: 'wikibase_item',
    titles: pick.title, redirects: '1',
  });
  const page = j.query?.pages?.[0];
  if (!page || page.missing || !page.extract) return null;

  // Facts (and a fallback photo) come from the article's Wikidata item.
  // (Skipped for whole regions: their population isn't about the spot, and a
  // country's full Wikidata entry is ~1 MB.)
  const qid = page.pageprops?.wikibase_item;
  const entity = pick.kind === 'region' ? null
    : pick.entity && pick.entity.id === qid && pick.entity.claims ? pick.entity
    : await wikidataEntity(qid).catch(() => null);
  const facts = entityFacts(entity);

  // Photo: the article's main image unless it is an SVG (maps, flags, coats of
  // arms), then Wikidata's image, else none.
  const isPhoto = (f) => f && !/\.svg$/i.test(f);
  let file = null, src = null;
  if (isPhoto(page.pageimage) && page.thumbnail) { file = page.pageimage; src = page.thumbnail.source; }
  else if (isPhoto(facts.image)) {
    file = facts.image;
    src = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=1000`;
  }
  const credit = file ? await imageCredit(pick.lang, file) : null;

  return {
    title: page.title,
    url: page.fullurl,
    lang: pick.lang,
    kind: pick.kind,
    dist: pick.dist,
    narrowName: pick.narrowName,
    subName: pick.subName, // the district / neighbourhood clicked, when showing its city
    sub: pick.sub,         // its own article ({ lang, title }), if it has one
    // Plain-text extracts leave empty brackets where pronunciation guides were
    // ("Tashkent ( ), also spelled…"); drop those.
    paragraphs: page.extract.split('\n')
      .map((p) => p.replace(/\s*\((?:\s|[;,])*\)/g, '').replace(/\s+([,.;])/g, '$1').trim())
      .filter(Boolean),
    photo: src ? { src, credit } : null,
    facts,
  };
}

function openAbout() {
  if (!state) return;
  const key = `${state.lat.toFixed(4)},${state.lon.toFixed(4)},${state.geo?.zoom}`;
  aboutKey = key;
  aboutResult = null;
  aboutModal.hidden = false;
  document.body.classList.add('modal-open');
  aboutDialog.innerHTML = `
    ${closeButton()}
    <div class="status"><div class="spinner"></div>Looking up ${escapeHtml(state.place || 'this spot')}…</div>`;
  aboutDialog.querySelector('.modal-close').focus();

  if (!aboutCache.has(key)) aboutCache.set(key, fetchAbout(state.lat, state.lon, state.geo));
  aboutCache.get(key).then((result) => {
    if (aboutKey !== key || aboutModal.hidden) return; // closed or moved on meanwhile
    aboutResult = result;
    renderAbout();
  }).catch((err) => {
    aboutCache.delete(key); // allow a retry
    if (aboutKey !== key || aboutModal.hidden) return;
    aboutDialog.innerHTML = `
      ${closeButton()}
      <div class="status error">Couldn't load information: ${escapeHtml(err.message)}<br><br>
        <button type="button" class="about-btn" data-retry>Try again</button></div>`;
  });
}

function closeAbout() {
  if (aboutModal.hidden) return;
  aboutModal.hidden = true;
  aboutKey = null;
  aboutResult = null;
  aboutDialog.innerHTML = '';
  document.body.classList.remove('modal-open');
  document.getElementById('about-btn')?.focus({ preventScroll: true });
}

const closeButton = () => '<button type="button" class="icon-btn modal-close" data-close aria-label="Close">✕</button>';

function renderAbout() {
  const r = aboutResult;
  const where = state.geo?.region || '';
  if (!r) {
    aboutDialog.innerHTML = `
      ${closeButton()}
      <div class="about-body about-empty">
        <div class="empty-icon">🌊</div>
        <h2 id="about-title">No information about this spot</h2>
        <p class="muted">There's no Wikipedia article for this place or anywhere within 10 km${where ? ` (${escapeHtml(where)})` : ''}.
        It may be open water or a very remote area.</p>
      </div>`;
    return;
  }

  const tags = [];
  if (r.kind === 'nearby') tags.push(`📍 Nearby · ${r.dist < 1000 ? `${Math.round(r.dist)} m` : `${round1(r.dist / 1000)} km`} away`);
  if (r.kind === 'wider') tags.push(`🔎 No article for ${escapeHtml(r.narrowName || 'this spot')} · showing the wider area`);
  if (r.kind === 'region') tags.push('🗺️ Nothing more specific found · showing the region');
  if (r.kind === 'city' && r.subName) {
    let link = '';
    if (r.sub) {
      const href = `https://${r.sub.lang}.wikipedia.org/wiki/${encodeURIComponent(r.sub.title.replace(/ /g, '_'))}`;
      const inLang = r.sub.lang !== 'en' ? ` (in ${escapeHtml(languageName(r.sub.lang))})` : '';
      link = ` · <a href="${escapeHtml(href)}" target="_blank" rel="noopener">read about it${inLang}</a>`;
    }
    tags.push(`📍 You clicked in ${escapeHtml(r.subName)}${link}`);
  }
  if (r.lang !== 'en') tags.push(`🌐 Only available in ${escapeHtml(languageName(r.lang))}`);

  const f = r.facts;
  const factTiles = [];
  if (f.population) {
    factTiles.push(`<div class="stat"><div class="label">Population</div><div class="value">${f.population.toLocaleString('en-US')}</div>${f.populationYear ? `<div class="sub">${f.populationYear}</div>` : ''}</div>`);
  }
  if (!missing(f.elevationM)) {
    const elev = isMetric() ? `${Math.round(f.elevationM).toLocaleString('en-US')} m` : `${Math.round(f.elevationM / 0.3048).toLocaleString('en-US')} ft`;
    factTiles.push(`<div class="stat"><div class="label">Elevation</div><div class="value">${elev}</div></div>`);
  }

  // Keep it postcard-sized: up to 3 paragraphs / ~1200 characters.
  const paras = [];
  let total = 0;
  for (const p of r.paragraphs) {
    if (paras.length && (paras.length >= 3 || total + p.length > 1200)) break;
    paras.push(p);
    total += p.length;
  }

  const c = r.photo?.credit;
  const creditHtml = c
    ? `Photo${c.artist ? `: ${escapeHtml(c.artist)}` : ''}${c.license ? ` · ${escapeHtml(c.license)}` : ''} ·
       <a href="${escapeHtml(c.page)}" target="_blank" rel="noopener">source</a>`
    : 'Photo: Wikimedia Commons';

  aboutDialog.innerHTML = `
    ${closeButton()}
    ${r.photo ? `
      <figure class="about-photo">
        <img src="${escapeHtml(r.photo.src)}" alt="${escapeHtml(r.title)}">
        <figcaption>${creditHtml}</figcaption>
      </figure>` : ''}
    <div class="about-body">
      ${tags.length ? `<div class="about-tags">${tags.map((t) => `<span class="badge">${t}</span>`).join('')}</div>` : ''}
      <h2 id="about-title" lang="${escapeHtml(r.lang)}">${escapeHtml(r.title)}</h2>
      ${where ? `<div class="coords">${escapeHtml(where)}</div>` : ''}
      <div class="about-text" lang="${escapeHtml(r.lang)}">${paras.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}</div>
      ${factTiles.length ? `<div class="stats about-facts">${factTiles.join('')}</div>` : ''}
      <div class="about-footer">
        <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener">Read more on Wikipedia →</a>
        <span class="muted">Text from Wikipedia, CC BY-SA</span>
      </div>
    </div>`;
  // Hide the photo block if the image fails to load.
  aboutDialog.querySelector('.about-photo img')?.addEventListener('error', (e) => e.target.closest('.about-photo').remove());
}

aboutModal.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeAbout();
  else if (e.target.closest('[data-retry]')) openAbout();
});

// ---------- Local radio (Radio Browser directory, https streams only) ----------
// Stations come from radio-browser.info (free, community-run, no key). Only
// encrypted https streams in formats browsers play natively are used, so
// nobody on the network can see or alter what you listen to. The player is
// docked in the panel and keeps playing while you explore the map.
const RADIO_SERVERS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info'];
const RADIO_CODECS = new Set(['MP3', 'AAC', 'AAC+', 'OGG']);
const radioEl = document.getElementById('radio');
const radioAudio = new Audio();
radioAudio.preload = 'none';
radioAudio.volume = 0.8;
const radioState = {
  stations: [], index: -1, scope: '', fromPlace: '', loading: false,
  failed: new Set(), // stations that failed during this list, skipped by "next"
  stallTimer: null, message: '',
};

// Query the directory, trying the other mirror if one is down.
async function radioApi(path) {
  const servers = RADIO_SERVERS.slice().sort(() => Math.random() - 0.5);
  let lastErr;
  for (const host of servers) {
    try {
      const res = await fetchRetry(`https://${host}/json/${path}`);
      if (res.ok) return await res.json();
      lastErr = new Error(`Radio Browser returned ${res.status}`);
    } catch (err) { lastErr = err; }
  }
  throw lastErr || new Error('Radio Browser is unreachable');
}

const playableStation = (s) => s.lastcheckok === 1 && !s.hls && RADIO_CODECS.has(s.codec)
  && typeof s.url_resolved === 'string' && s.url_resolved.startsWith('https://');

// Stations for a spot: within 50 km, else 250 km, else the country's most popular.
async function findStations(lat, lon, cc) {
  const common = 'hidebroken=true&order=clickcount&reverse=true&limit=100';
  const tiers = [
    { scope: 'nearby', path: `stations/search?geo_lat=${lat}&geo_long=${lon}&geo_distance=50000&${common}` },
    { scope: 'region', path: `stations/search?geo_lat=${lat}&geo_long=${lon}&geo_distance=250000&${common}` },
  ];
  if (/^[a-z]{2}$/.test(cc || '')) tiers.push({ scope: 'country', path: `stations/search?countrycode=${cc.toUpperCase()}&${common}` });
  for (const tier of tiers) {
    const list = (await radioApi(tier.path)).filter(playableStation);
    // Drop duplicates (the same station is often listed several times).
    const seen = new Set();
    const unique = list.filter((s) => {
      const key = normName(s.name) + '|' + s.url_resolved.replace(/[?#].*$/, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (unique.length) return { scope: tier.scope, stations: unique.slice(0, 6) };
  }
  return { scope: 'none', stations: [] };
}

function stationWhere(s) {
  const parts = [s.state, s.country].map((p) => (p || '').trim()).filter(Boolean);
  return parts.join(', ');
}
function stationTags(s) {
  return (s.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 2).join(' · ');
}

async function listenHere() {
  if (!state) return;
  const fromPlace = state.place || 'this spot';
  radioState.loading = true;
  radioState.message = '';
  radioEl.hidden = false;
  renderRadio(`Looking for radio stations near ${escapeHtml(fromPlace)}…`);
  try {
    const found = await findStations(state.lat.toFixed(4), state.lon.toFixed(4), state.geo?.cc);
    radioState.loading = false;
    if (!found.stations.length) {
      // If a station is genuinely playing, keep it and just say nothing was
      // found here; otherwise show the message on its own.
      radioState.message = `No radio stations found near ${fromPlace}.`;
      if (radioState.index >= 0 && radioAudio.getAttribute('src')) renderRadio();
      else renderRadio(escapeHtml(radioState.message), true);
      return;
    }
    radioState.stations = found.stations;
    radioState.scope = found.scope;
    radioState.fromPlace = fromPlace;
    radioState.failed = new Set();
    playStation(0);
  } catch (err) {
    radioState.loading = false;
    radioState.message = `Couldn't reach the radio directory (${err.message}).`;
    if (radioState.index >= 0 && radioAudio.getAttribute('src')) renderRadio();
    else renderRadio(escapeHtml(radioState.message), true);
  }
}

function playStation(i) {
  const s = radioState.stations[i];
  if (!s) return;
  radioState.index = i;
  radioState.message = '';
  clearTimeout(radioState.stallTimer);
  radioAudio.src = s.url_resolved;
  radioAudio.play().catch(() => {}); // failures arrive as 'error' events
  // A stream that hasn't started after 12 s is treated as dead.
  radioState.stallTimer = setTimeout(() => {
    if (radioAudio.paused || radioAudio.readyState < 3) stationFailed();
  }, 12000);
  // Radio Browser counts plays to rank stations; this is their requested etiquette.
  radioApi(`url/${encodeURIComponent(s.stationuuid)}`).catch(() => {});
  if ('mediaSession' in navigator && window.MediaMetadata) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: s.name.trim(), artist: stationWhere(s), album: 'World Weather · local radio' });
  }
  renderRadio();
}

function stationFailed() {
  clearTimeout(radioState.stallTimer);
  const s = radioState.stations[radioState.index];
  if (!s) return;
  radioState.failed.add(radioState.index);
  const next = radioState.stations.findIndex((_, k) => !radioState.failed.has(k));
  if (next >= 0) {
    playStation(next);
    radioState.message = `“${s.name.trim()}” couldn't be played — switched to the next station.`;
  } else {
    // Nothing left to try: back to a clean "nothing playing" state.
    radioAudio.removeAttribute('src');
    radioAudio.load();
    radioState.index = -1;
    radioState.message = 'None of these stations could be played right now. Try again later, or press Listen at another place.';
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  }
  renderRadio();
}

function nextStation() {
  const n = radioState.stations.length;
  if (!n) return;
  for (let step = 1; step <= n; step++) {
    const k = (radioState.index + step) % n;
    if (!radioState.failed.has(k) || step === n) { playStation(k); return; }
  }
}

function stopRadio() {
  clearTimeout(radioState.stallTimer);
  radioAudio.pause();
  radioAudio.removeAttribute('src');
  radioAudio.load();
  Object.assign(radioState, { stations: [], index: -1, scope: '', fromPlace: '', failed: new Set(), message: '' });
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  radioEl.hidden = true;
  radioEl.innerHTML = '';
}

radioAudio.addEventListener('playing', () => { clearTimeout(radioState.stallTimer); renderRadio(); });
radioAudio.addEventListener('pause', () => renderRadio());
radioAudio.addEventListener('error', () => { if (radioAudio.getAttribute('src')) stationFailed(); });

function renderRadio(statusHtml = '', isError = false) {
  if (radioEl.hidden) return;
  const listWasOpen = !!radioEl.querySelector('.radio-list')?.open; // keep the station list open across redraws
  const s = radioState.stations[radioState.index];
  if (!s) {
    // Nothing playing: show the given status, else the last message (so a
    // redraw from e.g. the browser's 'pause' event doesn't wipe it).
    const text = statusHtml || (radioState.message ? escapeHtml(radioState.message) : '');
    const err = isError || (!statusHtml && !!radioState.message);
    radioEl.innerHTML = `
      <div class="radio-head"><span class="radio-title">📻 Local radio</span>
        <button type="button" class="icon-btn radio-close" data-radio="close" aria-label="Close radio">✕</button></div>
      <div class="status${err ? ' error' : ''} radio-status">${text || (radioState.loading ? '<div class="spinner"></div>' : '')}</div>`;
    return;
  }
  const playing = !radioAudio.paused && radioAudio.readyState >= 3;
  const scopeNote = {
    nearby: `Stations near ${escapeHtml(radioState.fromPlace)}`,
    region: `No stations close by · within 250 km of ${escapeHtml(radioState.fromPlace)}`,
    country: `No stations close by · popular in ${escapeHtml(s.country || 'this country')}`,
  }[radioState.scope] || '';
  const list = radioState.stations.map((st, k) => `
      <li><button type="button" data-radio="pick" data-k="${k}" class="${k === radioState.index ? 'current' : ''}${radioState.failed.has(k) ? ' failed' : ''}">
        <span class="st-name">${escapeHtml(st.name.trim())}</span>
        <span class="st-meta">${escapeHtml([stationWhere(st), stationTags(st)].filter(Boolean).join(' · '))}${radioState.failed.has(k) ? ' · unavailable' : ''}</span>
      </button></li>`).join('');
  radioEl.innerHTML = `
    <div class="radio-head">
      <span class="radio-title">📻 ${playing ? 'Now playing' : radioAudio.paused && radioAudio.getAttribute('src') && radioAudio.readyState >= 3 ? 'Paused' : 'Connecting…'}</span>
      <button type="button" class="icon-btn radio-close" data-radio="close" aria-label="Stop and close radio">✕</button>
    </div>
    <div class="radio-now">
      <button type="button" class="radio-play" data-radio="toggle" aria-label="${playing ? 'Pause' : 'Play'}">${playing ? '⏸' : '▶'}</button>
      <div class="radio-info">
        <div class="radio-name">${escapeHtml(s.name.trim())}</div>
        <div class="radio-where">${escapeHtml([stationWhere(s), stationTags(s)].filter(Boolean).join(' · '))}</div>
      </div>
      <button type="button" class="icon-btn" data-radio="next" aria-label="Next station" title="Next station">⏭</button>
    </div>
    <label class="radio-volume">🔈 <input type="range" min="0" max="1" step="0.05" value="${radioAudio.volume}" data-radio="volume" aria-label="Volume"> 🔊</label>
    ${radioState.message ? `<div class="radio-message">${escapeHtml(radioState.message)}</div>` : ''}
    <details class="radio-list"${listWasOpen ? ' open' : ''}${radioState.stations.length > 1 ? '' : ' hidden'}>
      <summary>${scopeNote} (${radioState.stations.length})</summary>
      <ul>${list}</ul>
    </details>`;
}

radioEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-radio]');
  if (!btn) return;
  const action = btn.dataset.radio;
  if (action === 'close') stopRadio();
  else if (action === 'next') nextStation();
  else if (action === 'pick') { radioState.failed.delete(Number(btn.dataset.k)); playStation(Number(btn.dataset.k)); }
  else if (action === 'toggle') {
    if (radioAudio.paused) radioAudio.play().catch(() => stationFailed());
    else radioAudio.pause();
  }
});
radioEl.addEventListener('input', (e) => {
  if (e.target.dataset.radio === 'volume') radioAudio.volume = Number(e.target.value);
});

// ---------- Unit toggle ----------
const unitButtons = document.querySelectorAll('.unit-toggle button');
function syncUnitButtons() {
  unitButtons.forEach((b) => b.classList.toggle('active', b.dataset.units === units));
}
unitButtons.forEach((btn) => btn.addEventListener('click', () => {
  units = btn.dataset.units;
  try { localStorage.setItem(UNITS_KEY, units); } catch (_) { /* ignore */ }
  syncUnitButtons();
  render(); // values are converted client-side, no refetch needed
  if (selectedDay != null) renderDetail();
  if (!aboutModal.hidden && aboutKey) {
    // the "About" modal shows elevation in m / ft
    aboutCache.get(aboutKey)?.then((r) => { if (aboutResult === r && !aboutModal.hidden) renderAbout(); });
  }
}));
syncUnitButtons();
