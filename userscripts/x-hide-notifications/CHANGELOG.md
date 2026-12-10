# X Hide Notifications changelog

## 1.2.0 · 2026-12-10

- Added support for navigation outside the page header and for the chat dock.
- Replaced repeated size and colour checks with CSS selectors. Some uncommon badges drawn with CSS pseudo-elements may remain visible.
- Filtered unread counts before X writes the tab title to prevent a feedback loop that could freeze the page.
- Limited fallback corrections when X repeatedly restores the title count or favicon dot.
- Added a CSS-only option for people who want to keep the tab indicators.

## 1.1.0

- Hid sidebar badges, tab counts and the favicon dot on the previous layout.
- Superseded by 1.2.0 because of the title update loop on the redesigned site.
