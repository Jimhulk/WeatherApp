// Entry point: loads a clicked place and wires the map, side panel, hourly
// view, "About this place", radio, theme and unit toggle together.
import { app } from './state.js';
import {
  missing, round1, round2, escapeHtml, hourOf, timeOf, parseDate, sunInfo, normName, coreName,
  languageName, distanceM, rangeText, argMax, argMin, sum, avg,
} from './util.js';
import { getUnits, setUnits, conv, unit, fmt, compass } from './format.js';
import { weatherInfo } from './weather-codes.js';
import { fetchWeather } from './weather-api.js';
import { fetchAirQuality, aqiBand, pollenLevel, airSeries, dailyWorstAqi } from './air.js';
import { fetchPlace, placeTags, lookupZoomFor, extentKm } from './geocode.js';
import { fetchAbout, bestClaim, entityFacts, alsoList } from './wiki.js';
import { map, onMapClick, streetLayer } from './map.js';
import { setSatellite, satelliteLayer, labelsLayer, ancestorCrop } from './satellite.js';
import { nightPolygon, setNight, setRadar, radar, radarBar } from './layers.js';
import { fetchFeature, featureLabel, inGeometry, distanceToLineM } from './features.js';
import { content, render, renderPlaceName, showLoading, showLoadError, dailyMeans } from './panel.js';
import { openDay, closeDay, renderDetail } from './detail.js';
import { openAbout, closeAbout, isAboutOpen, refreshAboutUnits, aboutCache } from './about.js';
import {
  findStations, listenHere, playableStation, stationWhere, stationTags,
  radioAudio, radioState, radioEl, RADIO_CODECS,
} from './radio.js';
import './theme.js';

// ---------- Loading a place ----------
let controller = null;   // aborts stale requests when clicking quickly
let lastRequest = null;  // for "Try again" after a failed load

async function loadLocation(lat, lon, lookupZoom = 10) {
  if (controller) controller.abort();
  controller = new AbortController();
  const { signal } = controller;

  closeDay();
  closeAbout();
  // Forget the previous spot right away, so nothing (e.g. the °C/°F toggle)
  // can redraw its weather while this one loads or after it fails.
  app.state = null;
  lastRequest = { lat, lon, lookupZoom };
  showLoading();
  try {
    const [data, geo, air] = await Promise.all([
      fetchWeather(lat, lon, signal),
      fetchPlace(lat, lon, lookupZoom, signal),
      fetchAirQuality(lat, lon, signal),
    ]);
    const state = { lat, lon, place: geo && geo.label, geo, data, air, feature: null };
    // What's physically here (island, lake, sea...) takes a few more lookups:
    // the panel shows right away and its place name sharpens when they're done.
    // "About this place" waits for the same lookups.
    state.featureReady = fetchFeature(lat, lon, geo, data.elevation, signal)
      .catch(() => null)
      .then((feature) => {
        if (feature && app.state === state) {
          state.feature = feature;
          state.place = featureLabel(feature, geo);
          renderPlaceName();
        }
        return feature;
      });
    app.state = state;
    render();
    await state.featureReady; // lets callers (and tests) know when the spot is fully resolved
  } catch (err) {
    if (err.name === 'AbortError') return;
    showLoadError(err.message);
  }
}

onMapClick((lat, lng, mapZoom) => loadLocation(lat, lng, lookupZoomFor(mapZoom)));

// ---------- Panel buttons and day cards ----------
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

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (isAboutOpen()) closeAbout();      // the pop-up sits on top, close it first
  else if (app.selectedDay != null) closeDay();
});

// ---------- Unit toggle ----------
const unitButtons = document.querySelectorAll('.unit-toggle button');
function syncUnitButtons() {
  unitButtons.forEach((b) => b.classList.toggle('active', b.dataset.units === getUnits()));
}
unitButtons.forEach((btn) => btn.addEventListener('click', () => {
  setUnits(btn.dataset.units);
  syncUnitButtons();
  render(); // values are converted client-side, no refetch needed
  if (app.selectedDay != null) renderDetail();
  refreshAboutUnits();
}));
syncUnitButtons();

// ---------- Test handle ----------
// Used only by the automated tests in tests/ to drive and inspect the app;
// it changes nothing about how the app behaves.
window.WorldWeatherTest = {
  get state() { return app.state; },
  get selectedDay() { return app.selectedDay; },
  get units() { return getUnits(); },
  map, streetLayer, satelliteLayer, labelsLayer, radar, radarBar, radioAudio, radioState, radioEl, aboutCache, RADIO_CODECS,
  loadLocation, render, openDay, closeDay, renderDetail, openAbout, closeAbout,
  fetchPlace, fetchFeature, fetchAbout, findStations, listenHere, setNight, setRadar, setSatellite, nightPolygon,
  pure: {
    inGeometry, distanceToLineM, featureLabel, extentKm, alsoList, ancestorCrop,
    weatherInfo, conv, unit, fmt, missing, round1, round2, compass, escapeHtml, hourOf, timeOf,
    sunInfo, parseDate, aqiBand, pollenLevel, airSeries, dailyWorstAqi, dailyMeans, rangeText,
    argMax, argMin, sum, avg, normName, coreName, distanceM, bestClaim, entityFacts, placeTags,
    lookupZoomFor, languageName, playableStation, stationWhere, stationTags,
  },
};
