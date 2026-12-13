import { DEFAULT_LINKS } from './links.js';
import { inExtension, sync, loadDoc, saveLocal, syncWrite, loadSettings, saveSettings } from './storage.js';
import { initWeather, updateWeatherSettings, searchPlaces } from './weather.js';
import { initToday, updateTodaySettings, normaliseFeedUrl, originsFor } from './today.js';

const $ = (id) => document.getElementById(id);

/* ------------------------------------------------- Left column: views */
// The left column shows the links, or one of three editors in their place.

const groupsEl = $('groups');
const controls = $('controls');
const editors = ['links-editor', 'cal-editor', 'wx-editor'].map($);
let openedFrom = null;

function openView(id) {
  const form = $(id);
  openedFrom = document.activeElement;
  groupsEl.hidden = true;
  controls.hidden = true;
  for (const f of editors) f.hidden = f !== form;
  form.dispatchEvent(new CustomEvent('open'));
}

function closeViews() {
  for (const f of editors) f.hidden = true;
  groupsEl.hidden = false;
  controls.hidden = false;
  if (openedFrom && document.contains(openedFrom) && !openedFrom.closest('[hidden]')) openedFrom.focus();
}

for (const b of document.querySelectorAll('[data-open]')) {
  b.addEventListener('click', () => openView(b.dataset.open));
}
for (const f of editors) {
  f.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeViews(); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && f.id !== 'wx-editor') { e.preventDefault(); f.requestSubmit(); }
  });
  for (const c of f.querySelectorAll('[data-close]')) c.addEventListener('click', closeViews);
}

/* ---------------------------------------------------------------- Links */

let linksText = DEFAULT_LINKS;
let linksT = 0;

