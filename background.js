/**
 * background.js — MV3 Service Worker for Viewport Lab
 *
 * Responsibilities:
 *  1. Open the main app tab when the extension icon is clicked.
 *  2. If clicked from an active web/file page, pass that URL to Viewport Lab.
 *  3. Focus existing Viewport Lab tab rather than duplicating, and send URL update.
 */

let appTabId = null;

/**
 * Register a dynamic declarativeNetRequest rule scoped strictly to sub_frame
 * requests initiated by this extension, so sites with X-Frame-Options or
 * CSP frame-ancestors can render live inside Viewport Lab device frames
 * without affecting any other browser tabs or opening extra tabs.
 */
async function ensureFrameHeaderRules() {
  if (typeof chrome === 'undefined' || !chrome.declarativeNetRequest?.updateDynamicRules) return;
  const extId = chrome.runtime?.id;
  if (!extId) return;
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [1],
      addRules: [
        {
          id: 1,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [
              { header: 'x-frame-options', operation: 'remove' },
              { header: 'frame-options', operation: 'remove' },
              { header: 'content-security-policy', operation: 'remove' }
            ]
          },
          condition: {
            initiatorDomains: [extId],
            resourceTypes: ['sub_frame']
          }
        }
      ]
    });
  } catch (e) {
    console.warn('[ViewportLab] Failed to register frame header rules:', e);
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  chrome.runtime.onInstalled?.addListener(() => { ensureFrameHeaderRules(); });
  chrome.runtime.onStartup?.addListener(() => { ensureFrameHeaderRules(); });
  ensureFrameHeaderRules();
}

function isValidTargetUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return ['http:', 'https:', 'file:'].includes(parsed.protocol);
  } catch {
    return /^https?:\/\//i.test(url) || /^file:\/\//i.test(url);
  }
}

async function handleActionClick(clickedTab) {
  await ensureFrameHeaderRules();
  // Prioritize the tab directly passed by chrome.action.onClicked, falling back to active tab query
  let activeTab = clickedTab;
  if (!activeTab || !activeTab.url) {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs.length > 0) activeTab = tabs[0];
    } catch {}
  }

  const rawUrl = activeTab?.url;
  const isNavigable = isValidTargetUrl(rawUrl);
  const targetUrl = isNavigable ? rawUrl : null;

  // Open or focus Viewport Lab as a top-level extension tab (matching sidebar.html)
  // rather than an in-page iframe overlay, so Chromium does not treat device
  // iframes as cross-site A->B->A nested frames with partitioned storage/cookies.

  // Check if Viewport Lab tab is already open
  let appTab = null;
  if (appTabId !== null) {
    try {
      const existing = await chrome.tabs.get(appTabId);
      if (existing && !existing.discarded && existing.url?.startsWith(chrome.runtime.getURL(""))) {
        appTab = existing;
      }
    } catch {
      appTabId = null;
    }
  }

  // Fallback: search for existing Viewport Lab tab if appTabId was lost (e.g. worker idle)
  if (!appTab) {
    try {
      const matchUrls = [
        chrome.runtime.getURL('app/index.html*'),
        chrome.runtime.getURL('index.html*')
      ];
      const foundTabs = await chrome.tabs.query({ url: matchUrls });
      if (foundTabs && foundTabs.length > 0) {
        appTab = foundTabs[0];
        appTabId = appTab.id;
      }
    } catch {}
  }

  // Secondary fallback: query all tabs and filter by extension URL prefix
  if (!appTab) {
    try {
      const allTabs = await chrome.tabs.query({});
      const extPrefix = chrome.runtime.getURL('');
      const found = allTabs.find(t => t.url && t.url.startsWith(extPrefix) && (t.url.includes('/app/index.html') || t.url.includes('/index.html')));
      if (found) {
        appTab = found;
        appTabId = appTab.id;
      }
    } catch {}
  }

  if (appTab) {
    // Focus existing Viewport Lab tab
    await chrome.tabs.update(appTab.id, { active: true });
    if (appTab.windowId) {
      try {
        await chrome.windows.update(appTab.windowId, { focused: true });
      } catch {}
    }
    // If we have a URL from the active page, load it in Viewport Lab
    if (targetUrl) {
      try {
        // The workspace is an extension document, not a content script.
        const reply = await chrome.runtime.sendMessage({
          type: 'VLAB_LOAD_URL', targetTabId: appTab.id, url: targetUrl
        });
        if (!reply?.accepted) throw new Error('Workspace not ready');
      } catch {
        // Fallback: if tab was discarded or listener not responding, update tab URL directly
        const targetAppUrl = chrome.runtime.getURL(`app/index.html?url=${encodeURIComponent(targetUrl)}`);
        try {
          await chrome.tabs.update(appTab.id, { url: targetAppUrl });
        } catch {}
      }
    }
    return;
  }

  // Viewport Lab is not yet open — create it with URL parameter if available
  const createUrl = targetUrl
    ? chrome.runtime.getURL(`app/index.html?url=${encodeURIComponent(targetUrl)}`)
    : chrome.runtime.getURL('app/index.html');

  const newTab = await chrome.tabs.create({
    url: createUrl,
    active: true
  });
  appTabId = newTab.id;
}

