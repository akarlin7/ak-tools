// A schedule of the coming week from the calendars' secret iCal addresses:
// today (only what hasn't finished) and the next six days, empty days skipped.
import { local, inExtension } from './storage.js';
import { ownerFromUrl, eventsOnDay } from './calendar.js';

const DAYS = 7;
const TTL = 15 * 60 * 1000;
const CACHE_KEY = 'calendar:week';

const el = document.getElementById('agenda');
let state = null;        // { settings, cache, problem, loading, onSetup }
let inFlight = null;

const pad = (n) => String(n).padStart(2, '0');
const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ymdOf = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

function dayAt(offset, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset + 1);
  return { date: start, dayStart: start.getTime(), dayEnd: end.getTime(), dateKey: ymdOf(start) };
}

function weekRange() {
  const first = dayAt(0), after = dayAt(DAYS);
  return { rangeStart: first.dayStart, rangeEnd: after.dayStart, startKey: first.dateKey, endKey: after.dateKey };
}

/** "webcal://…" -> "https://…"; anything that isn't an http(s) address is rejected. */
export function normaliseFeedUrl(raw) {
  let u = raw.trim();
  if (!u) return null;
  u = u.replace(/^webcals?:\/\//i, 'https://');
  try {
    const p = new URL(u);
    return p.protocol === 'https:' || p.protocol === 'http:' ? p.href : null;
  } catch {
    return null;
  }
}

export function originsFor(urls) {
  return [...new Set(urls.map(u => `${new URL(u).origin}/*`))];
}

async function hasAccess(urls) {
  if (!inExtension || !chrome.permissions) return true;
  try { return await chrome.permissions.contains({ origins: originsFor(urls) }); } catch { return false; }
}

function parseInWorker(feeds, range) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('calendar-worker.js', { type: 'module' });
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('Timed out reading the calendar')); }, 30000);
    worker.onmessage = (e) => { clearTimeout(timer); worker.terminate(); resolve(e.data); };
    worker.onerror = (e) => { clearTimeout(timer); worker.terminate(); reject(new Error(e.message || 'Calendar reader failed')); };
    worker.postMessage({ feeds, range });
  });
}

