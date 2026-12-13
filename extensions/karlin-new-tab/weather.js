// Current weather and today's outlook from Open-Meteo (free, no account or key).
import { local } from './storage.js';

const TTL = 30 * 60 * 1000;
const CACHE_KEY = 'weather:cache';

const CONDITIONS = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Violent showers', 85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with hail', 97: 'Heavy thunderstorm', 99: 'Thunderstorm with hail',
};
const isWet = (code) => code >= 51;

const el = document.getElementById('weather');
const forecastEl = document.getElementById('forecast');
let current = null;      // { settings, cache, error, onSetup }
let inFlight = null;

// The "v2" prefix makes caches saved by version 1.1 (no 7-day data) refresh straight away.
const hasPlace = (w) => Number.isFinite(w.lat) && Number.isFinite(w.lon);
const placeKey = (w) => hasPlace(w) ? `v2:${w.lat.toFixed(3)},${w.lon.toFixed(3)},${w.unit}` : '';

function forecastUrl(w) {
  const q = new URLSearchParams({
    latitude: w.lat, longitude: w.lon,
    current: 'temperature_2m,apparent_temperature,weather_code,is_day',
    hourly: 'precipitation_probability',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto', timeformat: 'unixtime', forecast_days: '8',
    temperature_unit: w.unit === 'fahrenheit' ? 'fahrenheit' : 'celsius',
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Times in the forecast are shown in the forecast location's own time.
function hourAt(unixSec, offsetSec) {
  return String(new Date((unixSec + offsetSec) * 1000).getUTCHours()).padStart(2, '0') + ':00';
}

function outlook(data) {
  const d = data.daily || {};
  const hi = Math.round(d.temperature_2m_max?.[0]);
  const lo = Math.round(d.temperature_2m_min?.[0]);
  const parts = [];
  if (Number.isFinite(hi) && Number.isFinite(lo)) parts.push(`High ${hi}°, low ${lo}°`);

  const code = data.current?.weather_code;
  const h = data.hourly || {};
  const now = Date.now() / 1000;
  let rain = '';
  if (!isWet(code) && Array.isArray(h.time)) {
    for (let i = 0; i < h.time.length; i++) {
      if (h.time[i] <= now - 1800) continue;
      if (h.time[i] > now + 12 * 3600) break;
      if ((h.precipitation_probability?.[i] ?? 0) >= 50) {
        rain = `rain likely around ${hourAt(h.time[i], data.utc_offset_seconds || 0)}`;
        break;
      }
    }
  }
  if (!rain && !isWet(code)) {
    const p = d.precipitation_probability_max?.[0];
    if (Number.isFinite(p)) rain = p < 20 ? 'no rain expected' : `${p}% chance of rain`;
  }
  if (rain) parts.push(rain);
  return parts.join(', ');
}


/* ------------------------------------------------------------- Icons */
// Small line drawings, 24×24, drawn in the text colour.
const CLOUD = 'M7 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 9.5a4.25 4.25 0 0 1 .5 8.5H7z';
const CLOUD_HIGH = 'M7 14a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 5.5a4.25 4.25 0 0 1 .5 8.5H7z';
const ICONS = {
  sun: ['M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
    'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4'],
  partly: ['M11 8a3 3 0 1 0-5.12 2.12', 'M8 2.5V4M2.5 8H4M4.1 4.1l1.1 1.1M11.9 4.1l-1.1 1.1',
    'M9.5 20a3.5 3.5 0 0 1-.5-6.97A4.8 4.8 0 0 1 17.9 12a3.75 3.75 0 0 1 .35 8H9.5z'],
  cloud: [CLOUD],
  fog: ['M4 8h16M6 12h12M4 16h16'],
  rain: [CLOUD_HIGH, 'M8.5 17 7.5 20M12.5 17l-1 3M16.5 17l-1 3'],
  storm: [CLOUD_HIGH, 'M13 15.5 11 18.5h3l-2 3'],
  snow: [CLOUD_HIGH, 'M8 17v3.5M6.25 18.75h3.5M15.5 17v3.5M13.75 18.75h3.5'],
};
function iconName(code) {
  if (code <= 1) return 'sun';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  return 'rain';
}
const SVG = 'http://www.w3.org/2000/svg';
function icon(code) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'wx-icon');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICONS[iconName(code)]) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function renderForecast(data) {
  forecastEl.replaceChildren();
  const d = data && data.daily;
  if (!d || !Array.isArray(d.time) || d.time.length < 2) { forecastEl.hidden = true; return; }
  forecastEl.hidden = false;
  const off = data.utc_offset_seconds || 0;
  for (let i = 1; i < Math.min(d.time.length, 8); i++) {
    const day = new Date((d.time[i] + off) * 1000).getUTCDay();
    const code = d.weather_code?.[i];
    const hi = Math.round(d.temperature_2m_max?.[i]);
    const lo = Math.round(d.temperature_2m_min?.[i]);
    const rain = d.precipitation_probability_max?.[i];
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'fday';
    name.textContent = WEEKDAYS[day];
    const hiEl = document.createElement('span');
    hiEl.className = 'hi';
    hiEl.textContent = Number.isFinite(hi) ? `${hi}°` : '–';
    const loEl = document.createElement('span');
    loEl.className = 'lo';
    loEl.textContent = Number.isFinite(lo) ? `${lo}°` : '–';
    const rainEl = document.createElement('span');
    rainEl.className = 'rain';
    rainEl.textContent = Number.isFinite(rain) && rain >= 30 ? `${rain}%` : '';
    li.append(name, icon(code ?? 3), hiEl, loEl, rainEl);
    li.title = `${WEEKDAYS_LONG[day]}: ${CONDITIONS[code] || 'Weather'}, high ${hi}°, low ${lo}°` +
      (Number.isFinite(rain) ? `, ${rain}% chance of rain` : '');
    forecastEl.append(li);
  }
}

function line(cls, text) {
  const div = document.createElement('div');
  div.className = cls;
  div.textContent = text;
  return div;
}

function render() {
  if (!current) return;
  const { settings, cache, error } = current;
  const w = settings.weather;
  el.replaceChildren();

  if (!hasPlace(w)) {
    renderForecast(null);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'quiet setup';
    b.textContent = 'Choose a city for the weather';
    b.addEventListener('click', () => current.onSetup());
    el.append(b);
    el.title = '';
    return;
  }

  const data = cache && cache.key === placeKey(w) ? cache.data : null;

  const temp = line('temp', data ? `${Math.round(data.current.temperature_2m)}°` : '–°');
  const text = document.createElement('div');
  text.className = 'wx-text';
  text.append(line('place', w.name));

  if (data) {
    const c = data.current;
    const feels = Math.round(c.apparent_temperature);
    const cond = CONDITIONS[c.weather_code] || 'Weather';
    const feelsText = Math.abs(feels - Math.round(c.temperature_2m)) >= 2 ? `, feels like ${feels}°` : '';
    text.append(line('cond', cond + feelsText));
    const out = outlook(data);
    if (out) text.append(line('outlook', out[0].toUpperCase() + out.slice(1)));
    if (error && Date.now() - cache.fetchedAt > TTL * 2) {
      const at = new Date(cache.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      text.append(line('outlook stale', `As of ${at}. The weather service isn't responding.`));
    }
  } else if (error) {
    text.append(line('cond', 'Weather unavailable right now'));
    text.append(line('outlook', 'Will try again shortly.'));
  } else {
    text.append(line('cond', 'Loading weather…'));
  }

  el.append(temp, text);
  renderForecast(data);
  el.title = `Weather for ${w.name}${w.region ? ', ' + w.region : ''}. Change it under Weather.`;
}

async function refresh(force = false) {
  if (!current) return;
  const w = current.settings.weather;
  if (!hasPlace(w)) { render(); return; }
  const key = placeKey(w);
  const cache = current.cache;
  const fresh = cache && cache.key === key && Date.now() - cache.fetchedAt < TTL;
  if (fresh && !force) return;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const data = await fetchJson(forecastUrl(w));
      if (!data || !data.current) throw new Error('Unexpected response');
      current.cache = { key, fetchedAt: Date.now(), data };
      current.error = null;
      await local.set({ [CACHE_KEY]: current.cache });
    } catch (err) {
      current.error = String(err && err.message || err);
    } finally {
      inFlight = null;
      render();
    }
  })();
  return inFlight;
}

export async function initWeather(settings, onSetup) {
  const stored = (await local.get(CACHE_KEY))[CACHE_KEY] || null;
  current = { settings, cache: stored, error: null, onSetup };
  render();
  refresh();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 5 * 60 * 1000);
}

export function updateWeatherSettings(settings) {
  if (!current) return;
  current.settings = settings;
  render();
  refresh();
}

/** Look up places by name for the location picker. */
export async function searchPlaces(name) {
  const q = new URLSearchParams({ name, count: '6', language: 'en', format: 'json' });
  const data = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?${q}`);
  return (data.results || []).map(r => ({
    name: r.name,
    region: [r.admin1, r.country].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i && v !== r.name).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}
