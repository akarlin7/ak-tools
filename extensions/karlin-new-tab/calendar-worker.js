// Runs the calendar parsing off the main thread, so a large calendar
// never makes the new tab stutter while you type.
import { eventsInRange, mergeEvents } from './calendar.js';

self.onmessage = (e) => {
  const { feeds, range } = e.data;
  const lists = [];
  const errors = [];
  for (const feed of feeds) {
    try {
      lists.push(eventsInRange(feed.text, range));
    } catch (err) {
      errors.push({ url: feed.url, kind: 'parse', message: String(err && err.message || err) });
    }
  }
  self.postMessage({ events: mergeEvents(lists), errors });
};
