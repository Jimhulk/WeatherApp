// Entry point: loads a spot (loadLocation) and wires everything together: map
// clicks, the side panel and its buttons, the hourly view, "About this place"
// and its "Show on map", radio, Surprise me, shareable links, theme, the unit
// toggle and Esc. See MANUAL.txt for how the pieces fit.
import { app } from './state.js';
import {
  missing, round1, round2, escapeHtml, hourOf, timeOf, parseDate, sunInfo, normName, coreName, distanceText,
  languageName, distanceM, rangeText, argMax, argMin, sum, avg,
} from './util.js';
import { getUnits, setUnits, conv, unit, fmt, compass } from './format.js';
import { weatherInfo } from './weather-codes.js';
import { fetchWeather } from './weather-api.js';
import { fetchAirQuality, aqiBand, pollenLevel, airSeries, dailyWorstAqi } from './air.js';
import { fetchPlace, placeTags, lookupZoomFor, extentKm, mapServiceBusy, nominatimPause } from './geocode.js';
import { fetchAbout, bestClaim, entityFacts, alsoList, pickNearby } from './wiki.js';
import { map, onMapClick, streetLayer, placeMarker, markerLatLng } from './map.js';
import { addSurpriseButton, findSurprise, showOnMap, pickKind, SURPRISE_KINDS, FALLBACK_PLACES } from './surprise.js';
import { hashToSpot, spotToHash, showInAddress, copyLink } from './link.js';
import { videoPlace, videoSearch } from './videos.js';
import { setSatellite, satelliteLayer, labelsLayer, ancestorCrop } from './satellite.js';
import { setClouds, cloudsLayer, cloudsBar, cloudsDate, cloudDates, dayLabel, clearNoData, cloudOpacity } from './clouds.js';
import { nightPolygon, setNight, setRadar, radar, radarBar } from './layers.js';
import { fetchFeature, featureLabel, inGeometry, distanceToLineM } from './features.js';
import { content, render, renderPlaceName, showLoading, showLoadError, dailyMeans } from './panel.js';
import { openDay, closeDay, renderDetail } from './detail.js';
import { openAbout, closeAbout, isAboutOpen, refreshAboutUnits, aboutCache, onShowOnMap } from './about.js';
import {
  findStations, listenHere, playableStation, stationWhere, stationTags,
  radioAudio, radioState, radioEl, RADIO_CODECS,
} from './radio.js';
import './theme.js';

// ---------- Loading a place ----------
let controller = null;   // aborts stale requests when clicking quickly
let lastRequest = null;  // for "Try again" after a failed load

// Options: `surprise`, the "Surprise me" place being shown ({ title, what }),
// if any; `mapZoom`, the map zoom it was chosen at (for the shareable link;
// the current zoom if not given).
async function loadLocation(lat, lon, lookupZoom = 10, opts = {}) {
  const { surprise = null, mapZoom = null } = opts;
  if (controller) controller.abort();
  controller = new AbortController();
  const { signal } = controller;

  closeDay();
  closeAbout();
  // Forget the previous spot right away, so nothing (e.g. the °C/°F toggle)
  // can redraw its weather while this one loads or after it fails.
  app.state = null;
  lastRequest = { lat, lon, lookupZoom, opts };
  showLoading();
  try {
    const [data, geo, air] = await Promise.all([
      fetchWeather(lat, lon, signal),
      fetchPlace(lat, lon, lookupZoom, signal),
      fetchAirQuality(lat, lon, signal),
    ]);
    const state = { lat, lon, lookupZoom, place: geo && geo.label, geo, data, air, feature: null, surprise };
    // No name because the map service is pausing us (not a spot without one).
    state.placeBusy = !geo && mapServiceBusy();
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
    showInAddress({ lat, lon, zoom: mapZoom ?? map.getZoom(), surprise });
    await state.featureReady; // lets callers (and tests) know when the spot is fully resolved
  } catch (err) {
    if (err.name === 'AbortError') return;
    showLoadError(err.message);
  }
}

