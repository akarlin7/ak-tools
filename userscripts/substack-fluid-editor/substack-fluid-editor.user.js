// ==UserScript==
// @name         Fluid-width Substack Editor
// @namespace    local.substack.fluid-editor
// @version      1.0.0
// @description  Lets the Substack post editor grow with the browser window without resizing its toolbar or publishing controls.
// @match        https://*.substack.com/publish/post/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  /*
   * USER SETTINGS
   *
   * Change these two values if you want more or less breathing room at the
   * sides. The gutter remains responsive as the window changes size.
   */
  const SIDE_GUTTER = 'clamp(24px, 3vw, 64px)';
  const MINIMUM_DESKTOP_WIDTH = 900;

  const ROUTE_RE = /^\/publish\/post\/[^/?#]+\/?$/;
  const EDITOR_SELECTOR = '.ProseMirror[contenteditable="true"], .ProseMirror';
  const SHELL_CLASS = 'tm-substack-fluid-shell';
  const INNER_CLASS = 'tm-substack-fluid-inner';
  const ACTIVE_CLASS = 'tm-substack-fluid-active';
  const STYLE_ID = 'tm-substack-fluid-editor-style';

  let scheduled = false;
  let observedEditor = null;
  let warned = false;

  function isPostEditorRoute() {
    // Tampermonkey checks the host, including any custom publication the
    // user adds in Settings. Recheck the path after in-page navigation.
    return location.protocol === 'https:' && ROUTE_RE.test(location.pathname);
  }

  function installStyles() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      html.${ACTIVE_CLASS} {
        --tm-substack-editor-gutter: ${SIDE_GUTTER};
        --tm-substack-viewport-width: 100vw;
        --tm-substack-viewport-half-width: 50vw;
      }

      /* The outer content canvas breaks out of Substack's centred max-width. */
      html.${ACTIVE_CLASS} .${SHELL_CLASS} {
        box-sizing: border-box !important;
        inline-size: calc(
          var(--tm-substack-viewport-width) -
          var(--tm-substack-editor-gutter) -
          var(--tm-substack-editor-gutter)
        ) !important;
        max-inline-size: none !important;
        min-inline-size: 0 !important;
        margin-inline-start: calc(
          50% - var(--tm-substack-viewport-half-width) +
          var(--tm-substack-editor-gutter)
        ) !important;
        margin-inline-end: calc(
          50% - var(--tm-substack-viewport-half-width) +
          var(--tm-substack-editor-gutter)
        ) !important;
      }

      /* Remove nested max-width caps inside the content canvas. */
      html.${ACTIVE_CLASS} .${INNER_CLASS} {
        box-sizing: border-box !important;
        inline-size: 100% !important;
        max-inline-size: none !important;
        min-inline-size: 0 !important;
      }
    `;

    (document.head || document.documentElement).appendChild(style);
  }

  function updateViewportWidth() {
    const root = document.documentElement;
    if (!root) return;

    // clientWidth excludes a traditional scrollbar, preventing horizontal
    // overflow that can occur with a raw 100vw measurement.
    const viewportWidth = root.clientWidth || window.innerWidth;
    root.style.setProperty('--tm-substack-viewport-width', `${viewportWidth}px`);
    root.style.setProperty('--tm-substack-viewport-half-width', `${viewportWidth / 2}px`);
  }

  function removeLayoutClasses() {
    document.documentElement?.classList.remove(ACTIVE_CLASS);
    document.querySelectorAll(`.${SHELL_CLASS}, .${INNER_CLASS}`).forEach((element) => {
      element.classList.remove(SHELL_CLASS, INNER_CLASS);
    });
    observedEditor = null;
  }

  function isVisible(element) {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== 'none' &&
      style.visibility !== 'hidden'
    );
  }

  function findMainEditor() {
    return [...document.querySelectorAll(EDITOR_SELECTOR)]
      .filter(isVisible)
      .sort((a, b) => {
        const aRect = a.getBoundingClientRect();
        const bRect = b.getBoundingClientRect();
        return (bRect.width * bRect.height) - (aRect.width * aRect.height);
      })[0] || null;
  }

  function containsProtectedControls(element) {
    const protectedLabels = new Set(['preview', 'continue', 'settings']);
    return [...element.querySelectorAll('button, [role="button"]')].some((button) => {
      const label = (
        button.getAttribute('aria-label') ||
        button.textContent ||
        ''
      ).trim().toLowerCase();
      return protectedLabels.has(label);
    });
  }

  function isLikelyWidthConstraint(element, viewportWidth) {
    if (element === document.body || element === document.documentElement) return false;

    const rect = element.getBoundingClientRect();
    if (rect.width < Math.min(480, viewportWidth * 0.35)) return false;
    if (rect.width >= viewportWidth - 24) return false;

    const style = getComputedStyle(element);
    if (!['block', 'flex', 'grid'].includes(style.display)) return false;

    const leftSpace = rect.left;
    const rightSpace = viewportWidth - rect.right;
    const approximatelyCentred = Math.abs(leftSpace - rightSpace) <= 64;
    const finiteMaxWidth = style.maxWidth !== 'none' && Number.isFinite(parseFloat(style.maxWidth));
    const automaticMargins = style.marginLeft === 'auto' || style.marginRight === 'auto';

    return approximatelyCentred || finiteMaxWidth || automaticMargins;
  }

  function collectSafeContentPath(editor) {
    const path = [];
    let element = editor;

    while (element && element !== document.body && element !== document.documentElement) {
      // Never resize a wrapper that also owns the page-level publishing UI.
      if (element !== editor && containsProtectedControls(element)) break;
      path.push(element);
      element = element.parentElement;
    }

    return path;
  }

  function widenEditor() {
    scheduled = false;
    installStyles();

    if (!isPostEditorRoute() || window.innerWidth < MINIMUM_DESKTOP_WIDTH) {
      removeLayoutClasses();
      return;
    }

    const editor = findMainEditor();
    if (!editor) return;
    if (
      editor === observedEditor &&
      editor.isConnected &&
      editor.closest(`.${SHELL_CLASS}`) &&
      document.documentElement.classList.contains(ACTIVE_CLASS)
    ) return;

    // Clear stale classes left on containers replaced by Substack's React UI.
    removeLayoutClasses();

    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const safePath = collectSafeContentPath(editor);
    const constraints = safePath.filter((element) =>
      isLikelyWidthConstraint(element, viewportWidth)
    );

    // The outermost constrained element usually also contains the title,
    // subtitle, byline and article body. Inner constraints include ProseMirror.
    const shell = constraints.at(-1) || editor;
    shell.classList.add(SHELL_CLASS);

    constraints.forEach((element) => {
      if (element !== shell) element.classList.add(INNER_CLASS);
    });
    editor.classList.add(INNER_CLASS);

    // Title/subtitle fields occasionally carry their own width cap.
    shell.querySelectorAll([
      'textarea[placeholder="Title"]',
      'textarea[aria-label="Title"]',
      'textarea[placeholder*="subtitle" i]',
      'input[placeholder="Title"]',
      'input[aria-label="Title"]',
      'input[placeholder*="subtitle" i]'
    ].join(',')).forEach((field) => field.classList.add(INNER_CLASS));

    document.documentElement.classList.add(ACTIVE_CLASS);
    updateViewportWidth();
    observedEditor = editor;
  }

  function scheduleWidening() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(widenEditor);
  }

  function watchForEditor() {
    const observer = new MutationObserver(scheduleWidening);
    observer.observe(document.documentElement, { childList: true, subtree: true });

    window.addEventListener('resize', () => {
      updateViewportWidth();
      scheduleWidening();
    }, { passive: true });

    window.addEventListener('popstate', scheduleWidening);

    for (const method of ['pushState', 'replaceState']) {
      const original = history[method];
      history[method] = function (...args) {
        const result = original.apply(this, args);
        scheduleWidening();
        return result;
      };
    }

    // A delayed retry covers slow editor hydration without constant polling.
    setTimeout(scheduleWidening, 750);
    setTimeout(() => {
      if (isPostEditorRoute() && !observedEditor && !warned) {
        warned = true;
        console.warn(
          '[Fluid Substack editor] The post editor was not detected. ' +
          'Substack may have changed its editor markup.'
        );
      }
    }, 10_000);

    scheduleWidening();
  }

  if (document.documentElement) {
    watchForEditor();
  } else {
    document.addEventListener('DOMContentLoaded', watchForEditor, { once: true });
  }
})();
