import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {confirmFolder, previewFolder, readPair} from '../files.mjs';
import {keyOf, plan, queueURL, sources, sync} from '../sync.mjs';

function directory() {
  const data = new Map();
  return {
    data,
    keys: () => data.keys(),
    queryPermission: async () => 'granted',
    async getFileHandle(name, opts) {
      if (!data.has(name)) {
        if (!opts?.create) throw new DOMException('Missing file', 'NotFoundError');
        data.set(name, '');
      }
      return {
        getFile: async () => new Blob([data.get(name)]),
        async createWritable() {
          let draft;
          return {
            async write(content) { draft = content; },
            async close() { data.set(name, draft); },
            async abort() {}
          };
        }
      };
    }
  };
}

function browser() {
  const nodes = [
    {id: 'bar', parentId: '0', folderType: 'bookmarks-bar', title: 'Bar'},
    {id: 'inbox', parentId: 'bar', title: 'TMP'},
    {id: 'sub', parentId: 'inbox', title: 'Subfolder'},
    {id: 'nested', parentId: 'sub', title: 'Nested', url: 'https://example.org/nested', dateAdded: 1},
    {id: 'else', parentId: 'bar', title: 'Other', url: 'https://example.org/other', dateAdded: 2},
    {id: 'one', parentId: 'inbox', title: 'One', url: 'https://example.org/one', dateAdded: 3000}
  ];
  const moves = [];
  const api = {
    search: async ({title}) => structuredClone(nodes.filter(n => n.title === title)),
    get: async id => structuredClone(nodes.filter(n => n.id === id)),
    getChildren: async id => structuredClone(nodes.filter(n => n.parentId === id)),
    async create(node) {
      nodes.push({...node, id: 'archive'});
      return structuredClone(nodes.at(-1));
    },
    async move(id, {parentId}) {
      const node = nodes.find(n => n.id === id);
      moves.push([id, parentId]);
      node.parentId = parentId;
      return structuredClone(node);
    }
  };
  return {api, moves, nodes};
}

async function start() {
  const dir = directory();
  const preview = await previewFolder(dir);
  const {channel} = await confirmFolder(dir, preview);
  const config = {dir, channel, id: 'inbox'};
  return {dir, config, ...browser()};
}

async function receipt(ctx) {
  const file = JSON.parse(ctx.dir.data.get('filed.json'));
  const node = ctx.nodes.find(n => n.id === 'one');
  file.items.push({
    key: await keyOf(node), page: 'https://app.notion.com/p/' + 'a'.repeat(32),
    destination: 'Reading', filed: '2000-01-01'
  });
  ctx.dir.data.set('filed.json', JSON.stringify(file));
}

test('a preview is read-only and new folders have independent channels', async () => {
  const dir = directory();
  const p = await previewFolder(dir);
  assert.equal(dir.data.size, 0);
  const {api} = browser();
  assert.equal((await plan(api, 'inbox', p.filed)).items.length, 1);
  assert.equal(dir.data.size, 0);
  const pair = await confirmFolder(dir, p);
  assert.notEqual(pair.channel, (await previewFolder(directory())).channel);
  assert.equal((await previewFolder(dir)).fresh, false);
  assert.deepEqual(await readPair(dir, pair.channel), pair);
  await assert.rejects(previewFolder(dir, crypto.randomUUID()));
  await assert.rejects(previewFolder(directory(), pair.channel));
});

test('a nonempty folder, partial sync, or a late file cannot be reset', async () => {
  const dir = directory();
  const preview = await previewFolder(dir);
  dir.data.set('notes.txt', 'leave this alone');
  await assert.rejects(previewFolder(dir));
  await assert.rejects(confirmFolder(dir, preview));
  assert.equal(dir.data.get('notes.txt'), 'leave this alone');
  const ctx = await start();
  ctx.dir.data.delete('filed.json');
  await assert.rejects(previewFolder(ctx.dir));
  await assert.rejects(sync(ctx.api, ctx.config));
  assert.equal(ctx.moves.length, 0);
  assert.equal(ctx.dir.data.size, 1);
});

test('only direct bookmarks queue, and only matching receipts move them once', async () => {
  const ctx = await start();
  const {api, config, dir} = ctx;
  assert.deepEqual((await sources(api)).map(n => n.id), ['inbox']);
  assert.deepEqual(await sync(api, config), {moved: 0, pending: 1, skipped: 0});
  const first = JSON.parse(dir.data.get('pending.json'));
  assert.deepEqual(first.items.map(n => n.title), ['One']);
  assert.equal(first.items[0].key, await keyOf(ctx.nodes.at(-1)));
  await receipt(ctx);
  const saved = dir.data.get('filed.json');
  assert.deepEqual(await sync(api, config), {moved: 1, pending: 0, skipped: 0});
  await sync(api, config);
  assert.deepEqual(ctx.moves, [['one', 'archive']]);
  assert.equal(dir.data.get('filed.json'), saved);
  assert.deepEqual(JSON.parse(dir.data.get('pending.json')).items, []);
});