function normaliseUrl(raw) {
  let u = raw.trim();
  if (!u) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  try {
    const parsed = new URL(u);
    return ['http:', 'https:', 'mailto:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

// Returns columns, each a list of groups. A line of dashes starts a new column;
// a list without any is split into three columns of similar height.
function parseLinks(text) {
  const columns = [[]];
  let group = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^-{3,}$/.test(line)) {
      if (columns[columns.length - 1].length) columns.push([]);
      group = null;
      continue;
    }
    if (line.startsWith('#')) {
      group = { name: line.replace(/^#+\s*/, ''), links: [] };
      columns[columns.length - 1].push(group);
      continue;
    }
    let name = '', addr = line;
    const bar = line.lastIndexOf('|');
    if (bar !== -1) {
      name = line.slice(0, bar).trim();
      addr = line.slice(bar + 1).trim();
    } else {
      const m = line.match(/^(.*\S)\s+(\S+)$/);
      if (m) { name = m[1]; addr = m[2]; }
    }
    const url = normaliseUrl(addr);
    if (!url) continue;
    if (!group) { group = { name: '', links: [] }; columns[columns.length - 1].push(group); }
    group.links.push({ name: name || new URL(url).hostname.replace(/^www\./, ''), url });
  }
  const cols = columns.map(c => c.filter(g => g.links.length)).filter(c => c.length);
  return cols.length === 1 ? balance(cols[0], 3) : cols;
}

function balance(groups, n) {
  if (groups.length <= n) return groups.map(g => [g]);
  const weight = (g) => g.links.length + 1.5;
  const total = groups.reduce((a, g) => a + weight(g), 0);
  const cols = [[]];
  let acc = 0;
  groups.forEach((g, i) => {
    const left = groups.length - i;
    const colsLeft = n - cols.length;
    if (cols[cols.length - 1].length && colsLeft > 0 &&
        (acc + weight(g) / 2 > total * cols.length / n || left <= colsLeft)) cols.push([]);
    cols[cols.length - 1].push(g);
    acc += weight(g);
  });
  return cols;
}

function iconFor(link) {
  if (inExtension && chrome.runtime && chrome.runtime.getURL) {
    const img = document.createElement('img');
    img.className = 'icon';
    img.alt = '';
    img.src = `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(link.url)}&size=32`;
    return img;
  }
  const span = document.createElement('span');
  span.className = 'icon letter';
  span.textContent = link.name.charAt(0).toUpperCase();
  return span;
}

function renderLinks() {
  groupsEl.replaceChildren();
  for (const column of parseLinks(linksText)) {
    const col = document.createElement('div');
    col.className = 'col';
    for (const g of column) {
      const section = document.createElement('section');
      section.className = 'group';
      if (g.name) {
        const h = document.createElement('h2');
        h.textContent = g.name;
        section.append(h);
      }
      const ul = document.createElement('ul');
      for (const link of g.links) {
        const a = document.createElement('a');
        a.href = link.url;
        a.append(iconFor(link), document.createTextNode(link.name));
        const li = document.createElement('li');
        li.append(a);
        ul.append(li);
      }
      section.append(ul);
      col.append(section);
    }
    groupsEl.append(col);
  }
}

const linksEditor = $('links-editor');
const linksTextEl = $('links-text');

linksEditor.addEventListener('open', () => {
  linksTextEl.value = linksText;
  linksTextEl.focus();
  linksTextEl.setSelectionRange(0, 0);
  linksTextEl.scrollTop = 0;
});
$('links-defaults').addEventListener('click', () => {
  linksTextEl.value = DEFAULT_LINKS;
  linksTextEl.focus();
});
linksEditor.addEventListener('submit', async (e) => {
  e.preventDefault();
  linksText = linksTextEl.value.replace(/\s+$/, '') + '\n';
  linksT = Date.now();
  renderLinks();
  closeViews();
  await saveLocal('links', linksText, linksT);
  await syncWrite('links', linksText, linksT);
});

/* ------------------------------------------------------------- Settings */

let settings = null;

async function applySettings(next, { weather = false, calendars = false } = {}) {
  settings = { ...settings, ...next };
  settings.t = await saveSettings(settings);
  if (weather) updateWeatherSettings(settings);
  if (calendars) updateTodaySettings(settings);
}

/* ---------------------------------------------------- Calendar editor */

const calEditor = $('cal-editor');
const calText = $('cal-text');
const calError = $('cal-error');

function showCalError(msg) {
  calError.textContent = msg;
  calError.hidden = !msg;
}

calEditor.addEventListener('open', () => {
  calText.value = settings.calendars.join('\n');
  showCalError('');
  calText.focus();
});

calEditor.addEventListener('submit', (e) => {
  e.preventDefault();
  const lines = calText.value.split('\n').map(s => s.trim()).filter(Boolean);
  const urls = [];
  for (const line of lines) {
    const u = normaliseFeedUrl(line);
    if (!u) { showCalError(`“${line.slice(0, 60)}” isn’t a web address. Paste the full address starting with https://.`); return; }
    if (/calendar\.google\.com\/calendar\/(u\/\d+\/)?r\b/.test(u) || /calendar\.google\.com\/calendar\/embed/.test(u)) {
      showCalError('That’s a link to the Google Calendar website, not a calendar feed. Copy the “Secret address in iCal format” instead.');
      return;
    }
    if (!urls.includes(u)) urls.push(u);
  }
  showCalError('');

  const save = () => applySettings({ calendars: urls }, { calendars: true }).then(closeViews);
  if (!urls.length || !inExtension || !chrome.permissions) { save(); return; }

  // Must be called straight from the click so Chrome shows its permission prompt.
  chrome.permissions.request({ origins: originsFor(urls) }).then((granted) => {
    if (granted) save();
    else showCalError('Chrome needs permission to read your calendar. Click Save calendars again and choose Allow.');
  }).catch(() => showCalError('Chrome couldn’t ask for permission to read that address.'));
});

/* ----------------------------------------------------- Weather editor */

const wxEditor = $('wx-editor');
const wxCity = $('wx-city');
const wxResults = $('wx-results');
const wxCurrent = $('wx-current');

function describePlace(w) {
  return w.region ? `${w.name}, ${w.region}` : w.name;
}

wxEditor.addEventListener('open', () => {
  wxCity.value = '';
  wxResults.replaceChildren();
  wxCurrent.textContent = settings.weather.name
    ? `Showing weather for ${describePlace(settings.weather)}.`
    : 'Search for your city to show its weather.';
  for (const r of wxEditor.querySelectorAll('input[name="unit"]')) r.checked = r.value === settings.weather.unit;
  wxCity.focus();
});

wxEditor.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = wxCity.value.trim();
  if (!name) return;
  wxResults.replaceChildren();
  const status = document.createElement('li');
  status.className = 'hint';
  status.textContent = 'Searching…';
  wxResults.append(status);
  let places = [];
  try {
    places = await searchPlaces(name);
  } catch {
    status.textContent = 'Couldn’t reach the place search. Try again in a moment.';
    return;
  }
  wxResults.replaceChildren();
  if (!places.length) {
    status.textContent = `No places called “${name}”. Check the spelling or try a nearby larger city.`;
    wxResults.append(status);
    return;
  }
  for (const p of places) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'result';
    b.textContent = describePlace(p);
    b.addEventListener('click', async () => {
      await applySettings({ weather: { ...settings.weather, name: p.name, region: p.region, lat: p.lat, lon: p.lon } }, { weather: true });
      closeViews();
    });
    li.append(b);
    wxResults.append(li);
  }
  wxResults.querySelector('button').focus();
});

