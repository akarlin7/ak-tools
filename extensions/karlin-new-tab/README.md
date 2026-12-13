# Karlin New Tab

I wanted a new tab page that does a few things well and nothing else: the links I actually use, a notes pad, the weather and what's on my calendar this week, over a picture I like. No accounts, no news feed, no tracking.

This Chrome extension replaces the new tab page. Notes sit on the left, your links in the middle, and the weather, a 7-day forecast and your schedule for the week on the right.

## Install

1. Download this repository (**Code** → **Download ZIP**) and unzip it.
2. Move the `extensions/karlin-new-tab` folder somewhere permanent, such as Documents. Chrome loads the extension from this folder, so leave it there.
3. Open `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked** and choose the folder.
4. Open a new tab. If Chrome asks whether to keep the changed new tab page, choose **Keep it**. Turn off any other new-tab extension.

## Upgrade

Replace the files in your folder with the new ones, keeping the folder's name and location, then click the reload arrow on the extension's card in `chrome://extensions`. Your notes, links and settings are stored in Chrome, so they carry over. If you use your own picture, copy your `wallpaper.jpg` back into the folder afterwards.

Loading the new version from a different folder counts as a new extension and starts empty. To move it, click **Download as text** under your notes first.

## Set it up

- **Links:** click **Edit links** to change the list. Write one link per line as `Name | address`, start a group with `# Group name` and start a new column with a line of `---`. Press **⌘↵** (Ctrl+Enter on Windows) to save or **Esc** to cancel. **Restore defaults** brings back the starting list.
- **Weather:** click **Weather**, search for your city and choose it. You can switch between Celsius and Fahrenheit there too. The forecast updates every 30 minutes.
- **Calendar:** click **Calendars** and paste the secret address of each Google Calendar you want to see, one per line. To find it in Google Calendar, hover over a calendar under **My calendars**, open its three-dot menu, choose **Settings and sharing** and copy **Secret address in iCal format** from the **Integrate calendar** section. Chrome then asks for permission to read that site. Choose **Allow**.
- **Picture:** replace `wallpaper.jpg` in the folder with any image of the same name, then click the reload arrow on the extension's card.
- **Notes:** they save as you type. Use **Download as text** to keep a copy as a file.

## What you'll see

- **Schedule:** today's events that haven't finished yet, then each of the next six days that has something on it. All-day events come first. Click a day's heading to open it in Google Calendar. The list scrolls if the week is busy.
- **Weather:** the current temperature, what it feels like, today's high and low and when rain is likely. Below it, the next 7 days with the chance of rain when it's 30% or more. Hover over a day for details.
- **Links:** each link shows the site icon Chrome already has. A site you've never visited shows a globe until you open it once.

## Privacy

Your notes, links and settings stay in Chrome's storage. Chrome Sync copies them to your other computers if you're signed in to Chrome. Notes longer than about 80 KB stay on the computer where you wrote them.

The extension goes online only to:

- **Open-Meteo**, to get the weather and search for cities. Only the coordinates of the city you choose are sent. Open-Meteo is free for non-commercial use and needs no account.
- **The calendar addresses you add**, to download your calendar. Chrome asks for permission for each site, such as `calendar.google.com`, when you save the address.

It has no analytics, can't read your tabs, history or other pages, and asks only for `storage` (to save your data) and `favicon` (to show site icons). Anyone who has a calendar's secret address can see that calendar, so don't share it or screenshots of the **Calendars** box. If it leaks, reset it in Google Calendar and paste the new one.

## How it works

The page is plain HTML, CSS and JavaScript with no build step. A background worker reads calendar feeds with [ical.js](https://github.com/kewisch/ical.js) and works out the coming week. It handles repeating events, changed or cancelled occurrences, multi-day events and events in other time zones. It also hides events you've declined in Google Calendar. The schedule checks for changes every 15 minutes.

## Compatibility and feedback

Tested in Chrome on macOS. If something looks wrong, [open an issue](https://github.com/akarlin7/ak-tools/issues) with your browser, the extension version and what happened. Crop personal information from any screenshot, especially your calendar.

`lib/ical.js` is ical.js 2.2.1 by Philipp Kewisch and contributors under the [Mozilla Public License 2.0](lib/ical.js.LICENSE.txt). Everything else, including the wallpaper and icons made for this project, is under the repository's [MIT License](../../LICENSE).

[Source](./) · [Changelog](CHANGELOG.md) · [All tools](../../)
