// The side panel: place name, current weather, air quality and the 7-day forecast.
import { app } from './state.js';
import { missing, round1, escapeHtml, timeOf, parseDate, sunInfo } from './util.js';
import { fmt, compass, windArrow } from './format.js';
import { weatherInfo, FREEZING_CODES } from './weather-codes.js';
import { aqiBand, aqiBadge, dailyWorstAqi } from './air.js';
import { videoSearch } from './videos.js';

export const content = document.getElementById('content');

export function showLoading() {
  content.innerHTML = '<div class="status"><div class="spinner"></div>Loading weather…</div>';
}
export function showLoadError(message) {
  content.innerHTML = `<div class="status error">Couldn't load weather: ${escapeHtml(message)}<br><br>
      <button type="button" class="about-btn" id="retry-weather">Try again</button></div>`;
}

// The place name to show. When the map service was too busy to give one, say
// so: "Unnamed location" would look like a spot without a name.
export const placeTitle = (state) => state.place || (state.placeBusy ? 'Place name unavailable' : 'Unnamed location');

export function dailyMeans(hourly, dates) {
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

export function longDayLabel(dateStr, index) {
  const s = parseDate(dateStr).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return index === 0 ? `Today · ${s}` : s;
}

export function render() {
  const state = app.state;
  if (!state) return;
  const { lat, lon, data, air } = state;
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

    const selected = i === app.selectedDay;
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
      <h2>${escapeHtml(placeTitle(state))}</h2>
      <div class="coords">${coords} · local time ${timeOf(c.time)} (${escapeHtml(data.timezone_abbreviation || data.timezone)})</div>
      ${state.surprise ? surpriseNote(state.surprise) : ''}
      ${state.placeBusy ? `<div class="busy-note">The map service is busy, so the place name and island or lake details may be
        missing. Try again in a few minutes. <button type="button" class="about-btn" id="retry-place">Try again</button></div>` : ''}
      <div class="place-actions">
        <button type="button" class="about-btn" id="about-btn">📖 About this place</button>
        <button type="button" class="about-btn" id="listen-btn">📻 Listen to local radio</button>
        <button type="button" class="about-btn" id="share-btn" title="Copy a link that opens this spot">🔗 Copy link</button>
      </div>
      ${videoLinks(state)}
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

// "Surprise me" places say what they are, with a link to their article.
function surpriseNote({ title, what }) {
  const href = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
  return `<div class="surprise-note">🎲 Surprise: <a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(title)}</a>
    <span class="muted">· a random ${escapeHtml(what)}</span></div>`;
}

// "🎥 Videos of Athens, Greece: Walking tour · Driving" (YouTube searches), or
// an empty placeholder where videos make no sense (open water).
function videoLinks(state) {
  const v = videoSearch(state);
  if (!v) return '<div class="video-links" hidden></div>';
  const link = (href, text) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  return `<div class="video-links">🎥 Videos of <strong>${escapeHtml(v.place)}</strong>:
    ${link(v.walk, 'Walking tour')} · ${link(v.drive, 'Driving')}</div>`;
}

// Update just the place name and what depends on it (it can sharpen after the
// panel is drawn, once the feature at the spot is known), keeping scroll
// position and focus.
export function renderPlaceName() {
  if (!app.state) return;
  const h = content.querySelector('.place h2');
  if (h) h.textContent = placeTitle(app.state);
  const videos = content.querySelector('.video-links');
  if (videos) videos.outerHTML = videoLinks(app.state);
}

// Highlight the card of the day open in the hourly view.
export function syncSelectedCard() {
  content.querySelectorAll('.day.selectable').forEach((el) => {
    const on = Number(el.dataset.day) === app.selectedDay;
    el.classList.toggle('selected', on);
    el.setAttribute('aria-pressed', String(on));
  });
}
