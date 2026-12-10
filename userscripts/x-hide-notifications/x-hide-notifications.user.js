// ==UserScript==
// @name         X: Hide Notification Indicators
// @namespace    local.x.sidebar-notifications
// @version      1.2.0
// @description  Hides X's navigation badges, tab count and favicon dot without scanning the feed.
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-start
// @noframes
// @sandbox      raw
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // Set this to false for CSS-only mode. It leaves the browser tab alone.
  const HIDE_TAB_INDICATORS = true;

  // CSS follows new and replaced navigation elements automatically. Never
  // measure layout, rewrite the navigation, or watch the timeline for changes.
  const css = `
    /* Current X web app, including compact navigation and the chat dock. */
    :is(nav, [role="navigation"], [data-slot="xds-dock"],
        [data-slot="xds-menu-content"] a, a[href="/account/switch"],
        button:has(.x-avatar), [data-slot="xds-menu-content"]:has(a[href="/account/switch"]),
        [data-slot="xds-modal-surface"]:has(a[href^="/i/jf/onboarding/web"]))
      span.bg-btn-brand:is([aria-label], [aria-hidden="true"]),
    [data-testid="xchat-drawer-unread-badge"] {
      display: none !important;
    }

    /* Older X layouts. Leave the actual links, icons and labels intact. */
    :is([data-testid="AppTabBar_Notifications_Link"],
        [data-testid="AppTabBar_Chat_Link"],
        [data-testid="AppTabBar_DirectMessage_Link"],
        [data-testid="AppTabBar_Home_Link"],
        [data-testid="SideNav_AccountSwitcher_Button"],
        [data-testid="DashButton_ProfileIcon_Link"],
        nav a:is([href^="/notifications"], [href="/i/chat"], [href="/messages"], [href="/home"]))
      :is(div[aria-live], div[aria-label*="unread" i], div[aria-label*="new notification" i],
          div[aria-label*="new item" i], svg + div:empty, svg + div[aria-label]
      ):not(:has(svg, img, button, a)) {
      display: none !important;
    }
  `;

  function installCSS() {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    } catch {
      const style = document.createElement('style');
      style.textContent = css;
      (document.head || document.documentElement).append(style);
    }
  }

  const prefix = /^\(\d+\+?\)\s*/;

  // X can restore its count whenever the title changes. Filter a page write
  // BEFORE it reaches <title>. Reapplying only a count then causes no mutation.
  // Keep this override local to this document and respect an existing override.
  function filterTitleWrites() {
    const title = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
    if (!title?.get || !title.set || Object.hasOwn(document, 'title')) return;
    try {
      Object.defineProperty(document, 'title', {
        configurable: true,
        enumerable: title.enumerable,
        get: title.get,
        set(value) {
          if (typeof value !== 'string') return title.set.call(this, value);
          const clean = value.replace(prefix, '');
          const normalized = clean.replace(/[\t\n\f\r ]+/g, ' ').replace(/^ | $/g, '');
          if (normalized !== title.get.call(this)) title.set.call(this, clean);
        }
      });
    } catch {
      // The bounded fallback below also works if the property is locked.
    }
  }

  // If the page repeatedly reverses a correction, give up on just that
  // indicator until reload. Each call covers a whole batch of head changes.
  function writeBudget() {
    let last = -Infinity;
    let attempts = 0;
    return () => {
      if (attempts >= 4) return false;
      const now = performance.now();
      attempts = now - last < 2000 ? attempts + 1 : 1;
      last = now;
      return attempts <= 3;
    };
  }

  function watchTab(head) {
    const allowTitle = writeBudget();
    const allowIcon = writeBudget();
    let pending = false;

    function clean() {
      pending = false;
      // Covers initial HTML and direct edits to the title text node.
      const current = document.title;
      if (prefix.test(current) && allowTitle()) {
        document.title = current.replace(prefix, '');
      }

      const icons = head.querySelectorAll('link[rel~="icon" i][href*="-pip" i]');
      if (!icons.length || !allowIcon()) return;
      for (const icon of icons) {
        const url = icon.getAttribute('href');
        const plain = url.replace(/^([^?#]*?)-pip(?=[.-][^/?#]*(?:[?#]|$)|[?#]|$)/i, '$1');
        if (plain !== url) icon.setAttribute('href', plain);
      }
    }

    // Never write from a MutationObserver callback. Yield to the browser even
    // if a page script immediately puts the old title or favicon back.
    function schedule() {
      if (pending) return;
      pending = true;
      setTimeout(clean, 50);
    }
    new MutationObserver(schedule).observe(head, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['rel', 'href']
    });
    schedule();
  }

  if (HIDE_TAB_INDICATORS) filterTitleWrites();

  function start() {
    installCSS();
    if (HIDE_TAB_INDICATORS) watchTab(document.head);
  }

  if (document.head) {
    start();
  } else {
    const ready = new MutationObserver(() => {
      if (!document.head) return;
      ready.disconnect();
      start();
    });
    ready.observe(document, { childList: true, subtree: true });
  }
})();
