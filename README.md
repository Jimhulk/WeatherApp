# World Weather Map

**Live: [jimhulk.github.io/WeatherApp](https://jimhulk.github.io/WeatherApp/)**, no install needed: click anywhere on the map.

A simple static web app: click anywhere on the world map to see the current weather and a 7-day forecast (today included) for that spot. Select any of the 7 days to open an hour-by-hour breakdown (00:00–23:59): a "what to expect" summary, charts for temperature, rain chance, precipitation, snow, wind, humidity and cloud cover, and a full hourly table.

Press **About this place** to open a postcard-style card for the spot you picked: a photo, a short introduction from Wikipedia, population, elevation and area. It uses the English article when there is one, otherwise the local-language article (clearly labelled), otherwise the nearest article within 10 km. Clicking inside a city (a district or neighbourhood) shows the city itself, with a link to the part you clicked.

At the bottom, **📍 Nearby on Wikipedia** lists up to 8 places around the spot (landmarks, museums, ruins, mountains, villages…), nearest first, each with a photo, a one-line description and its distance; **Show on map** moves the pin there and loads it, so you can hop from place to place. Events and whole regions pinned to one point are left out, and so is anything the card already shows.

The app also works out what is physically at the spot (an island, lake, sea, glacier, desert or national park), even when the address doesn't say: a click on an Arctic island that the map only knows as "Taymyrsky District" shows **October Revolution Island**, and open sea shows the sea or ocean. The panel's place name sharpens a moment after the weather appears. The About card names the district the feature lies in ("In Taymyrsky District · read about it") and lists what else contains the spot under **Also in this area**, smallest first (the Severnaya Zemlya archipelago around the island, the Sahara around a desert district, a national park), each with a link to its article. Towns and villages still come first, lakes and seas win even inside a town's boundary, and an article right at the click (a summit, a research station) beats the area around it. Features are matched by their outline on the map; a few with no outline (the Sahara) are matched roughly by their size and are only ever listed under "Also in this area", marked as approximate.

Press **🎲 Surprise me** (top left of the map) to fly to a random real place that has a Wikipedia article: a village, island, volcano, glacier, lake, waterfall, ancient site, cave, lighthouse… anywhere on Earth. The panel says what it is ("🎲 Surprise: Mount Akutan · a random mountain"), and **About this place** opens on its article. If Wikipedia can't be reached, it picks one of a dozen well-known places instead.

Under the buttons, **🎥 Videos of …** links to YouTube searches for walking tours and drives filmed there ("Athens Greece 4K walking tour"), for a look at the place at street level. It names the city when you click inside one, a Surprise place by its own name, an island rather than its district, and is hidden over open water. These are plain links: nothing from YouTube is loaded until you click.

Every spot you open is kept in the page address (e.g. `…/#lat=79.4000&lon=97.0000&z=10`), so a bookmark or a link opens it again at the same zoom, with the same detail; **🔗 Copy link** copies it. Surprise places keep their article in the link too. Units, theme and map layers are not stored. (The link points wherever the app runs: on your own PC it only works there.)

Press **Listen to local radio** to hear live radio from around the spot you picked (within 50 km, else 250 km, else the country's most popular stations). The player docks at the bottom of the panel and keeps playing while you explore the map; it has play/pause, next station, volume and a station list. Only encrypted https streams are used, and a station that won't play is skipped automatically.

Three map buttons sit in the top-right corner: **Day / night** shades the half of the Earth where it is currently night (calculated from the sun's position, on by default); **Rain radar** shows the last two hours of radar in 10-minute steps, with a play button (radar only exists where countries operate weather radars, and its detail stops at regional zoom; closer in, it is enlarged); **Satellite** swaps the street map for satellite imagery with place names on top; and **Clouds** lays NASA's daily satellite photo of the whole Earth over the map, so you see that day's real clouds, snow, smoke and dust (◀ ▶ step through the last 10 days; it opens on yesterday, the latest complete day). The daily photo is taken around midday local time, so it is not live, and it is see-through where the satellite saw nothing (polar night). Zoomed in past its detail, it fades to a light veil over the map. Satellite close-ups go furthest in cities; over ice sheets, open ocean and remote land the sharpest available picture is shown enlarged rather than Esri's grey "not available" tile.

How precise a click is depends on the map zoom: zoomed out, a click resolves to the city or area; zoomed in (where village names appear), it resolves to the village or neighbourhood, and "About this place" falls back to the wider area when the exact spot has no article.

Place names come from OpenStreetMap's free Nominatim service, which blocks clients that ask too much for a while. When it does, the app stops asking (for 1 minute, doubling up to 5 while the block lasts) and says "Place name unavailable" with a note, instead of pretending the spot has no name; the weather still loads.

Shows temperature, feels-like, chance of rain, rain/snow amounts, wind speed, gusts and direction, humidity, cloud cover, pressure, UV index, sunrise and sunset, ice/frost risk, and air quality (European AQI, PM2.5, PM10, ozone, NO₂, plus pollen in Europe). The air-quality forecast covers about the next 4–5 days. You can switch between metric (°C, km/h, mm) and imperial (°F, mph, in).

## Run

**Windows:** double-click `start-weather.bat`. It starts a small local server and opens the app in your browser. Close that console window (or press Ctrl+C) to stop the server, and nothing keeps running in the background.

**Any OS:** `python serve.py` (Python 3), then stop it with Ctrl+C.

The app must be served over http: browsers won't load the app's modules, and OpenStreetMap blocks map tiles, for pages opened directly from disk (`file://`). Opening `index.html` that way just shows a note explaining this.

**Hosting it (GitHub Pages):** it is a static site with no build step, so it can be served as is. In the repository's Settings → Pages, choose "Deploy from a branch", branch `main`, folder `/ (root)`. The `.nojekyll` file tells GitHub to serve the files unchanged. Every push to `main` then updates the site.

## Privacy and security

- **Nothing is collected.** There is no server of our own, no account, no analytics and no cookies. The only thing kept in the browser is the °C / °F choice.
- **What leaves your browser:** the coordinates of the spot you pick are sent to the services that answer for it (weather, place names, Wikipedia, radio, map imagery; listed under Stack). That is how the app works; each service has its own privacy policy.
- **No keys or secrets** are in the code: every service used is free and keyless.
- **Text from other services is never run as code:** place names, Wikipedia text and radio station names are escaped before they are shown, and tests check it.
- **Locked-down page:** a Content-Security-Policy in `index.html` lists the only sites the page may load from, and the two outside libraries (Leaflet, Chart.js) are pinned with integrity fingerprints, so the browser refuses them if their CDN ever serves anything else. Radio uses encrypted https streams only.

## Project structure

For working on the code, see **MANUAL.txt**: how the app runs, what each file does, what happens when you click, the outside services and their quirks, the tests, and troubleshooting.

```
index.html          page layout; loads Leaflet, Chart.js and js/main.js
style.css           all styling (light and dark themes)
serve.py            local server (start-weather.bat runs it)
js/
  main.js           entry point: loads a clicked place, wires everything together
  state.js          shared state: the loaded place and the open day
  map.js            the map and the clicked-spot marker
  layers.js         day/night shading and rain radar, with the map's buttons
  satellite.js      satellite imagery and place-name labels (Esri)
  clouds.js         NASA's daily satellite photo (real clouds), with its date bar
  surprise.js       "Surprise me": a random place with a Wikipedia article
  link.js           shareable links: the spot in the page address, Copy link
  videos.js         "Videos of …": YouTube searches for walks and drives there
  panel.js          side panel: current weather, air quality, 7-day forecast
  detail.js         hourly view of one day: highlights, charts, table
  about.js          "About this place" pop-up
  features.js       what's physically at a spot: island, lake, sea, desert ...
  wiki.js           picks the Wikipedia article for a spot (+ Wikidata facts)
  radio.js          local radio search and the docked player
  theme.js          light/dark toggle
  weather-api.js    forecast data (Open-Meteo)
  air.js            air quality and pollen (Open-Meteo)
  geocode.js        place names for a clicked point (Nominatim)
  format.js         units (°C/°F …) and value formatting
  weather-codes.js  weather descriptions and icons
  util.js, net.js   small shared helpers; fetch with retry
tests/              automated tests (see below)
```

## Tests

**Windows:** double-click `run-tests.bat` for the quick checks. **Any OS:** `python tests/run_tests.py`.

| Command | What it runs | Time |
|---|---|---|
| `python tests/run_tests.py` | static code checks, server, unit tests, UI tests, phone-size layout, opening from a link | ~40 s |
| `… --live` | + map layers, radio, known places, natural features, radio streams (live services) | ~5 min |
| `… --sweep` | + 100 seeded random places through the whole app | ~8 min |
| `… --all` | everything | ~10 min |
| `… unit places` | only the named groups | |

The browser tests drive the real app in a headless Edge or Chrome (the phone suite at 390 × 844 px, and with "reduced motion" on, since headless browsers barely run animations) (auto-detected; set `WW_BROWSER` or `--browser` otherwise), with a temporary server and a throwaway browser profile that are removed afterwards. The sweep compares its results with `tests/baselines/sweep-4242.txt` and lists any differences. Live data (Wikipedia, OpenStreetMap, radio stations) changes over time, so review differences and save a new baseline with `--update-baseline` when they're expected.

## Stack

- [Leaflet](https://leafletjs.com/) + OpenStreetMap tiles for the map
- [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) and Esri's place-name labels for the satellite view (free with the credit shown on the map)
- [Open-Meteo](https://open-meteo.com/) for weather and air-quality data
- [RainViewer](https://www.rainviewer.com/) for the rain radar layer
- [NASA EOSDIS GIBS](https://www.earthdata.nasa.gov/data/tools/gibs) (VIIRS on NOAA-20) for the daily clouds layer
- [Radio Browser](https://www.radio-browser.info/) for the local radio stations
- [Chart.js](https://www.chartjs.org/) for the hourly charts
- [Nominatim](https://nominatim.openstreetmap.org/) for place names (reverse geocoding) and the outlines of lakes, islands and other features
- [Marine Regions](https://www.marineregions.org/) (IHO Sea Areas, Flanders Marine Institute) for which sea or ocean a spot is in
- [Wikipedia](https://www.wikipedia.org/) and [Wikidata](https://www.wikidata.org/) for the "About this place" card (text CC BY-SA; photos from Wikimedia Commons with their own credits)

---

© 2026 Ntoysias Dimitris. All rights reserved. Map, weather and Wikipedia data remain under their own licences, credited in the app.
