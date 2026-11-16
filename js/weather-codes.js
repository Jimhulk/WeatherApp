// WMO weather codes (as used by Open-Meteo): description, day icon, night icon.
const WMO = {
  0: ['Clear sky', '☀️', '🌙'],
  1: ['Mainly clear', '🌤️', '🌙'],
  2: ['Partly cloudy', '⛅', '☁️'],
  3: ['Overcast', '☁️'],
  45: ['Fog', '🌫️'],
  48: ['Freezing fog (rime)', '🌫️'],
  51: ['Light drizzle', '🌦️'],
  53: ['Drizzle', '🌦️'],
  55: ['Dense drizzle', '🌧️'],
  56: ['Light freezing drizzle', '🧊'],
  57: ['Freezing drizzle', '🧊'],
  61: ['Light rain', '🌦️'],
  63: ['Rain', '🌧️'],
  65: ['Heavy rain', '🌧️'],
  66: ['Light freezing rain', '🧊'],
  67: ['Freezing rain', '🧊'],
  71: ['Light snow', '🌨️'],
  73: ['Snow', '🌨️'],
  75: ['Heavy snow', '❄️'],
  77: ['Snow grains', '🌨️'],
  80: ['Light rain showers', '🌦️'],
  81: ['Rain showers', '🌧️'],
  82: ['Violent rain showers', '⛈️'],
  85: ['Light snow showers', '🌨️'],
  86: ['Heavy snow showers', '❄️'],
  95: ['Thunderstorm', '⛈️'],
  96: ['Thunderstorm with hail', '⛈️'],
  99: ['Thunderstorm with heavy hail', '⛈️'],
};
// Codes that mean freezing rain, drizzle or fog (ice risk).
export const FREEZING_CODES = new Set([48, 56, 57, 66, 67]);

export function weatherInfo(code, isDay = true) {
  const entry = WMO[code] || ['Unknown', '❔'];
  const icon = !isDay && entry[2] ? entry[2] : entry[1];
  return { desc: entry[0], icon };
}
