# Chrome TMP

Bookmark a page in **TMP**. A separate task files the link in Notion, records where it went, and confirms the save. Chrome then moves the original bookmark into **Processed**. You can keep bookmarking while the task runs.

The extension handles Chrome and two local files. A sync client such as Google Drive for desktop can make those files available to a scheduled task. There are no API keys to put in the extension. You supply the task and its access to your private folder and Notion.

## Install

1. Download the repository using **Code → Download ZIP** and unzip it. Keep `extensions/chrome-tmp` in a permanent location.
2. In desktop Chrome 134 or later, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the folder containing this extension's `manifest.json`.
3. Create **TMP** directly on the bookmarks bar. For a first test, save one ordinary public webpage in it. If you already use TMP, review its contents before connecting.
4. Create an empty, private sync folder outside this repository. For example, make a folder in My Drive using Google Drive for desktop. Keep it accessible locally.
5. Open the extension's options. Click **Choose sync folder**, select that folder and allow read and write access. Check the preview and click **Start sync**. This creates `pending.json` and `filed.json` with a random shared identifier.
6. [Set up the filing task](AUTOMATION.md) with your own destinations. Until it runs, links wait in TMP.

## Check the first bookmark

After the first filing, look for the source link on the intended Notion page and in the Bookmark Log. When the updated files reach your computer, click **Sync now**. The bookmark should move beside TMP into **Processed**. The extension never deletes bookmarks.

Chrome checks after edits, on startup and about every five minutes while running. The toolbar badge shows the number waiting. **!** means a link was skipped or sync needs attention. Click the icon for details.

## What leaves the browser

- Chrome grants its bookmarks permission across the profile. Only web links directly inside the selected TMP folder enter the queue. Subfolders and other bookmark folders are excluded.
- Each queued record contains a URL, title, save time and a matching key derived from the bookmark. A public page's URL or title can still contain private information. Keep sign-in links, private invitations and sensitive searches outside TMP. Filtering is best effort.
- The extension has no website permissions, analytics or network client. Your sync provider can access the files, and the filing task can read queued links. Keep the folder private. Anyone who can edit its filing records could cause matching bookmarks to move.
- No reading history, page contents or screenshots are collected. If a page disappears or requires a login, the filing task may only have the saved title to work from.

## Recovery

Use a single desktop as the queue writer. You can bookmark from other devices if Chrome syncs their bookmarks to the same TMP folder.

If the sync folder moves, wait for file sync to finish and use **Reconnect folder** if prompted. Choose the folder containing both original files. A missing file or mismatched identifier pauses sync. Restore the pair from your sync provider's version history if needed. Keep an incomplete pair out of use until it is restored.

**Disconnect** stops local sync and leaves both files intact. Pause the separate task to stop processing queued links. To keep a processed bookmark handy, move it to any folder other than TMP.

## Tests

Run `node --test tests/sync.test.mjs` from this directory with Node.js 24 or later. The tests use synthetic bookmarks and in-memory files. No live account is required.

[Version history](CHANGELOG.md) · [License](../../LICENSE)
