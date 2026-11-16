# World Weather Map

A simple static web app: click anywhere on the world map to see the current weather and a 7-day forecast (today included) for that spot. Select any of the 7 days to open an hour-by-hour breakdown (00:00–23:59): a "what to expect" summary, charts for temperature, rain chance, precipitation, snow, wind, humidity and cloud cover, and a full hourly table.

Shows temperature, feels-like, chance of rain, rain/snow amounts, wind speed, gusts and direction, humidity, cloud cover, pressure, UV index, sunrise and sunset, ice/frost risk, and air quality (European AQI, PM2.5, PM10, ozone, NO₂, plus pollen in Europe). The air-quality forecast covers about the next 4–5 days. You can switch between metric (°C, km/h, mm) and imperial (°F, mph, in).

## Run

**Windows:** double-click `start-weather.bat`. It starts a small local server and opens the app in your browser. Close that console window (or press Ctrl+C) to stop the server, and nothing keeps running in the background.

**Any OS:** `python serve.py` (Python 3), then stop it with Ctrl+C.

The app must be served over http. OpenStreetMap blocks map tiles for pages opened directly from disk (`file://`), so double-clicking `index.html` shows the weather but not the map.

## Stack

- [Leaflet](https://leafletjs.com/) + OpenStreetMap tiles for the map
- [Open-Meteo](https://open-meteo.com/) for weather and air-quality data
- [Chart.js](https://www.chartjs.org/) for the hourly charts
- [Nominatim](https://nominatim.openstreetmap.org/) for place names (reverse geocoding)