test('edits during sync invalidate a receipt', async () => {
  const ctx = await start();
  await receipt(ctx);
  const get = ctx.api.get;
  ctx.api.get = id => {
    if (id === 'one') ctx.nodes.find(n => n.id === id).title = 'Revised';
    return get(id);
  };
  await sync(ctx.api, ctx.config);
  assert.equal(ctx.moves.length, 0);
  assert.equal((await sync(ctx.api, ctx.config)).pending, 1);
});

test('invalid state stops sync before any moves', async () => {
  for (const change of [
    ctx => ctx.dir.queryPermission = async () => 'prompt',
    ctx => ctx.dir.data.set('filed.json', '{'),
    ctx => ctx.nodes[1].title = 'Different name',
    ctx => ctx.nodes[0].folderType = 'mobile',
    ctx => ctx.config.channel = crypto.randomUUID(),
    ctx => ctx.nodes.push(...['a', 'b'].map(id => ({title: 'Processed', parentId: 'bar', id}))),
    ctx => ctx.dir.data.set('filed.json', ctx.dir.data.get('filed.json').replace('app.notion.com', 'example.org'))
  ]) {
    const ctx = await start();
    await receipt(ctx);
    change(ctx);
    await assert.rejects(sync(ctx.api, ctx.config));
    assert.deepEqual(ctx.moves, []);
  }
});

test('obvious private URLs are skipped and tracking parameters are reduced', () => {
  for (const url of [
    'file:///folder', 'chrome://settings', 'https://localhost', 'http://127.0.0.1',
    'http://[::1]', 'http://host.local', 'https://example.org/?token=sample',
    'https://example.org/#access_token=sample', 'https://example.org/reset-password/link'
  ]) assert.equal(queueURL(url), null);
  assert.equal(queueURL('https://www.google.com/search?q=example&client=ignore#ebo=0'),
    'https://www.google.com/search?q=example');
  assert.equal(queueURL('https://x.com/example/status/123?s=1'), 'https://x.com/example/status/123');
  assert.equal(queueURL('https://example.org/read?id=1#chapter'), 'https://example.org/read?id=1#chapter');
});

test('the manifest requests no host access or content scripts', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.permissions.sort(), ['alarms', 'bookmarks']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/);
});

test('mixed file pairs and stale queue writes are rejected', async () => {
  const a = await start();
  const b = await start();
  const {replaceQueue} = await import('../files.mjs');
  const before = await readPair(a.dir, a.config.channel);
  await sync(a.api, a.config);
  await assert.rejects(replaceQueue(a.dir, before, [{key: 'unexpected'}]));
  const queue = a.dir.data.get('pending.json');
  a.dir.data.set('filed.json', b.dir.data.get('filed.json'));
  await assert.rejects(sync(a.api, a.config));
  assert.equal(a.dir.data.get('pending.json'), queue);
  assert.deepEqual(a.moves, []);
});

test('the worker wakes on both an edit and a periodic check', async t => {
  const listeners = {};
  const event = name => ({addListener(fn) { listeners[name] = fn; }});
  let alarm, wakes = 0;
  const oldChrome = globalThis.chrome;
  const oldLock = Object.getOwnPropertyDescriptor(navigator, 'locks');
  t.after(() => {
    if (oldChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = oldChrome;
    if (oldLock) Object.defineProperty(navigator, 'locks', oldLock);
    else delete navigator.locks;
  });
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {async request() { wakes++; }}
  });
  globalThis.chrome = {
    runtime: {onInstalled: event('install'), onStartup: event('start'), onMessage: event('message')},
    alarms: {
      onAlarm: event('alarm'), get: async () => true,
      create(name) { alarm = name; }
    },
    action: {onClicked: event('click')},
    bookmarks: {
      onCreated: event('create'), onMoved: event('move'), onChanged: event('change'),
      onRemoved: event('remove'), onImportEnded: event('import')
    }
  };
  await import('../worker.js');
  listeners.change();
  assert.equal(alarm, 'changes');
  listeners.alarm({name: alarm});
  listeners.alarm({name: 'check-drive'});
  listeners.alarm({name: 'another-alarm'});
  assert.equal(wakes, 2);
});