for (const r of wxEditor.querySelectorAll('input[name="unit"]')) {
  r.addEventListener('change', () => {
    if (r.checked) applySettings({ weather: { ...settings.weather, unit: r.value } }, { weather: true });
  });
}

/* ---------------------------------------------------------------- Notes */

const notesEl = $('notes');
const statusEl = $('status');

let notesT = 0;          // timestamp of the text currently in the box
let localTimer = null;
let syncTimer = null;
let lastSync = 0;
let pendingLocal = false;
let lastSyncResult = 'synced';

const STATUS = {
  saving: 'Saving…',
  synced: 'Saved',
  local: 'Saved',
  'too-long': 'Saved on this computer. Too long to sync to other computers.',
  failed: 'Saved on this computer. Syncing paused; will retry.',
};
function setStatus(key) { statusEl.textContent = STATUS[key] || ''; }

async function flushLocal() {
  clearTimeout(localTimer);
  localTimer = null;
  if (!pendingLocal) return;
  pendingLocal = false;
  await saveLocal('notes', notesEl.value, notesT);
  // Keep a sync warning visible until a later sync clears it.
  setStatus(['too-long', 'failed'].includes(lastSyncResult) ? lastSyncResult : 'local');
}

async function flushSync() {
  clearTimeout(syncTimer);
  syncTimer = null;
  lastSync = Date.now();
  const result = await syncWrite('notes', notesEl.value, notesT);
  lastSyncResult = result;
  if (!pendingLocal) setStatus(result);
  if (result === 'failed') scheduleSync();
}

// Sync writes are rate-limited by Chrome, so send at most one every 10 s.
function scheduleSync() {
  if (!sync || syncTimer) return;
  const wait = Math.max(1500, 10000 - (Date.now() - lastSync));
  syncTimer = setTimeout(flushSync, wait);
}

notesEl.addEventListener('input', () => {
  notesT = Date.now();
  pendingLocal = true;
  setStatus('saving');
  clearTimeout(localTimer);
  localTimer = setTimeout(flushLocal, 400);
  scheduleSync();
});

// Several new tabs can be open at once. Before typing in this one,
// pick up anything written in another tab or on another computer.
async function refreshNotesIfNewer() {
  if (pendingLocal) return;
  const { text, t } = await loadDoc('notes');
  if (text !== null && t > notesT) {
    notesEl.value = text;
    notesT = t;
  }
}
notesEl.addEventListener('focus', refreshNotesIfNewer);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    flushLocal();
    if (syncTimer) flushSync();
  } else if (document.activeElement !== notesEl) {
    refreshNotesIfNewer();
  }
});
window.addEventListener('pagehide', () => { flushLocal(); });

$('download').addEventListener('click', () => {
  const blob = new Blob([notesEl.value], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `notes-${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

/* ------------------------------------------- Changes from other tabs */

if (inExtension && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes) => {
    if (changes['notes:t'] || changes['notes'] || changes['notes:n']) {
      if (document.activeElement !== notesEl) refreshNotesIfNewer();
    }
    if (changes['links:t'] && linksEditor.hidden) {
      loadDoc('links').then(({ text, t }) => {
        if (text !== null && t > linksT) { linksText = text; linksT = t; renderLinks(); }
      });
    }
    if (changes['settings:t'] && settings) {
      loadSettings().then((s) => {
        if (s.t <= (settings.t || 0)) return;
        const wxChanged = JSON.stringify(s.weather) !== JSON.stringify(settings.weather);
        const calChanged = s.calendars.join('\n') !== settings.calendars.join('\n');
        settings = s;
        if (wxChanged) updateWeatherSettings(settings);
        if (calChanged) updateTodaySettings(settings);
      });
    }
  });
}

/* ---------------------------------------------------------------- Start */

renderLinks();  // defaults first, so the page never flashes empty

(async () => {
  const links = await loadDoc('links');
  if (links.text !== null) {
    linksT = links.t;
    if (links.text !== linksText) { linksText = links.text; renderLinks(); }
  }

  const notes = await loadDoc('notes');
  if (notes.text !== null && notes.t >= notesT) {  // don't clobber typing that beat the load
    notesEl.value = notes.text;
    notesT = notes.t;
  }

  settings = await loadSettings();
  initWeather(settings, () => openView('wx-editor'));
  initToday(settings, () => openView('cal-editor'));
})();
