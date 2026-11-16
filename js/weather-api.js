// Forecast data from Open-Meteo: current conditions, 7 days hourly and daily.
export async function fetchWeather(lat, lon, signal) {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,snowfall,weather_code,cloud_cover,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,uv_index_max,sunrise,sunset,daylight_duration',
    timezone: 'auto',
    forecast_days: '7',
  });
  const url = `https://api.open-meteo.com/v1/forecast?${params}`;
  let res = await fetch(url, { signal });
  if (res.status === 429 || res.status >= 500) {
    // Temporary hiccup (busy / rate-limited): wait a moment and retry once.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    res = await fetch(url, { signal });
  }
  if (!res.ok) throw new Error(`Weather service returned ${res.status}`);
  return res.json();
}
