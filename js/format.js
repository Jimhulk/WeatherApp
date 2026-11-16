// Units (metric / imperial) and formatting of weather values for display.
import { missing, round1, round2 } from './util.js';

const UNITS_KEY = 'weather-units';
let units = 'metric';
try { units = localStorage.getItem(UNITS_KEY) || 'metric'; } catch (_) { /* storage unavailable */ }

export const getUnits = () => units;
export function setUnits(u) {
  units = u;
  try { localStorage.setItem(UNITS_KEY, units); } catch (_) { /* ignore */ }
}
export const isMetric = () => units === 'metric';

// Raw API values are metric: °C, km/h, mm (rain), cm (snow), m (visibility).
export const conv = {
  temp: (c) => isMetric() ? c : c * 9 / 5 + 32,
  speed: (k) => isMetric() ? k : k * 0.621371,
  precip: (mm) => isMetric() ? mm : mm / 25.4,
  snow: (cm) => isMetric() ? cm : cm / 2.54,
  dist: (m) => isMetric() ? m / 1000 : m / 1609.344,
};
export const unit = {
  temp: () => isMetric() ? '°C' : '°F',
  speed: () => isMetric() ? 'km/h' : 'mph',
  precip: () => isMetric() ? 'mm' : 'in',
  snow: () => isMetric() ? 'cm' : 'in',
  dist: () => isMetric() ? 'km' : 'mi',
};
export const fmt = {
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

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compass(deg) { return missing(deg) ? '' : COMPASS[Math.round(deg / 45) % 8]; }
// Wind direction is where wind comes FROM; arrow points where it blows TO.
export function windArrow(deg) {
  if (missing(deg)) return '';
  return `<span class="wind-arrow" style="transform: rotate(${deg + 180}deg)">↑</span>`;
}
