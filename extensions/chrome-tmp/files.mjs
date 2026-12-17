// Each side has one file to write. The channel ties the pair to the directory
// selected at setup. It prevents accidental mix-ups, not malicious edits.
const PENDING = 'pending.json';
const FILED = 'filed.json';
const MAX_BYTES = 16_000_000;
const KEY = /^[a-f0-9]{64}$/;
const PAGE = /^https:\/\/app\.notion\.com\/p\/[a-f0-9]{32}$/i;
const CHANNEL = /^[a-z0-9_-]{16,128}$/i;

function checkEnvelope(body, name) {
  if (body?.schema !== 1 || typeof body.channel !== 'string' ||
      !CHANNEL.test(body.channel) || !Array.isArray(body.items)) {
    throw Error('Unexpected format in ' + name + '. Sync paused.');
  }
  const seen = new Set();
  for (const row of body.items) {
    if (typeof row?.key !== 'string' || !KEY.test(row.key) || seen.has(row.key)) {
      throw Error('Invalid or duplicate bookmark key in ' + name + '.');
    }
    seen.add(row.key);
    if (name === FILED) {
      if (typeof row.page !== 'string' || !PAGE.test(row.page) ||
          typeof row.destination !== 'string' || !row.destination.trim() ||
          typeof row.filed !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.filed)) {
        throw Error('A filing record is incomplete. Check filed.json.');
      }
    } else if (typeof row.url !== 'string' || typeof row.title !== 'string' ||
               typeof row.saved !== 'string' || !Number.isFinite(Date.parse(row.saved))) {
      throw Error('An entry in pending.json is incomplete.');
    }
  }
}

async function read(dir, name) {
  const handle = await dir.getFileHandle(name);
  const file = await handle.getFile();
  if (file.size > MAX_BYTES) throw Error(name + ' is too large. Sync paused.');
  let body;
  try {
    body = JSON.parse(await file.text());
  } catch {
    throw Error('Could not read ' + name + '. Wait for file sync and retry.');
  }
  checkEnvelope(body, name);
  return body;
}

async function write(handle, body) {
  const data = JSON.stringify(body, null, 2) + '\n';
  if (new TextEncoder().encode(data).length > MAX_BYTES) {
    throw Error('The queue exceeds the file size limit. Sync paused.');
  }
  const stream = await handle.createWritable();
  try {
    await stream.write(data);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
}

async function permission(dir) {
  if (!dir || await dir.queryPermission({mode: 'readwrite'}) !== 'granted') {
    throw Error('Reconnect the sync folder and allow read and write access.');
  }
}

export async function readPair(dir, expected) {
  await permission(dir);
  const [pending, filed] = await Promise.all([read(dir, PENDING), read(dir, FILED)]);
  if (pending.channel !== filed.channel || (expected && expected !== filed.channel)) {
    throw Error('Folder mismatch. Reconnect the original sync folder.');
  }
  return {channel: filed.channel, pending: pending.items, filed: filed.items};
}

// A preview reads the folder but never creates files. Never treat a missing
// receipt file in an existing pair as an invitation to reset its history.
export async function previewFolder(dir, expected) {
  await permission(dir);
  const entries = new Set();
  for await (const name of dir.keys()) {
    if (name !== '.DS_Store' && name !== 'desktop.ini') entries.add(name);
  }
  if (entries.size === 0 && !expected) {
    return {fresh: true, channel: crypto.randomUUID(), filed: [], pending: []};
  }
  if (entries.size !== 2 || !entries.has(PENDING) || !entries.has(FILED)) {
    throw Error('Use a dedicated empty folder or the folder with both sync files.');
  }
  return {fresh: false, ...await readPair(dir, expected)};
}

export async function confirmFolder(dir, preview) {
  if (preview.fresh) {
    const current = await previewFolder(dir);
    if (!current.fresh) throw Error('The folder changed. Preview it again.');
    for (const name of [FILED, PENDING]) {
      const handle = await dir.getFileHandle(name, {create: true});
      if ((await handle.getFile()).size !== 0) throw Error('A file appeared during setup. Sync paused.');
      await write(handle, {schema: 1, channel: preview.channel, items: []});
    }
  }
  return readPair(dir, preview.channel);
}

export async function replaceQueue(dir, previous, items) {
  if (JSON.stringify(items) === JSON.stringify(previous.pending)) return;
  const live = await read(dir, PENDING);
  if (live.channel !== previous.channel ||
      JSON.stringify(live.items) !== JSON.stringify(previous.pending)) {
    throw Error('The queue changed during sync. Try again on one computer.');
  }
  await write(await dir.getFileHandle(PENDING), {schema: 1, channel: previous.channel, items});
}