onMapClick((lat, lng, mapZoom) => loadLocation(lat, lng, lookupZoomFor(mapZoom), { mapZoom }));

// ---------- Surprise me ----------
// Finds a random place, flies there and loads it like a click. Returns the
// place and the loading promise: the button only waits for the place, so it
// is free again while the weather loads.
async function surpriseMe() {
  const place = await findSurprise();
  showOnMap(place.lat, place.lon, place.zoom);
  placeMarker([place.lat, place.lon]);
  return { place, loaded: loadLocation(place.lat, place.lon, lookupZoomFor(place.zoom), { surprise: place, mapZoom: place.zoom }) };
}
addSurpriseButton(() => surpriseMe());

// ---------- "Show on map" from the About pop-up's nearby list ----------
// Hop to the place: at least street zoom (village-level detail), like a click.
const NEARBY_ZOOM = 15;
onShowOnMap((lat, lon) => {
  const zoom = Math.max(map.getZoom(), NEARBY_ZOOM);
  showOnMap(lat, lon, zoom);
  placeMarker([lat, lon]);
  loadLocation(lat, lon, lookupZoomFor(zoom), { mapZoom: zoom });
});

// ---------- Shareable links ----------
// A spot from a link (see link.js): shown and loaded like the original click,
// at the same zoom and so with the same detail.
function openSpot(spot) {
  map.setView([spot.lat, spot.lon], spot.zoom, { animate: false });
  placeMarker([spot.lat, spot.lon]);
  return loadLocation(spot.lat, spot.lon, lookupZoomFor(spot.zoom), { surprise: spot.surprise, mapZoom: spot.zoom });
}
const linked = hashToSpot(location.hash);
if (linked) openSpot(linked);
// A link pasted into the address bar of the open app. (The app's own address
// updates use history.replaceState, which doesn't fire this.)
window.addEventListener('hashchange', () => {
  const spot = hashToSpot(location.hash);
  if (spot) openSpot(spot);
});

// ---------- Panel buttons and day cards ----------
content.addEventListener('click', (e) => {
  if (e.target.closest('#about-btn')) { openAbout(); return; }
  if (e.target.closest('#listen-btn')) { listenHere(); return; }
  if (e.target.closest('#share-btn')) { copyLink(e.target.closest('#share-btn')); return; }
  if (e.target.closest('#retry-weather, #retry-place') && lastRequest) {
    loadLocation(lastRequest.lat, lastRequest.lon, lastRequest.lookupZoom, lastRequest.opts);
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
  map, streetLayer, satelliteLayer, labelsLayer, cloudsLayer, cloudsBar, cloudsDate, radar, radarBar, nominatimPause, radioAudio, radioState, radioEl, aboutCache, RADIO_CODECS,
  loadLocation, surpriseMe, markerLatLng, render, openDay, closeDay, renderDetail, openAbout, closeAbout,
  fetchPlace, fetchFeature, fetchAbout, findStations, listenHere, setNight, setRadar, setSatellite, setClouds, nightPolygon,
  pure: {
    inGeometry, distanceToLineM, featureLabel, extentKm, alsoList, ancestorCrop, pickKind, SURPRISE_KINDS, FALLBACK_PLACES,
    hashToSpot, spotToHash, cloudDates, dayLabel, clearNoData, cloudOpacity, pickNearby, distanceText, videoPlace, videoSearch,
    weatherInfo, conv, unit, fmt, missing, round1, round2, compass, escapeHtml, hourOf, timeOf,
    sunInfo, parseDate, aqiBand, pollenLevel, airSeries, dailyWorstAqi, dailyMeans, rangeText,
    argMax, argMin, sum, avg, normName, coreName, distanceM, bestClaim, entityFacts, placeTags,
    lookupZoomFor, languageName, playableStation, stationWhere, stationTags,
  },
};
