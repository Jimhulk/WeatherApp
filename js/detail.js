// The hourly view of one day (00:00–23:59): highlights, tiles, hour strip,
// charts (Chart.js) and the full hourly table.
/* global Chart */
import { app } from './state.js';
import { missing, round1, escapeHtml, hourOf, timeOf, sunInfo, rangeText, argMax, argMin, sum, avg } from './util.js';
import { fmt, conv, unit, isMetric, compass, windArrow } from './format.js';
import { weatherInfo, FREEZING_CODES } from './weather-codes.js';
import { POLLUTANTS, POLLEN, aqiBand, aqiBadge, pollenLevel, airSeries } from './air.js';
import { content, longDayLabel, syncSelectedCard } from './panel.js';

const detail = document.getElementById('detail');

let charts = [];
function destroyCharts() {
  charts.forEach((c) => c.destroy());
  charts = [];
}

export function openDay(i) {
  if (!app.state) return;
  app.selectedDay = i;
  renderDetail();
  detail.hidden = false;
  detail.scrollTop = 0;
  syncTableHint();
  syncSelectedCard();
  detail.querySelector('.detail-close')?.focus({ preventScroll: true });
}

export function closeDay() {
  if (app.selectedDay == null) return;
  const prev = app.selectedDay;
  app.selectedDay = null;
  destroyCharts();
  detail.hidden = true;
  detail.innerHTML = '';
  syncSelectedCard();
  content.querySelector(`.day[data-day="${prev}"]`)?.focus({ preventScroll: true });
}

detail.addEventListener('click', (e) => {
  if (e.target.closest('.detail-close')) closeDay();
  const nav = e.target.closest('[data-nav]');
  if (nav && !nav.disabled) openDay(app.selectedDay + Number(nav.dataset.nav));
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

export function renderDetail() {
  destroyCharts();
  const state = app.state;
  const { place, data } = state;
  const i = app.selectedDay;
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
        <p class="table-hint" hidden>Swipe sideways for wind, humidity, UV and more →</p>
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
  syncTableHint();
}

// On a narrow screen the hourly table scrolls sideways, and phones hide
// scrollbars: say so. (Measured, so it only shows when columns are cut off;
// a hidden view measures 0, so openDay checks again once it is shown.)
function syncTableHint() {
  const wrap = detail.querySelector('.table-wrap');
  const hint = detail.querySelector('.table-hint');
  if (wrap && hint) hint.hidden = wrap.scrollWidth <= wrap.clientWidth + 1;
}
