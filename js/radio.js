// Local radio (Radio Browser directory, https streams only).
// Stations come from radio-browser.info (free, community-run, no key). Only
// encrypted https streams in formats browsers play natively are used, so
// nobody on the network can see or alter what you listen to. The player is
// docked in the panel and keeps playing while you explore the map.
import { app } from './state.js';
import { escapeHtml, normName } from './util.js';
import { fetchRetry } from './net.js';

const RADIO_SERVERS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info'];
export const RADIO_CODECS = new Set(['MP3', 'AAC', 'AAC+', 'OGG']);
export const radioEl = document.getElementById('radio');
export const radioAudio = new Audio();
radioAudio.preload = 'none';
radioAudio.volume = 0.8;
export const radioState = {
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

export const playableStation = (s) => s.lastcheckok === 1 && !s.hls && RADIO_CODECS.has(s.codec)
  && typeof s.url_resolved === 'string' && s.url_resolved.startsWith('https://');

// Stations for a spot: within 50 km, else 250 km, else the country's most popular.
export async function findStations(lat, lon, cc) {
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

export function stationWhere(s) {
  const parts = [s.state, s.country].map((p) => (p || '').trim()).filter(Boolean);
  return parts.join(', ');
}
export function stationTags(s) {
  return (s.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 2).join(' · ');
}

export async function listenHere() {
  const state = app.state;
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
