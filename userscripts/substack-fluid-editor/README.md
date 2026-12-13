# Fluid-width Substack Editor

Use more of a wide screen when writing on Substack. This Tampermonkey script widens the draft, title and subtitle while keeping the publishing controls in place. Below 900 pixels, the editor uses its usual layout.

The change is local to your browser. The script makes no network requests, stores no data and leaves the published post and email layout alone.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. In the [userscripts table](../../#userscripts), click **Tampermonkey** beside **Fluid-width Substack Editor** and confirm the installation.
3. Open a draft on Substack and reload the editor. If you have an older copy of the script, disable it first.

If the install link opens as text, copy the entire [source file](substack-fluid-editor.user.js) into a new Tampermonkey script and save it.

## Custom domains

The default rule covers post editors on `substack.com` and its subdomains. If the address bar shows your own domain while you edit a draft, add it locally.

1. In the Tampermonkey dashboard, open **Fluid-width Substack Editor** and select **Settings**.
2. Under **User matches**, add `https://example.org/publish/post/*`, replacing `example.org` with the exact host shown in the editor. Keep the original matches enabled if you also use Substack domains.
3. Save and reload your draft.

## Adjust the width

Edit the two settings near the top of the script and reload the editor.

```js
const SIDE_GUTTER = 'clamp(24px, 3vw, 64px)';
const MINIMUM_DESKTOP_WIDTH = 900;
```

Each side margin is 3% of the window width, with a minimum of 24 pixels and a maximum of 64. Increase the margins for shorter lines. Raise the width threshold to keep the standard layout on smaller screens.

[Source](substack-fluid-editor.user.js) · [Changelog](CHANGELOG.md) · [All tools](../../)