async function openFloatingDeviceOnActiveTab(msg, sender) {
  await ensureFrameHeaderRules();
  const extPrefix = chrome.runtime.getURL('');
  let targetTab = sender?.tab;
  if (!targetTab?.id || !isValidTargetUrl(targetTab.url)) {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    targetTab = (tabs || []).find(t => t.id && (isValidTargetUrl(t.url) || t.url?.startsWith(extPrefix)));
  }
  if (!targetTab?.id) {
    return { handled: false, open: false };
  }
  // If active tab is the extension's own workspace tab, toggle inside it directly
  if (targetTab.url?.startsWith(extPrefix)) {
    try {
      const res = await chrome.tabs.sendMessage(targetTab.id, {
        type: 'VLAB_TOGGLE_FLOATING_ON_PAGE',
        url: msg.url,
        device: msg.device,
        rotated: !!msg.rotated
      });
      if (res && typeof res.open === 'boolean') {
        return { handled: true, open: res.open };
      }
    } catch {}
    return { handled: false, open: false };
  }
  if (!/^https?:\/\//i.test(targetTab.url) || !chrome.scripting?.executeScript) {
    return { handled: false, open: false };
  }
  const params = new URLSearchParams({
    url: msg.url,
    name: msg.device?.name || 'iPhone 16 Pro',
    width: String(msg.device?.width || 402),
    height: String(msg.device?.height || 874),
    dpr: String(msg.device?.dpr || 3),
    rotated: msg.rotated ? '1' : '0',
    floating: '1'
  });
  const frameUrl = chrome.runtime.getURL(`app/device-window.html?${params.toString()}`);
  const vpW = msg.rotated ? (msg.device?.height || 874) : (msg.device?.width || 402);
  const vpH = msg.rotated ? (msg.device?.width || 402) : (msg.device?.height || 874);
  const hostW = vpW + 44;
  const hostH = vpH + 92;

  const results = await chrome.scripting.executeScript({
    target: { tabId: targetTab.id },
    func: (src, w, h) => {
      document.getElementById('vlab-overlay-host')?.remove();
      document.documentElement.style.overflow = '';
      const FLOAT_ID = 'vlab-floating-device';
      const existing = document.getElementById(FLOAT_ID);
      if (existing) {
        existing.remove();
        return false;
      }

      const scale = Math.min(0.75, (window.innerWidth - 32) / w, (window.innerHeight - 32) / h);
      const boxW = Math.round(w * scale);
      const boxH = Math.round(h * scale);

      const frame = document.createElement('iframe');
      frame.id = FLOAT_ID;
      frame.src = src;
      frame.allow = 'fullscreen';
      frame.setAttribute('allowtransparency', 'true');
      let posX = Math.max(8, Math.round((window.innerWidth - boxW) / 2));
      let posY = Math.max(8, Math.round((window.innerHeight - boxH) / 2));
      Object.assign(frame.style, {
        position: 'fixed',
        left: `${posX}px`,
        top: `${posY}px`,
        width: `${boxW}px`,
        height: `${boxH}px`,
        border: 'none',
        margin: '0',
        padding: '0',
        background: 'transparent',
        zIndex: '2147483647',
        colorScheme: 'normal'
      });

      const onMsg = (e) => {
        if (e.source !== frame.contentWindow) return;
        if (e.data?.type === 'VLAB_CLOSE_FLOATING') {
          window.removeEventListener('message', onMsg);
          frame.remove();
        } else if (e.data?.type === 'VLAB_DRAG_FLOATING') {
          posX = Math.max(0, Math.min(window.innerWidth - 80, posX + (e.data.dx || 0)));
          posY = Math.max(0, Math.min(window.innerHeight - 80, posY + (e.data.dy || 0)));
          frame.style.left = `${posX}px`;
          frame.style.top = `${posY}px`;
        }
      };
      window.addEventListener('message', onMsg);
      (document.body || document.documentElement).appendChild(frame);
      return true;
    },
    args: [frameUrl, hostW, hostH]
  });
  const isOpen = !!results?.[0]?.result;
  return { handled: true, open: isOpen };
}

if (typeof chrome !== 'undefined' && chrome.action && chrome.action.onClicked) {
  chrome.action.onClicked.addListener(handleActionClick);
  chrome.runtime.onMessage?.addListener((msg, sender, reply) => {
    if (msg?.type === 'VLAB_OPEN_SIDEBAR' && sender.id === chrome.runtime.id) {
      const winId = sender.tab?.windowId;
      if (chrome.sidePanel?.open && winId) {
        chrome.sidePanel.open({ windowId: winId }).then(() => reply(true), () => reply(false));
        return true;
      }
      reply(false);
      return;
    }
    if (msg?.type === 'VLAB_OPEN_FLOATING_DEVICE' && sender.id === chrome.runtime.id && isValidTargetUrl(msg.url)) {
      openFloatingDeviceOnActiveTab(msg, sender).then(ok => reply(ok), () => reply(false));
      return true;
    }
    if (sender.url !== chrome.runtime.getURL('app/sidebar.html') ||
        msg?.type !== 'VLAB_COMPARE' || !isValidTargetUrl(msg.url)) return;
    handleActionClick({url:msg.url, openAsTab:true}).then(() => reply(true), () => reply(false));
    return true;
  });
}

// Clean up when the tab is closed
if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (tabId === appTabId) {
      appTabId = null;
    }
  });
}

function getAppTabId() { return appTabId; }
function setAppTabId(id) { appTabId = id; }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { isValidTargetUrl, handleActionClick, getAppTabId, setAppTabId };
}

