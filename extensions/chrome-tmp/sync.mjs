import {readPair, replaceQueue} from './files.mjs';

const isBookmark = node => typeof node?.url === 'string';
const isBar = node => node?.folderType === 'bookmarks-bar' ||
  (node?.id === '1' && node.parentId === '0' && !node.folderType);
const isInbox = node => node?.title === 'TMP' && !isBookmark(node) && !node.unmodifiable;

export async function sources(api) {
  const list = [];
  for (const node of await api.search({title: 'TMP'})) {
    if (isInbox(node) && node.parentId && isBar((await api.get(node.parentId))[0])) {
      list.push(node);
    }
  }
  return list;
}

async function source(api, id) {
  const [node] = await api.get(id).catch(() => []);
  if (!isInbox(node) || !isBar((await api.get(node.parentId))[0])) {
    throw Error('TMP moved or changed. Check the bookmarks bar, then reconnect.');
  }
  return node;
}

// Use the original title and URL so that an edit invalidates a prior receipt.
export async function keyOf(node) {
  const text = [Math.floor(node.dateAdded / 1000), node.url, node.title].join('\n');
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}

const sensitive = /token|credential|password|auth|signature|secret|passcode|api[-_]?key|^(?:code|sig|sid|session|sessionid|key|jwt|otp|pin|pwd|state|sso|ticket|access|x-amz-.+|x-goog-.+)$/i;

// Best effort. Only put links intended for the filing task in TMP.
export function queueURL(input) {
  if (typeof input !== 'string' || input.length > 8192) return null;
  let url;
  try { url = new URL(input); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!/^https?:$/.test(url.protocol) || url.username || url.password ||
      !host.includes('.') || host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      /(?:^|\.)(localhost|local|internal|test|lan|home|onion)$/.test(host)) return null;
  for (const name of url.searchParams.keys()) if (sensitive.test(name)) return null;
  if (/token|signature|password|[?&#](?:key|auth|code|session|sig|secret|otp)=/i.test(url.hash) ||
      /\/(?:password-reset|reset-password|magic-link|oauth|sso|verify-email)(?:\/|$)/i.test(url.pathname)) {
    return null;
  }
  if (/^(?:www\.|mobile\.)?(?:x|twitter)\.com$/.test(host)) {
    const match = url.pathname.match(/^\/([A-Za-z0-9_]+)\/status\/(\d+)\/?$/);
    if (match) return 'https://x.com/' + match[1] + '/status/' + match[2];
  }
  if (/^(?:www\.)?google\.com$/.test(host) && url.pathname === '/search' && url.searchParams.has('q')) {
    for (const name of [...url.searchParams.keys()]) {
      if (!['q', 'tbm', 'udm', 'tbs', 'start'].includes(name)) url.searchParams.delete(name);
    }
    if (/^#ebo=/.test(url.hash)) url.hash = '';
    return url.href;
  }
  return input;
}

export async function plan(api, id, filed) {
  const tmp = await source(api, id);
  const done = new Set(filed.map(row => row.key));
  const queue = new Map();
  const ready = [];
  let skipped = 0;
  for (const node of await api.getChildren(id)) {
    if (!isBookmark(node) || node.parentId !== id) continue;
    const url = queueURL(node.url);
    if (!url || !Number.isFinite(node.dateAdded) || node.unmodifiable) {
      skipped++;
      continue;
    }
    const key = await keyOf(node);
    if (done.has(key)) ready.push({node, key});
    else queue.set(key, {key, url, title: node.title.slice(0, 1200), saved: new Date(node.dateAdded).toISOString()});
  }
  if (queue.size > 3000) throw Error('Too many links in TMP. Sync paused.');
  return {tmp, ready, items: [...queue.values()], skipped};
}

async function archiveFolder(api, parentId) {
  const matches = (await api.search({title: 'Processed'})).filter(node =>
    node.parentId === parentId && !isBookmark(node) && node.title === 'Processed');
  if (matches.length > 1 || matches[0]?.unmodifiable) {
    throw Error('Keep just one editable Processed folder beside TMP.');
  }
  return matches[0] || api.create({title: 'Processed', parentId});
}

export async function sync(api, config) {
  const {dir, id, channel} = config;
  if (!channel) throw Error('Please disconnect and pair your sync folder again.');
  const pair = await readPair(dir, channel);
  const {tmp, items, ready, skipped} = await plan(api, id, pair.filed);
  await replaceQueue(dir, pair, items);

  let moved = 0;
  if (ready.length) {
    const target = await archiveFolder(api, tmp.parentId);
    for (const {node, key} of ready) {
      const parent = await source(api, id);
      const [archive] = await api.get(target.id);
      if (archive?.parentId !== parent.parentId || archive.title !== 'Processed' ||
          isBookmark(archive) || archive.unmodifiable) throw Error('Processed changed. Sync paused.');
      const [live] = await api.get(node.id).catch(() => []);
      if (!isBookmark(live) || live.parentId !== id || live.unmodifiable ||
          live.dateAdded !== node.dateAdded || await keyOf(live) !== key) continue;
      await api.move(live.id, {parentId: archive.id});
      moved++;
    }
  }
  return {moved, pending: items.length, skipped};
}
