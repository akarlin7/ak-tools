// Works out which calendar events fall on a given day.
// Input: the text of one or more iCalendar (.ics) feeds. Recurring events,
// moved or cancelled occurrences, all-day events, and time zones are handled
// here, using ical.js for parsing and recurrence rules and the browser's own
// time-zone database (Intl) for converting wall-clock times.

import ICAL from './lib/ical.js';

const MAX_OCCURRENCES = 100000;  // per recurring event; a daily event since 1990 is ~13k

/* ------------------------------------------------------------ Time zones */

const formatters = new Map();
function zoneFormatter(tz) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
}

// "/freeassociation.sourceforge.net/Tzfile/Europe/London" -> "Europe/London"
function normaliseTzid(tzid) {
  if (!tzid) return null;
  const t = String(tzid).replace(/^"|"$/g, '');
  const m = t.match(/(?:^|\/)((?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+\-/]+)$/);
  return m ? m[1] : t;
}

function ianaZone(tzid) {
  const tz = normaliseTzid(tzid);
  if (!tz || tz === 'floating') return null;
  try { zoneFormatter(tz); return tz; } catch { return null; }
}

function zoneOffsetMs(epochMs, tz) {
  const v = {};
  for (const p of zoneFormatter(tz).formatToParts(new Date(epochMs))) v[p.type] = p.value;
  const asUtc = Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour % 24, +v.minute, +v.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

// Wall-clock time in a zone -> epoch ms.
function zonedToEpoch(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const off1 = zoneOffsetMs(guess, tz);
  let t = guess - off1;
  const off2 = zoneOffsetMs(t, tz);
  if (off2 !== off1) t = guess - off2;
  return t;
}

// `hint` is the TZID written on the event itself. Repeating occurrences come
// out of ical.js without their zone name, so the hint is what keeps them right.
function toEpoch(time, hint) {
  const zone = time.zone;
  if (zone && zone.tzid === 'UTC') {
    return Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
  }
  const tz = ianaZone(hint) || ianaZone(time.timezone) || ianaZone(zone && zone.tzid);
  if (tz) return zonedToEpoch(time.year, time.month, time.day, time.hour, time.minute, time.second, tz);
  // Non-standard zone names (e.g. Outlook's "SE Asia Standard Time") use the feed's VTIMEZONE rules.
  const registered = (hint && ICAL.TimezoneService.has(hint) && ICAL.TimezoneService.get(hint)) ||
    (zone && zone.tzid && zone.tzid !== 'floating' ? zone : null);
  if (registered) {
    const t = time.clone();
    t.zone = registered;
    return t.toUnixTime() * 1000;
  }
  return new Date(time.year, time.month - 1, time.day, time.hour, time.minute, time.second).getTime();
}

function tzParam(item, prop) {
  const p = item.component.getFirstProperty(prop);
  return p ? p.getParameter('tzid') || null : null;
}

const ymd = (t) => t.year * 10000 + t.month * 100 + t.day;

function addDaysYmd(n, days) {
  const d = new Date(Date.UTC(Math.floor(n / 10000), Math.floor(n / 100) % 100 - 1, n % 100 + days));
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}

/* ---------------------------------------------------------------- Events */

function isDeclined(event, ownerEmails) {
  if (!ownerEmails.size) return false;
  for (const p of event.component.getAllProperties('attendee')) {
    const who = String(p.getFirstValue() || '').replace(/^mailto:/i, '').toLowerCase();
    if (ownerEmails.has(who) && String(p.getParameter('partstat') || '').toUpperCase() === 'DECLINED') return true;
  }
  return false;
}

function isCancelled(event) {
  return String(event.component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED';
}

/**
 * Events that overlap a span of local days.
 * @param {string} icsText
 * @param {{rangeStart:number, rangeEnd:number, startKey:number, endKey:number, ownerEmails?:string[]}} range
 *   rangeStart/rangeEnd: epoch ms of local midnight on the first day / the day after the last;
 *   startKey/endKey: the same days as YYYYMMDD (endKey exclusive).
 * @returns {{uid:string,title:string,location:string,allDay:boolean,start:number,end:number,startKey?:number,endKey?:number}[]}
 *   Timed events carry start/end (epoch ms); all-day events carry startKey/endKey (YYYYMMDD, end exclusive).
 */
export function eventsInRange(icsText, range) {
  const { rangeStart, rangeEnd, startKey, endKey } = range;
  const ownerEmails = new Set((range.ownerEmails || []).map(e => e.toLowerCase()));
  const lastWallDay = addDaysYmd(endKey, 2);  // stop expanding past this (covers far-off time zones)

  const cal = new ICAL.Component(ICAL.parse(icsText));
  for (const vtz of cal.getAllSubcomponents('vtimezone')) {
    try {
      const tz = new ICAL.Timezone(vtz);
      if (tz.tzid && !ICAL.TimezoneService.has(tz.tzid)) ICAL.TimezoneService.register(tz);
    } catch { /* a broken VTIMEZONE only affects its own events */ }
  }

  const masters = new Map();
  const exceptions = [];
  for (const ve of cal.getAllSubcomponents('vevent')) {
    let ev;
    try { ev = new ICAL.Event(ve, { strictExceptions: false }); } catch { continue; }
    if (!ev.startDate) continue;
    if (ev.isRecurrenceException()) exceptions.push(ev);
    else if (!masters.has(ev.uid)) masters.set(ev.uid, ev);
  }

  for (const ex of exceptions) {
    const m = masters.get(ex.uid);
    if (m) { try { if (m.isRecurring()) m.relateException(ex); } catch { /* keep as standalone */ } }
  }

  const out = [];
  const consider = (item, start, end, uid) => {
    if (!start || isCancelled(item) || isDeclined(item, ownerEmails)) return;
    const base = { uid, title: item.summary || '(No title)', location: item.location || '' };
    if (start.isDate) {
      const s = ymd(start);
      let e = end ? ymd(end) : addDaysYmd(s, 1);
      if (e <= s) e = addDaysYmd(s, 1);
      if (s < endKey && e > startKey) out.push({ ...base, allDay: true, startKey: s, endKey: e, start: 0, end: 0 });
      return;
    }
    const startTz = tzParam(item, 'dtstart');
    const endTz = tzParam(item, 'dtend') || startTz;
    const s = toEpoch(start, startTz);
    let e = end ? toEpoch(end, endTz) : s;
    if (e < s) e = s;
    const overlaps = e > s ? (s < rangeEnd && e > rangeStart) : (s >= rangeStart && s < rangeEnd);
    if (overlaps) out.push({ ...base, allDay: false, start: s, end: e });
  };

  for (const ev of masters.values()) {
    try {
      if (!ev.isRecurring()) { consider(ev, ev.startDate, ev.endDate, ev.uid); continue; }
      const it = ev.iterator();
      let next, n = 0;
      while ((next = it.next()) && n++ < MAX_OCCURRENCES) {
        if (ymd(next) > lastWallDay) break;
        const d = ev.getOccurrenceDetails(next);
        if (d.item !== ev) continue;  // moved/edited occurrences are handled below
        consider(ev, d.startDate, d.endDate, ev.uid);
      }
    } catch { /* skip an event with a malformed rule rather than lose the whole calendar */ }
  }

  // Edited or moved occurrences (and ones whose series isn't in the feed).
  for (const ex of exceptions) {
    try { consider(ex, ex.startDate, ex.endDate, ex.uid); } catch { /* skip */ }
  }

  return out;
}

/** Merge events from several feeds and drop duplicates (the same event on two calendars). */
export function mergeEvents(lists) {
  const seen = new Set();
  const all = [];
  for (const list of lists) {
    for (const e of list) {
      const key = e.allDay ? `${e.uid}|d${e.startKey}` : `${e.uid}|${e.start}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(e);
    }
  }
  return all;
}

/**
 * The events on one local day, all-day ones first, then by start time.
 * @param {{dayStart:number, dayEnd:number, dateKey:number}} day
 */
export function eventsOnDay(events, day) {
  return events
    .filter(e => e.allDay
      ? e.startKey <= day.dateKey && day.dateKey < e.endKey
      : (e.end > e.start ? e.start < day.dayEnd && e.end > day.dayStart : e.start >= day.dayStart && e.start < day.dayEnd))
    .map(e => ({ ...e, fullDay: e.allDay || (e.start <= day.dayStart && e.end >= day.dayEnd) }))
    .sort((a, b) => (b.fullDay - a.fullDay) || (a.start - b.start) || a.title.localeCompare(b.title));
}

/** Google's secret address contains the calendar's ID; for a person's own calendar that's their email. */
export function ownerFromUrl(url) {
  const m = String(url).match(/calendar\.google\.com\/calendar\/ical\/([^/]+)\//);
  if (!m) return null;
  const id = decodeURIComponent(m[1]).toLowerCase();
  return /@(group|import|resource)\.calendar\.google\.com$/.test(id) || !id.includes('@') ? null : id;
}
