// Small shared helpers: missing values, rounding, escaping, time strings,
// name matching, distances and simple statistics.

export const missing = (v) => v == null || Number.isNaN(v);
export function round1(n) { return Math.round(n * 10) / 10; }
export function round2(n) { return Math.round(n * 100) / 100; }

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 'YYYY-MM-DDTHH:MM' -> fractional hour of day
export function hourOf(iso) {
  const [h, m] = iso.slice(11, 16).split(':').map(Number);
  return h + m / 60;
}
export const timeOf = (iso) => iso.slice(11, 16); // already local to the location

export function parseDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Sunrise/sunset for daily index i. In polar night / midnight sun the API
// reports "00:00" for both, so use the daylight duration to tell.
export function sunInfo(daily, i) {
  const dl = daily.daylight_duration?.[i];
  if (dl === 0) return { polar: 'night', rise: 'None', set: 'None', note: 'Polar night' };
  if (dl >= 86340) return { polar: 'day', rise: 'None', set: 'None', note: 'Midnight sun' };
  return { polar: null, rise: timeOf(daily.sunrise[i]), set: timeOf(daily.sunset[i]) };
}

// Lower-case, accents and punctuation stripped, padded with spaces so that
// " name " can be searched for as a whole word.
export const normName = (s) => ` ${(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

// Generic administrative words that aren't part of a place's actual name
// ("Tazhong Town" -> "Tazhong", "Municipal Unit of Lerna" -> "Lerna").
const ADMIN_WORDS = /\b(municipal unit of|municipality of|rural district|subdistrict|district|township|town|village|municipality|county|city|commune|parish|rayon|prefecture)\b/g;
export const coreName = (name) => normName(name).replace(ADMIN_WORDS, ' ').replace(/\s+/g, ' ').trim();

export const sameOrContains = (outer, inner) => normName(outer).includes(normName(inner));

export function languageName(code) {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code; } catch (_) { return code; }
}

// A distance for people: "560 m" / "1.2 km", or "450 ft" / "0.8 mi".
export function distanceText(m, metric = true) {
  if (metric) return m < 1000 ? `${Math.round(m)} m` : `${round1(m / 1000)} km`;
  const mi = m / 1609.344;
  return mi < 0.1 ? `${Math.round((m * 3.28084) / 10) * 10} ft` : `${round1(mi)} mi`;
}

// Great-circle distance in metres.
export function distanceM(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(a));
}

// Group consecutive hours that pass `test` into "HH:00–HH:59" spans.
export function rangeText(hours, values, test) {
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

export function argMax(values) {
  let best = -1;
  values.forEach((v, k) => { if (!missing(v) && (best < 0 || v > values[best])) best = k; });
  return best;
}
export function argMin(values) {
  let best = -1;
  values.forEach((v, k) => { if (!missing(v) && (best < 0 || v < values[best])) best = k; });
  return best;
}
export const sum = (values) => values.reduce((a, v) => a + (missing(v) ? 0 : v), 0);
export const avg = (values) => {
  const ok = values.filter((v) => !missing(v));
  return ok.length ? sum(ok) / ok.length : null;
};
