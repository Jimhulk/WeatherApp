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

let marker = null;
map.on('click', (e) => {
  const { lat, lng } = e.latlng.wrap();
  if (marker) marker.setLatLng(e.latlng);
  else marker = L.marker(e.latlng).addTo(map);
  loadLocation(lat, lng);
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
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,rain_sum,snowfall_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,uv_index_max,sunrise,sunset,daylight_duration',
    timezone: 'auto',
    forecast_days: '7',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal });
  if (!res.ok) throw new Error(`Weather service returned ${res.status}`);
  return res.json();
}

async function fetchPlaceName(lat, lon, signal) {
  try {
    const params = new URLSearchParams({ format: 'jsonv2', lat, lon, zoom: '10', 'accept-language': 'en' });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, { signal });
    if (!res.ok) return null;
    const j = await res.json();
    if (j.error || !j.address) return null;
    const a = j.address;
    const local = a.city || a.town || a.village || a.hamlet || a.municipality || a.county;
    return [local, a.state, a.country].filter(Boolean).join(', ') || j.display_name || null;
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
      hourly: `european_aqi,${POLLUTANTS.map(([k]) => k).join(',')},${subIndices},${POLLEN.map(([k]) => k).join(',')}`,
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

async function loadLocation(lat, lon) {
  if (controller) controller.abort();
  controller = new AbortController();
  const { signal } = controller;

  closeDay();
  content.innerHTML = '<div class="status"><div class="spinner"></div>Loading weather…</div>';
  try {
    const [data, place, air] = await Promise.all([
      fetchWeather(lat, lon, signal),
      fetchPlaceName(lat, lon, signal),
      fetchAirQuality(lat, lon, signal),
    ]);
    state = { lat, lon, place, data, air };
    render();
  } catch (err) {
    if (err.name === 'AbortError') return;
    content.innerHTML = `<div class="status error">Couldn't load weather: ${escapeHtml(err.message)}</div>`;
  }
}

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
      ${stat('Sunrise', timeOf(d.sunrise[0]))}
      ${stat('Sunset', timeOf(d.sunset[0]))}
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
  if (e.key === 'Escape' && selectedDay != null) closeDay();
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
  const dlText = missing(daylight) ? '–' : `${Math.floor(daylight / 3600)}h ${Math.round((daylight % 3600) / 60)}m`;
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
    tile('Daylight', dlText, sr && ss ? `${timeOf(sr)} – ${timeOf(ss)}` : ''),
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
}));
syncUnitButtons();
