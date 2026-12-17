import {getState, putState, describe} from './state.mjs';
import {previewFolder, confirmFolder} from './files.mjs';
import {sources, plan} from './sync.mjs';

const el = id => document.getElementById(id);
const show = (id, visible) => { el(id).hidden = !visible; };
const tell = (id, value) => { el(id).textContent = value; };
const warn = message => { tell('alert', message || ''); show('alert', !!message); };
let candidate;

async function command(fn) {
  const buttons = document.querySelectorAll('button');
  buttons.forEach(button => button.disabled = true);
  warn('');
  try { await fn(); }
  catch (error) { warn(describe(error)); }
  finally { buttons.forEach(button => button.disabled = false); }
}

async function render() {
  candidate = null;
  const config = await getState('config');
  const result = await getState('status');
  show('start', false);
  show('refresh', !!config);
  show('stop', !!config);
  show('source', false);
  show('connect', !config || !!result?.error);
  el('connect').classList.remove('quiet');
  if (config) {
    tell('title', 'Bookmark sync');
    tell('state', result?.error ? 'Check connection' : 'Connected');
    tell('info', result?.at ?
      'Last checked ' + new Date(result.at).toLocaleString() +
      '. Waiting for Notion · ' + result.pending + '   /   Moved to Processed · ' +
      result.total + '   /   Skipped · ' + result.skipped :
      'Use Sync now to check for verified links.');
    tell('connect', 'Reconnect folder');
    warn(result?.error || (result?.skipped ? 'Skipped links stayed in TMP. Check them for private or unsupported addresses.' : ''));
    return;
  }
  tell('title', 'Connect your bookmarks');
  tell('connect', 'Choose sync folder');
  const folders = await sources(chrome.bookmarks);
  const select = el('choice');
  select.replaceChildren();
  show('source', folders.length > 1);
  if (folders.length > 1) select.add(new Option('Choose one…', ''));
  for (const folder of folders) {
    const kids = (await chrome.bookmarks.getChildren(folder.id)).filter(node => node.url);
    const kind = folder.syncing ? 'Account' : 'Local';
    select.add(new Option(kind + ' · ' + kids.length + ' bookmarks · ' +
      (kids[0]?.title || 'Empty').slice(0, 45), folder.id));
  }
  if (!folders.length) {
    tell('state', 'TMP not found');
    tell('info', 'Create TMP directly on the bookmarks bar or wait for Chrome to sync, then reload this page.');
    show('connect', false);
  } else {
    tell('state', 'Ready to connect');
    tell('info', 'Pick an empty private folder outside the extension directory. Review the preview before anything changes.');
  }
}

async function run() {
  const status = await chrome.runtime.sendMessage({type: 'sync'});
  await render();
  if (status?.error) warn(status.error);
}

el('connect').onclick = () => command(async () => {
  if (!window.showDirectoryPicker) throw Error('Open extension options in a desktop Chrome tab.');
  let dir;
  try { dir = await window.showDirectoryPicker({mode: 'readwrite', id: 'tmp-drive'}); }
  catch (error) { if (error.name === 'AbortError') return; throw error; }

  candidate = null;
  show('start', false);
  const config = await getState('config');
  const id = config?.id || el('choice').value;
  if (!id) throw Error('Choose the TMP bookmark folder first.');
  const preview = await previewFolder(dir, config?.channel);
  const {ready, items, skipped} = await plan(chrome.bookmarks, id, preview.filed);
  candidate = {dir, id, preview};
  show('source', false);
  show('refresh', false);
  show('start', true);
  tell('state', 'Preview · ' + dir.name);
  const mode = preview.fresh ? 'Create two files in this folder. ' : 'Use the existing sync files. ';
  tell('info', mode + ready.length + ' filed bookmarks will move to Processed. ' +
    items.length + ' links will be queued. ' + skipped + ' will be skipped. Nothing will be deleted.');
  tell('connect', 'Choose again');
  el('connect').classList.add('quiet');
});

el('start').onclick = () => command(async () => {
  if (!candidate) throw Error('Choose the folder again.');
  await navigator.locks.request('chrome-tmp-cycle', async () => {
    const {dir, id, preview} = candidate;
    const {channel} = await confirmFolder(dir, preview);
    await putState('config', {dir, id, channel});
  });
  await run();
});

el('refresh').onclick = () => command(run);
el('stop').onclick = () => command(async () => {
  await navigator.locks.request('chrome-tmp-cycle', async () => {
    await putState('config', null);
    await putState('status', null);
  });
  await chrome.action.setBadgeText({text: ''});
  await render();
});

command(render);
