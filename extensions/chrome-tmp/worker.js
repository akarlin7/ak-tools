import {getState, putState, describe} from './state.mjs';
import {sync} from './sync.mjs';

async function badge(text, color) {
  await chrome.action.setBadgeBackgroundColor({color});
  await chrome.action.setBadgeText({text});
}

function run() {
  return navigator.locks.request('chrome-tmp-cycle', async () => {
    const config = await getState('config');
    if (!config) {
      await badge('', '#235d52');
      return {inactive: true};
    }
    const prev = await getState('status');
    let next;
    try {
      const result = await sync(chrome.bookmarks, config);
      next = {...result, at: Date.now(), total: (prev?.total || 0) + result.moved};
      const count = result.pending ? String(result.pending) : '';
      await badge(result.skipped ? '!' : count, result.skipped ? '#b3501a' : '#235d52');
    } catch (error) {
      next = {...prev, error: describe(error), failed: Date.now()};
      await badge('!', '#b3501a');
    }
    await putState('status', next);
    return next;
  });
}

const periodic = 'check-drive';
const changes = 'changes';
async function ensureAlarm() {
  if (!await chrome.alarms.get(periodic)) {
    await chrome.alarms.create(periodic, {periodInMinutes: 5});
  }
}
const wake = () => run().catch(() => badge('!', '#b3501a'));
chrome.runtime.onInstalled.addListener(details => {
  ensureAlarm();
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
  else wake();
});
chrome.runtime.onStartup.addListener(() => { ensureAlarm(); wake(); });
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === periodic || alarm.name === changes) wake();
});

// Debounce changes so the user has time to choose a bookmark folder.
const delay = () => chrome.alarms.create(changes, {when: Date.now() + 32000});
chrome.bookmarks.onCreated.addListener(delay);
chrome.bookmarks.onMoved.addListener(delay);
chrome.bookmarks.onChanged.addListener(delay);
chrome.bookmarks.onRemoved.addListener(delay);
chrome.bookmarks.onImportEnded.addListener(delay);
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'sync') return;
  run().then(respond, error => respond({error: describe(error)}));
  return true;
});
ensureAlarm();
