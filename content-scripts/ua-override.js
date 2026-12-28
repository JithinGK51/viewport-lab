/**
 * ua-override.js — Injected into all frames at document_start.
 *
 * Runs in MAIN world so that website scripts see the overridden properties
 * directly on navigator, window, and screen.
 *
 * Capabilities:
 *  1. User-Agent & Platform override
 *  2. Touch event & maxTouchPoints emulation
 *  3. Device Pixel Ratio simulation
 *  4. Cross-origin synchronized scroll bridge via parent postMessage
 */

(function () {
  'use strict';

  // Only run inside iframes (subframes)
  const parentOrigin = location.ancestorOrigins?.[0] || '';
  if (window.self === window.top || (!parentOrigin.startsWith('chrome-extension://') && !parentOrigin.startsWith('extension://'))) {
    return;
  }

  let isSyncing = false;
  let scrollDebounce = null;
  let addedTouchStart = false;

  function applyOverrides(config) {
    if (!config) return;

    // 1. User Agent & App Version
    if (config.ua) {
      try {
        Object.defineProperty(navigator, 'userAgent', {
          get: () => config.ua,
          configurable: true,
        });
        Object.defineProperty(navigator, 'appVersion', {
          get: () => config.ua.replace(/^Mozilla\//, ''),
          configurable: true,
        });
      } catch (e) {
        // Silently ignore if protected
      }
    }

    // 2. Platform (e.g. iPhone, iPad, Linux armv8l, Win32)
    if (config.platform) {
      try {
        Object.defineProperty(navigator, 'platform', {
          get: () => config.platform,
          configurable: true,
        });
      } catch (e) {}
    }

    // 3. Touch Emulation
    try {
      if (config.touch) {
        Object.defineProperty(navigator, 'maxTouchPoints', {
          get: () => 5,
          configurable: true,
        });
        if (!('ontouchstart' in window)) {
          window.ontouchstart = null;
          addedTouchStart = true;
        }
      } else {
        Object.defineProperty(navigator, 'maxTouchPoints', {
          get: () => 0,
          configurable: true,
        });
        if (addedTouchStart) {
          delete window.ontouchstart;
          addedTouchStart = false;
        }
      }
    } catch (e) {}

    // 4. Device Pixel Ratio (DPR)
    if (typeof config.dpr === 'number' && config.dpr > 0) {
      try {
        Object.defineProperty(window, 'devicePixelRatio', {
          get: () => config.dpr,
          configurable: true,
        });
      } catch (e) {}
    }
  }

  // Handle messages from parent workspace window
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'VLAB_CHECK_PREVIEW') {
      window.parent.postMessage({type:'VLAB_PREVIEW_OK', token:data.token}, event.origin);
      return;
    }
    if (data.type === 'VLAB_SET_DEVICE_CONFIG') {
      applyOverrides(data.config);
    } else if (data.type === 'VLAB_SCROLL_TO') {
      isSyncing = true;
      if (typeof data.ratioY === 'number') {
        const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const maxScrollX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        window.scrollTo({
          top: data.ratioY * maxScrollY,
          left: (data.ratioX || 0) * maxScrollX,
          behavior: 'instant'
        });
      } else if (typeof data.scrollY === 'number') {
        window.scrollTo({
          top: data.scrollY,
          left: data.scrollX || 0,
          behavior: 'instant'
        });
      }
      setTimeout(() => { isSyncing = false; }, 40);
    }
  });

  // Listen for scroll events and mirror to parent
  window.addEventListener('scroll', () => {
    if (isSyncing) return;
    if (scrollDebounce) cancelAnimationFrame(scrollDebounce);
    scrollDebounce = requestAnimationFrame(() => {
      try {
        const maxScrollY = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const maxScrollX = Math.max(1, document.documentElement.scrollWidth - window.innerWidth);
        window.parent.postMessage({
          type: 'VLAB_FRAME_SCROLLED',
          scrollX: window.scrollX,
          scrollY: window.scrollY,
          ratioX: window.scrollX / maxScrollX,
          ratioY: window.scrollY / maxScrollY,
        }, '*');
      } catch (e) {}
    });
  }, { passive: true });

  // Optional extension runtime listener fallback if accessible
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    try {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg && msg.type === 'VLAB_SET_DEVICE_CONFIG') {
          applyOverrides(msg.config);
        }
      });
    } catch (e) {}
  }

  // Notify parent window when frame is clicked / focused
  window.addEventListener('pointerdown', () => {
    try {
      window.parent.postMessage({ type: 'VLAB_FRAME_FOCUSED' }, '*');
    } catch (e) {}
  }, { passive: true });

  // Notify parent window that this frame is ready to receive configuration
  try {
    window.parent.postMessage({ type: 'VLAB_FRAME_READY' }, '*');
  } catch (e) {}
})();
