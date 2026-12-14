/**
 * Open-Meteo Weather Service (Free, no API key required).
 * Fetches geocoding coordinates for a village/city and hourly + current weather.
 */

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

/**
 * Fetches live weather forecast for a given village or city name.
 * @param {string} locationName
 * @returns {Promise<object>}
 */
export async function fetchWeatherForLocation(locationName) {
  const cleanQuery = (locationName || '').trim();
  if (!cleanQuery) {
    throw new Error('Please enter a village or city name.');
  }

  // 1. Resolve location name -> latitude & longitude
  const geoParams = new URLSearchParams({
    name: cleanQuery,
    count: '1',
    language: 'en',
    format: 'json'
  });

  const geoRes = await fetch(`${GEOCODE_URL}?${geoParams.toString()}`);
  if (!geoRes.ok) {
    throw new Error('Could not reach Open-Meteo Geocoding service.');
  }
  const geoData = await geoRes.json();

  if (!geoData.results || geoData.results.length === 0) {
    throw new Error(`Location "${cleanQuery}" not found. Try a nearby town or city.`);
  }

  const place = geoData.results[0];
  const displayName = [place.name, place.admin1, place.country]
    .filter(Boolean)
    .slice(0, 2)
    .join(', ');

  // 2. Fetch current + hourly forecast from Open-Meteo
  const weatherParams = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: 'temperature_2m,relative_humidity_2m,precipitation',
    hourly: 'precipitation_probability,precipitation',
    forecast_days: '2',
    timezone: 'auto'
  });

  const weatherRes = await fetch(`${FORECAST_URL}?${weatherParams.toString()}`);
  if (!weatherRes.ok) {
    throw new Error('Could not reach Open-Meteo Forecast service.');
  }
  const weatherData = await weatherRes.json();

  return parseOpenMeteoResponse(weatherData, displayName);
}

/**
 * Parses raw Open-Meteo response into a clean weather summary for the dashboard & AI engine.
 */
function parseOpenMeteoResponse(data, displayName) {
  const current = data.current || {};
  const hourly = data.hourly || {};
  const times = hourly.time || [];
  const probs = hourly.precipitation_probability || [];
  const precips = hourly.precipitation || [];

  // Find starting index at or after current forecast time
  const currentTimeStr = current.time || '';
  let startIdx = times.findIndex((t) => t >= currentTimeStr);
  if (startIdx < 0) startIdx = 0;

  // Inspect next 6 hours for immediate irrigation decision
  const hourlySlice = [];
  let maxProb6h = 0;
  let totalRain6h = 0;
  let firstSignificantRainOffsetHrs = null;

  for (let offset = 0; offset < 6; offset++) {
    const idx = startIdx + offset;
    if (idx >= times.length) break;

    const timeIso = times[idx];
    const prob = Number(probs[idx] ?? 0);
    const rainMm = Number(precips[idx] ?? 0);

    if (prob > maxProb6h) maxProb6h = prob;
    totalRain6h += rainMm;

    if (firstSignificantRainOffsetHrs === null && (rainMm >= 1.0 || prob >= 60)) {
      firstSignificantRainOffsetHrs = offset;
    }

    hourlySlice.push({
      time: timeIso,
      hourLabel: formatHourLabel(timeIso),
      probability: Math.round(prob),
      rainMm: Number(rainMm.toFixed(1))
    });
  }

  return {
    isSimulated: false,
    locationName: displayName,
    temperatureC: Math.round(Number(current.temperature_2m ?? 0)),
    humidityPct: Math.round(Number(current.relative_humidity_2m ?? 0)),
    rainProbabilityPct: Math.round(maxProb6h),
    expectedRainMm: Number(totalRain6h.toFixed(1)),
    rainTimingHours: firstSignificantRainOffsetHrs,
    forecastTime: current.time ? formatReadableTime(current.time) : 'Now',
    lastUpdated: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    hourlyForecast: hourlySlice
  };
}

function formatHourLabel(isoTime) {
  const parts = String(isoTime).split('T');
  return parts[1] ? parts[1].slice(0, 5) : isoTime;
}

function formatReadableTime(isoTime) {
  const parts = String(isoTime).split('T');
  if (parts.length < 2) return isoTime;
  return `${parts[0]} ${parts[1].slice(0, 5)}`;
}

/**
 * Generates clean simulated weather objects for the Demo Controls & 6 Exhibition Scenarios.
 */
export function buildSimulatedWeather(preset, locationName = 'Demo Farm') {
  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const baseHours = ['+1h', '+2h', '+3h', '+4h', '+5h', '+6h'];

  if (preset === 'heavy_rain') {
    const hourly = [
      { hourLabel: baseHours[0], probability: 65, rainMm: 2.0 },
      { hourLabel: baseHours[1], probability: 85, rainMm: 5.5 },
      { hourLabel: baseHours[2], probability: 90, rainMm: 6.0 },
      { hourLabel: baseHours[3], probability: 80, rainMm: 3.0 },
      { hourLabel: baseHours[4], probability: 60, rainMm: 1.0 },
      { hourLabel: baseHours[5], probability: 45, rainMm: 0.5 }
    ];
    return {
      isSimulated: true,
      preset: 'heavy_rain',
      locationName: `${locationName} (Demo)`,
      temperatureC: 26,
      humidityPct: 86,
      rainProbabilityPct: 85,
      expectedRainMm: 18.0,
      rainTimingHours: 1,
      forecastTime: 'Simulated +6h Window',
      lastUpdated: nowStr,
      hourlyForecast: hourly
    };
  }

  if (preset === 'light_rain') {
    const hourly = [
      { hourLabel: baseHours[0], probability: 25, rainMm: 0.0 },
      { hourLabel: baseHours[1], probability: 35, rainMm: 0.4 },
      { hourLabel: baseHours[2], probability: 35, rainMm: 0.4 },
      { hourLabel: baseHours[3], probability: 30, rainMm: 0.2 },
      { hourLabel: baseHours[4], probability: 20, rainMm: 0.0 },
      { hourLabel: baseHours[5], probability: 15, rainMm: 0.0 }
    ];
    return {
      isSimulated: true,
      preset: 'light_rain',
      locationName: `${locationName} (Demo)`,
      temperatureC: 29,
      humidityPct: 68,
      rainProbabilityPct: 35,
      expectedRainMm: 1.0,
      rainTimingHours: null,
      forecastTime: 'Simulated +6h Window',
      lastUpdated: nowStr,
      hourlyForecast: hourly
    };
  }

  // Default: clear / sunny / no rain
  const hourly = baseHours.map((h) => ({
    hourLabel: h,
    probability: 5,
    rainMm: 0.0
  }));

  return {
    isSimulated: true,
    preset: 'clear',
    locationName: `${locationName} (Demo)`,
    temperatureC: 33,
    humidityPct: 44,
    rainProbabilityPct: 5,
    expectedRainMm: 0.0,
    rainTimingHours: null,
    forecastTime: 'Simulated +6h Window',
    lastUpdated: nowStr,
    hourlyForecast: hourly
  };
}
