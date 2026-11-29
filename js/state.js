// Shared app state.
//   app.state       — the loaded spot (built by loadLocation in main.js), or null:
//                     lat, lon, lookupZoom; place (the heading text); geo (address
//                     details, fetchPlace) or null; data (forecast); air (air
//                     quality); feature (island, lake, sea... from fetchFeature,
//                     filled in later) and featureReady (its promise); surprise
//                     (the "Surprise me" place, if any); placeBusy (no name because
//                     the map service is blocking us)
//   app.selectedDay — index of the day open in the hourly view, or null
export const app = {
  state: null,
  selectedDay: null,
};