async function fetchFeed(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit' });
    if (!res.ok) return { url, error: res.status === 404 || res.status === 403 || res.status === 401 ? 'address' : 'server' };
    const text = await res.text();
    if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) return { url, error: 'not-calendar' };
    return { url, text };
  } catch {
    return { url, error: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------------------------------------------------------- Render */

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function dayLabel(offset, date) {
  const dm = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  if (offset === 0) return `Today, ${dm}`;
  if (offset === 1) return `Tomorrow, ${dm}`;
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

function dayHeader(offset, day, linked) {
  const h = node('h2');
  const label = dayLabel(offset, day.date);
  if (linked) {
    const a = node('a', null, label);
    const d = day.date;
    a.href = `https://calendar.google.com/calendar/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
    a.title = 'Open this day in Google Calendar';
    h.append(a);
  } else {
    h.textContent = label;
  }
  return h;
}

function whenLabel(e, now, day) {
  if (e.fullDay) return 'All day';
  if (e.start <= now && now < e.end) return 'Now';
  if (e.start < day.dayStart) return `Until ${hm(e.end)}`;
  return hm(e.start);
}

function eventList(events, now, day) {
  const ol = node('ol', 'events');
  for (const e of events) {
    const li = node('li');
    const when = whenLabel(e, now, day);
    if (when === 'Now') li.className = 'now';
    li.append(node('span', 'when', when), node('span', 'what', e.title));
    const range = e.allDay ? 'All day' : `${hm(e.start)}–${hm(e.end)}`;
    li.title = [e.title, range, e.location].filter(Boolean).join('\n');
    ol.append(li);
  }
  return ol;
}

function render() {
  if (!state) return;
  const { settings, cache, problem } = state;
  const calendars = settings.calendars;
  const linked = calendars.length === 0 || calendars.some(u => u.includes('calendar.google.com'));
  const today = dayAt(0);
  const scrolled = el.scrollTop;  // keep the place when the list redraws each minute
  el.replaceChildren();

  if (!calendars.length) {
    el.append(dayHeader(0, today, true));
    const b = node('button', 'quiet setup', 'Show your schedule from Google Calendar');
    b.type = 'button';
    b.addEventListener('click', () => state.onSetup());
    el.append(b);
    return;
  }

  if (problem === 'permission') {
    el.append(dayHeader(0, today, linked));
    el.append(node('p', 'agenda-note', 'Chrome needs your permission to read your calendar.'));
    const b = node('button', 'quiet setup', 'Allow access');
    b.type = 'button';
    b.addEventListener('click', () => {
      chrome.permissions.request({ origins: originsFor(calendars) }).then((ok) => {
        if (ok) { state.problem = null; refresh(true); }
      });
    });
    el.append(b);
    return;
  }

  const now = Date.now();
  const usable = cache && cache.startKey === today.dateKey && cache.key === calendars.join('\n');

  if (!usable) {
    el.append(dayHeader(0, today, linked));
    el.append(node('p', 'agenda-note', state.loading ? 'Loading your calendar…' : 'Your calendar hasn’t loaded yet.'));
  } else {
    let shownAny = false;
    for (let i = 0; i < DAYS; i++) {
      const day = dayAt(i);
      let events = eventsOnDay(cache.events, day);
      if (i === 0) {
        const hadAny = events.length > 0;
        events = events.filter(e => e.fullDay || e.end > now || (e.end === e.start && e.start > now - 15 * 60000));
        const section = node('section', 'day');
        section.append(dayHeader(0, day, linked));
        if (events.length) section.append(eventList(events, now, day));
        else section.append(node('p', 'agenda-note', hadAny ? 'Nothing else today.' : 'Nothing on your calendar today.'));
        el.append(section);
        shownAny = shownAny || events.length > 0;
        continue;
      }
      if (!events.length) continue;
      const section = node('section', 'day');
      section.append(dayHeader(i, day, linked), eventList(events, now, day));
      el.append(section);
      shownAny = true;
    }
    if (!shownAny) el.append(node('p', 'agenda-note', 'Nothing else on your calendar this week.'));
  }

  const note = problemText(problem, cache);
  if (note) el.append(node('p', 'agenda-note warn', note));
  el.scrollTop = scrolled;
}

function problemText(problem, cache) {
  if (!problem) return '';
  const since = cache ? ` Showing what loaded at ${hm(cache.fetchedAt)}.` : '';
  switch (problem) {
    case 'address': return 'A calendar address no longer works. Copy it again from Google Calendar and paste it under Calendars.';
    case 'not-calendar': return 'One address isn’t a calendar feed. Use the “Secret address in iCal format” from Google Calendar.';
    case 'network': return `Couldn’t reach your calendar.${since}`;
    case 'server': return `Your calendar service had a problem.${since}`;
    default: return `Couldn’t read your calendar.${since}`;
  }
}

/* --------------------------------------------------------------- Refresh */

async function refresh(force = false) {
  if (!state) return;
  const calendars = state.settings.calendars;
  if (!calendars.length) { render(); return; }
  const range = weekRange();
  const key = calendars.join('\n');
  const c = state.cache;
  const fresh = c && c.key === key && c.startKey === range.startKey && Date.now() - c.fetchedAt < TTL;
  if (fresh && !force) { render(); return; }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    state.loading = true;
    try {
      if (!(await hasAccess(calendars))) {
        state.problem = 'permission';
        return;
      }
      render();
      const results = await Promise.all(calendars.map(fetchFeed));
      const feeds = results.filter(r => r.text);
      const failed = results.find(r => r.error);
      if (!feeds.length) {
        state.problem = failed ? failed.error : 'network';
        return;
      }
      const ownerEmails = calendars.map(ownerFromUrl).filter(Boolean);
      const parsed = await parseInWorker(feeds.map(f => ({ url: f.url, text: f.text })), { ...range, ownerEmails });
      state.cache = { key, startKey: range.startKey, fetchedAt: Date.now(), events: parsed.events };
      state.problem = failed ? failed.error : (parsed.errors.length ? 'parse' : null);
      await local.set({ [CACHE_KEY]: state.cache });
    } catch {
      state.problem = 'parse';
    } finally {
      state.loading = false;
      inFlight = null;
      render();
    }
  })();
  return inFlight;
}

export async function initToday(settings, onSetup) {
  const stored = (await local.get(CACHE_KEY))[CACHE_KEY] || null;
  state = { settings, cache: stored, problem: null, loading: false, onSetup };
  render();
  refresh();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  // Re-draw every minute so finished events drop off and "Now" moves along;
  // after midnight the week moves on, so fetch again.
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const c = state.cache;
    if (c && c.startKey !== dayAt(0).dateKey) refresh(true); else render();
  }, 60 * 1000);
  setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, TTL);
}

export function updateTodaySettings(settings) {
  if (!state) return;
  state.settings = settings;
  state.problem = null;
  refresh(true);
}
