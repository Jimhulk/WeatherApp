// The world map (Leaflet + OpenStreetMap tiles) and the clicked-spot marker.
/* global L */

export const map = L.map('map', { worldCopyJump: true, minZoom: 2 }).setView([20, 0], 2);

// OpenStreetMap tiles (the street map; satellite.js can swap it for imagery).
// OSM's tile policy requires a Referer header, which the browser only sends
// when the page is served over http(s) — opening index.html directly from
// disk is caught by a small script in index.html.
export const streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

// The pin on the chosen spot (a click, or a "Surprise me" place).
let marker = null;
export function placeMarker(latlng) {
  if (marker) marker.setLatLng(latlng);
  else marker = L.marker(latlng).addTo(map);
}
export const markerLatLng = () => marker?.getLatLng() || null;

// Calls handler(lat, lng, mapZoom) for every click, after moving the marker.
export function onMapClick(handler) {
  map.on('click', (e) => {
    const { lat, lng } = e.latlng.wrap();
    placeMarker(e.latlng);
    handler(lat, lng, map.getZoom());
  });
}
