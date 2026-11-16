// Air quality (European AQI) and pollen from Open-Meteo.
// The forecast covers ~4–5 days ahead; pollen only in Europe (~4 days).
import { missing } from './util.js';

export const POLLUTANTS = [
  ['pm2_5', 'PM2.5'], ['pm10', 'PM10'], ['nitrogen_dioxide', 'NO₂'], ['ozone', 'O₃'], ['sulphur_dioxide', 'SO₂'],
];
export const POLLEN = [
  ['grass_pollen', 'Grass'], ['birch_pollen', 'Birch'], ['alder_pollen', 'Alder'],
  ['olive_pollen', 'Olive'], ['ragweed_pollen', 'Ragweed'], ['mugwort_pollen', 'Mugwort'],
];
// European Environment Agency bands and colours.
const AQI_BANDS = [
  [20, 'Good', '#50f0e6'], [40, 'Fair', '#50ccaa'], [60, 'Moderate', '#f0e641'],
  [80, 'Poor', '#ff5050'], [100, 'Very poor', '#960032'], [Infinity, 'Extremely poor', '#7d2181'],
];

export function aqiBand(v) {
  if (missing(v)) return null;
  const [, label, color] = AQI_BANDS.find(([limit]) => v <= limit);
  return { label, color };
}
export function aqiBadge(v) {
  const b = aqiBand(v);
  if (!b) return '–';
  return `<span class="aqi"><span class="aqi-dot" style="background:${b.color}"></span>${b.label} (${Math.round(v)})</span>`;
}
// Approximate grains/m³ levels (species differ; good enough for a quick read).
export function pollenLevel(v) {
  if (v < 10) return 'low';
  if (v < 50) return 'moderate';
  if (v < 200) return 'high';
  return 'very high';
}

export async function fetchAirQuality(lat, lon, signal) {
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
export function airSeries(air, times, key) {
  return times.map((t) => {
    if (!air) return null;
    const j = air.index.get(t);
    return j == null ? null : air.hourly[key][j];
  });
}

export function dailyWorstAqi(air, date) {
  if (!air) return null;
  let worst = null;
  air.hourly.time.forEach((t, k) => {
    const v = air.hourly.european_aqi[k];
    if (t.startsWith(date) && !missing(v) && (worst == null || v > worst)) worst = v;
  });
  return worst;
}
