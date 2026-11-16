# World Weather Map

A simple static web app: click anywhere on the world map to see the current weather and a 7-day forecast (today included) for that spot. Select any of the 7 days to open an hour-by-hour breakdown (00:00–23:59): a "what to expect" summary, charts for temperature, rain chance, precipitation, snow, wind, humidity and cloud cover, and a full hourly table.

Press **About this place** to open a postcard-style card for the spot you picked: a photo, a short introduction from Wikipedia, population and elevation. It uses the English article when there is one, otherwise the local-language article (clearly labelled), otherwise the nearest article within 10 km. Clicking inside a city (a district or neighbourhood) shows the city itself, with a link to the part you clicked.

Press **Listen to local radio** to hear live radio from around the spot you picked (within 50 km, else 250 km, else the country's most popular stations). The player docks at the bottom of the panel and keeps playing while you explore the map; it has play/pause, next station, volume and a station list. Only encrypted https streams are used, and a station that won't play is skipped automatically.

Two map layers can be switched on in the top-right corner: **Day / night** shades the half of the Earth where it is currently night (calculated from the sun's position, on by default), and **Rain radar** shows the last two hours of radar in 10-minute steps, with a play button. Radar only exists where countries operate weather radars, and its detail stops at regional zoom (closer in, it is enlarged).

How precise a click is depends on the map zoom: zoomed out, a click resolves to the city or area; zoomed in (where village names appear), it resolves to the village or neighbourhood, and "About this place" falls back to the wider area when the exact spot has no article.

Shows temperature, feels-like, chance of rain, rain/snow amounts, wind speed, gusts and direction, humidity, cloud cover, pressure, UV index, sunrise and sunset, ice/frost risk, and air quality (European AQI, PM2.5, PM10, ozone, NO₂, plus pollen in Europe). The air-quality forecast covers about the next 4–5 days. You can switch between metric (°C, km/h, mm) and imperial (°F, mph, in).

## Run

**Windows:** double-click `start-weather.bat`. It starts a small local server and opens the app in your browser. Close that console window (or press Ctrl+C) to stop the server, and nothing keeps running in the background.

**Any OS:** `python serve.py` (Python 3), then stop it with Ctrl+C.

The app must be served over http. OpenStreetMap blocks map tiles for pages opened directly from disk (`file://`), so double-clicking `index.html` shows the weather but not the map.

## Stack

- [Leaflet](https://leafletjs.com/) + OpenStreetMap tiles for the map
- [Open-Meteo](https://open-meteo.com/) for weather and air-quality data
- [RainViewer](https://www.rainviewer.com/) for the rain radar layer
- [Radio Browser](https://www.radio-browser.info/) for the local radio stations
- [Chart.js](https://www.chartjs.org/) for the hourly charts
- [Nominatim](https://nominatim.openstreetmap.org/) for place names (reverse geocoding)
- [Wikipedia](https://www.wikipedia.org/) and [Wikidata](https://www.wikidata.org/) for the "About this place" card (text CC BY-SA; photos from Wikimedia Commons with their own credits)
