/*
 * Storage model
 * - Every document (the notes, the link list, settings) is saved to
 *   chrome.storage.local, the source of truth on this computer.
 * - A copy also goes to chrome.storage.sync, so it follows your Chrome profile
 *   to other computers. Sync allows ~8 KB per item and ~100 KB in total, so
 *   text is split into chunks, and very long notes stay local only.
 * - Each save carries a timestamp; on load, the newer of local/sync wins.
 * Outside Chrome (opening the HTML file directly), localStorage stands in.
 */

export const inExtension = typeof chrome !== 'undefined' && !!(chrome.storage && chrome.storage.local);

export const local = inExtension ? chrome.storage.local : {
  async get(keys) {
    const out = {};
    for (const k of [].concat(keys)) {
      const v = localStorage.getItem('nt:' + k);
      if (v !== null) out[k] = JSON.parse(v);
    }
    return out;
  },
  async set(obj) {
    for (const [k, v] of Object.entries(obj)) localStorage.setItem('nt:' + k, JSON.stringify(v));
  },
};
export const sync = inExtension && chrome.storage.sync ? chrome.storage.sync : null;

const CHUNK_BYTES = 6000;  // per sync item (limit 8192 incl. key)
const SYNC_MAX = { notes: 82000, links: 12000, settings: 6000 };  // total sync quota is 102400

// Bytes a character takes inside a JSON string, as Chrome counts sync quota.
function jsonBytes(ch) {
  const c = ch.codePointAt(0);
  if (ch === '"' || ch === '\\' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\b' || ch === '\f') return 2;
  if (c < 0x20) return 6;
  if (c < 0x80) return 1;
  if (c < 0x800) return 2;
  if (c < 0x10000) return 3;
  return 4;
}

function splitForSync(text) {
  const chunks = [];
  let cur = [], size = 0, total = 0;
  for (const ch of text) {
    const b = jsonBytes(ch);
    if (size + b > CHUNK_BYTES) { chunks.push(cur.join('')); cur = []; size = 0; }
    cur.push(ch); size += b; total += b;
  }
  chunks.push(cur.join(''));
  return { chunks, total };
}

async function syncRead(name) {
  if (!sync) return null;
  try {
    const meta = await sync.get([name + ':n', name + ':t']);
    const n = meta[name + ':n'];
    if (!n) return null;
    const keys = Array.from({ length: n }, (_, i) => `${name}:${i}`);
    const parts = await sync.get(keys);
    if (keys.some(k => typeof parts[k] !== 'string')) return null;
    return { text: keys.map(k => parts[k]).join(''), t: meta[name + ':t'] || 0 };
  } catch {
    return null;
  }
}

// Returns 'synced', 'local', 'too-long' or 'failed'.
export async function syncWrite(name, text, t) {
  if (!sync) return 'local';
  const { chunks, total } = splitForSync(text);
  if (total > SYNC_MAX[name]) return 'too-long';
  try {
    const prev = (await sync.get(name + ':n'))[name + ':n'] || 0;
    const obj = { [name + ':n']: chunks.length, [name + ':t']: t };
    chunks.forEach((c, i) => { obj[`${name}:${i}`] = c; });
    await sync.set(obj);
    if (prev > chunks.length) {
      await sync.remove(Array.from({ length: prev - chunks.length }, (_, i) => `${name}:${chunks.length + i}`));
    }
    return 'synced';
  } catch {
    return 'failed';
  }
}

export async function loadDoc(name) {
  const l = await local.get([name, name + ':t']);
  let text = typeof l[name] === 'string' ? l[name] : null;
  let t = l[name + ':t'] || 0;
  const s = await syncRead(name);
  if (s && s.t > t) {
    text = s.text; t = s.t;
    await local.set({ [name]: text, [name + ':t']: t });
  }
  return { text, t };
}

export function saveLocal(name, text, t) {
  return local.set({ [name]: text, [name + ':t']: t });
}

/* ------------------------------------------------------------- Settings */

export const DEFAULT_SETTINGS = {
  weather: { name: '', region: '', lat: null, lon: null, unit: 'celsius' },  // no city until one is chosen
  calendars: [],
};

export async function loadSettings() {
  const { text, t } = await loadDoc('settings');
  let saved = {};
  try { saved = text ? JSON.parse(text) : {}; } catch { saved = {}; }
  return {
    t,
    weather: { ...DEFAULT_SETTINGS.weather, ...(saved.weather || {}) },
    calendars: Array.isArray(saved.calendars) ? saved.calendars : [],
  };
}

export async function saveSettings(settings) {
  const t = Date.now();
  const text = JSON.stringify({ weather: settings.weather, calendars: settings.calendars });
  await saveLocal('settings', text, t);
  await syncWrite('settings', text, t);
  return t;
}
