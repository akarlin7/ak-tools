# X Hide Notifications

I want to check my notifications when I feel like it, without a little blue dot reminding me all day.

This Tampermonkey userscript hides unread badges on X, including the Home, Notifications and Chat indicators. It also strips the unread count from the tab title and removes the dot from the tab icon. You can still open Notifications and Chat normally.

## Install or upgrade

1. Install [Tampermonkey](https://www.tampermonkey.net/) in your browser.
2. If you have an older copy, close your X tabs and disable the old script first. Version 1.1.0 can freeze a tab on the redesigned site.
3. [Install X Hide Notifications](https://raw.githubusercontent.com/akarlin7/ak-tools/main/userscripts/x-hide-notifications/x-hide-notifications.user.js) and confirm in Tampermonkey.
4. Check that only one copy is enabled, then reopen X.

If the install link opens as text, copy the entire file into the Tampermonkey editor, replacing the previous contents. Save with **⌘S** on Mac or **Ctrl+S** on Windows and Linux.

## Keep the tab indicators

To hide only the badges inside X, edit the following line near the top of the script, save it and reload X.

```js
const HIDE_TAB_INDICATORS = false;
```

This mode uses CSS for the badges and leaves the tab title and icon alone. If you reinstall the script, check this setting again.

## How it works

CSS targets badges in the navigation, account menu and chat dock. The script filters count prefixes before X writes the tab title. It also watches the page head for direct changes to the title and icon. If X repeatedly restores either indicator, the fallback stops correcting that indicator until you reload the page.

The script runs locally on x.com and twitter.com. It makes no network requests, stores no data and leaves your account settings, unread status and push notifications unchanged.

## Compatibility and feedback

X rolls out different layouts, so a badge may occasionally slip through. If that happens, [open an issue](https://github.com/akarlin7/ak-tools/issues) with your browser, script version and the location of the badge. Crop out personal information from any screenshot.

[Source](x-hide-notifications.user.js) · [Changelog](CHANGELOG.md) · [All tools](../../)
