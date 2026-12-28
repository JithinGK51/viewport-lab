/**
 * app.js — Entry point for Viewport Lab.
 *
 * Wires together all modules:
 *   - Storage (state persistence)
 *   - Theme manager
 *   - Device manager (library + search + favorites)
 *   - Frame renderer (iframe cards & in-place device switching)
 *   - Settings panel & i18n
 *   - Screenshot manager (element crop & comparison stitching)
 *   - URL bar + history
 *   - Device picker dropdown
 *   - Keyboard shortcuts
 */

import { loadSettings, saveSettings, pushUrlHistory, removeUrlHistory, clearUrlHistory } from './modules/storage.js';
import { initTheme }                                   from './modules/themeManager.js';
import { initI18n, t }                                 from './modules/i18n.js';
import {
  loadDeviceLibrary, hydrate as hydrateDevices,
  getCategories, getDevicesForCategory, searchDevices,
  isFavorite, toggleFavorite, addCustomDevice, getAllDevices,
} from './modules/deviceManager.js';
import {
  addFrame, reloadAll,
  setGlobalZoom, getGlobalZoom, loadUrlInAllFrames,
  onFrameChange, setSyncScroll, screenshotAll,
  getActiveFrameState,
  frameCount,
  switchFrameDevice,
  getFrames,
  onDeviceSwitchRequest,
  serializeFrames,
  clearAllFrames,
  restoreSavedFrames
} from './modules/frameRenderer.js';
import { initSettingsPanel, toggle as toggleSettings, close as closeSettings }
  from './modules/settingsPanel.js';
import { openPreview } from './modules/browserPreview.js';

// ────────────────────────────────────────────────────────────────────────────
// Boot
// ────────────────────────────────────────────────────────────────────────────
// ────────────────────────────────────────────────────────────────────────────
// Initial preview presets & URL routing
// ────────────────────────────────────────────────────────────────────────────
export const DEFAULT_INITIAL_PRESETS = [
  { name: 'Laptop (1440x900)', width: 1440, height: 900, dpr: 1 },
  { name: 'iPad Air', width: 820, height: 1180, dpr: 2 },
  { name: 'iPhone 16 Pro', width: 402, height: 874, dpr: 3 }
];

/**
 * Automatically add standard preview devices if the canvas is empty.
 * Prefers user favorites if defined, otherwise uses standard mobile/tablet/desktop presets.
 */
export function autoAddInitialDevices() {
  if (frameCount() > 0) return [];
  const favs = getDevicesForCategory('Favorites');
  let devicesToAdd = (favs && favs.length > 0) ? favs.slice(0, 4) : [];
  if (devicesToAdd.length === 0) {
    const all = getAllDevices();
    devicesToAdd = DEFAULT_INITIAL_PRESETS.map((preset) => {
      const found = all.find(d => d.name === preset.name);
      return found || preset;
    });
  }
  const addedIds = [];
  for (const dev of devicesToAdd) {
    const id = addFrame(dev);
    if (id) addedIds.push(id);
  }
  return addedIds;
}

/**
 * Extract initial preview URL from query string (?url=...) or hash fragment (#url=... / #https://...).
 * Preserves nested query parameters without truncation.
 */
export function getUrlFromLocation(loc = (typeof window !== 'undefined' ? window.location : null)) {
  if (!loc) return null;
  try {
    if (loc.search) {
      if (loc.search.startsWith('?url=')) {
        const raw = loc.search.slice(5);
        try {
          return decodeURIComponent(raw);
        } catch {
          return raw;
        }
      }
      const searchParams = new URLSearchParams(loc.search);
      const urlFromSearch = searchParams.get('url');
      if (urlFromSearch) return urlFromSearch;
    }

    if (loc.hash) {
      const hash = loc.hash.slice(1);
      if (hash.startsWith('url=')) {
        const rawHash = hash.slice(4);
        try {
          return decodeURIComponent(rawHash);
        } catch {
          return rawHash;
        }
      }
      const hashParams = new URLSearchParams(hash);
      const urlFromHash = hashParams.get('url');
      if (urlFromHash) return urlFromHash;
      if (/^https?:\/\//i.test(hash) || /^file:\/\//i.test(hash)) {
        return hash;
      }
    }
  } catch (e) {
    console.warn('[ViewportLab] Error parsing initial URL:', e);
  }
  return null;
}

import { normalizeUrl, isValidTargetUrl } from './modules/urls.js';
export { normalizeUrl, isValidTargetUrl };

/**
 * Dynamically discover the active tab URL from Chrome if no URL was passed in the location query/hash.
 * This guarantees Viewport Lab never relies on any static default link, and dynamically previews
 * whatever page or local server the developer is currently active on.
 */
export async function getDynamicActiveTabUrl() {
  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.tabs.query) return null;
  try {
    const extPrefix = (chrome.runtime && chrome.runtime.getURL) ? chrome.runtime.getURL('') : '';
    // 1. Check active tab in last focused window (the window user was on before opening Viewport Lab)
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    for (const t of (tabs || [])) {
      if (t.url && isValidTargetUrl(t.url) && (!extPrefix || !t.url.startsWith(extPrefix))) {
        return t.url;
      }
    }
    // 2. Check active tab across any window
    const allActive = await chrome.tabs.query({ active: true });
    for (const t of (allActive || [])) {
      if (t.url && isValidTargetUrl(t.url) && (!extPrefix || !t.url.startsWith(extPrefix))) {
        return t.url;
      }
    }
    // 3. Fallback: most recent navigable tab in the window
    const windowTabs = await chrome.tabs.query({ lastFocusedWindow: true });
    for (const t of (windowTabs || [])) {
      if (t.url && isValidTargetUrl(t.url) && (!extPrefix || !t.url.startsWith(extPrefix))) {
        return t.url;
      }
    }
  } catch (e) {
    console.warn('[ViewportLab] Dynamic active tab query failed:', e);
  }
  return null;
}

/**
 * Handle incoming URL from initial launch query params or runtime extension messages.
 */
export async function handleIncomingUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return;
  const url = normalizeUrl(rawUrl);
  if (!url) return;

  const input = document.getElementById('url-input');
  if (!isValidTargetUrl(url)) return;
  if (input) input.value = url;

  if (frameCount() === 0) {
    const s = await loadSettings();
    if (s.savedFrames && Array.isArray(s.savedFrames) && s.savedFrames.length > 0) {
      restoreSavedFrames(s.savedFrames);
    } else {
      autoAddInitialDevices();
    }
  }

  await loadUrl(url);
}

let isAppInitialized = false;
let pendingIncomingUrl = null;

// Register runtime message listeners early so incoming URLs during startup awaits are queued
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  const workspaceTab = chrome.tabs.getCurrent();
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id || msg?.type !== 'VLAB_LOAD_URL' || !isValidTargetUrl(msg.url)) return;
    workspaceTab.then(tab => {
      if (!tab || msg.targetTabId !== tab.id) return;
      if (isAppInitialized) handleIncomingUrl(msg.url);
      else pendingIncomingUrl = msg.url;
      respond({accepted:true});
    });
    return true;
  });
}

async function main() {
  // Exit cleanly if running in non-browser Node context without full DOM or during unit tests
  if (typeof document === 'undefined' || !document.getElementById || !document.getElementById('canvas')) {
    return;
  }
  if (typeof window !== 'undefined' && window.__VLAB_TEST_ENV__) {
    return;
  }

  // 1. Load persisted settings
  const settings = await loadSettings();

  // 2. Apply theme immediately to avoid FOUC
  initTheme(settings.theme);

  // 3. Initialize i18n localization
  await initI18n(settings.language || 'en');

  // 4. Load device library and hydrate favorites/custom
  await loadDeviceLibrary();
  await hydrateDevices();

  // 5. Init UI modules
  initSettingsPanel(settings);
  autoFit = settings.autoFit ?? !settings.savedFrames;
  initZoom(settings.globalZoom ?? 0.5);
  initUrlBar(settings);
  initDevicePicker();
  initToolbarButtons(settings);
  initKeyboardShortcuts();
  initTabChooser();
  const closeOverlayBtn = document.getElementById('close-overlay-btn');
  if (closeOverlayBtn && new URLSearchParams(location.search).get('embedded') === '1') {
    closeOverlayBtn.hidden = false;
    closeOverlayBtn.onclick = () => {
      window.parent?.postMessage({ type: 'VLAB_CLOSE_OVERLAY' }, '*');
    };
  }
  const sideButton = document.getElementById('sidebar-btn');
  if (globalThis.chrome?.sidePanel?.open) {
    const browserWindow = await chrome.windows.getCurrent();
    sideButton.hidden = false;
    sideButton.onclick = () => {
      chrome.sidePanel.open({windowId:browserWindow.id}).then(() => {
        const url = new URL(location.href).searchParams.get('url');
        // A newly mounted panel reads the active tab. Refresh an existing panel too.
        if (url) chrome.runtime.sendMessage({type:'VLAB_SIDEBAR_URL',url}).catch(() => {});
      }).catch(() => {
        const notice = document.getElementById('notice');
        notice.textContent = 'Open Viewport Lab from the browser sidebar menu.';
        setTimeout(() => { notice.textContent = ''; }, 4500);
      });
    };
  }

  // Restore saved frames if present and canvas is empty
  if (frameCount() === 0 && settings.savedFrames && Array.isArray(settings.savedFrames) && settings.savedFrames.length > 0) {
    restoreSavedFrames(settings.savedFrames);
  }

  // Persist frame state on any future changes (add, remove, switch, zoom, rotate)
  onFrameChange(() => {
    if (!isAppInitialized) return;
    if (autoFit) fitWorkspace();
    const currentFrames = serializeFrames();
    saveSettings({ savedFrames: currentFrames });
  });

  const initialUrl = getUrlFromLocation();
  if (initialUrl && isValidTargetUrl(initialUrl)) await handleIncomingUrl(initialUrl);
  else showSample();

  if (autoFit) fitWorkspace();
  window.addEventListener('resize', () => {
    closePicker();
    closeSettings();
    if (autoFit) fitWorkspace();
  });
  document.addEventListener('manualzoom', () => {
    autoFit = false;
    saveSettings({ autoFit });
  });
  document.getElementById('fit-btn').onclick = () => {
    autoFit = true;
    fitWorkspace();
    saveSettings({ autoFit, savedFrames: serializeFrames() });
  };
  document.getElementById('demo-btn').onclick = () => {
    closeSettings();
    history.replaceState(null, '', location.pathname);
    showSample();
  };

  // 9. Mark initialization complete and flush any pending URL queued during boot
  isAppInitialized = true;
  if (pendingIncomingUrl) {
    const toLoad = pendingIncomingUrl;
    pendingIncomingUrl = null;
    await handleIncomingUrl(toLoad);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// URL Bar
// ────────────────────────────────────────────────────────────────────────────
function initTabChooser() {
  const trigger = document.getElementById('tabs-btn');
  const dialog = document.getElementById('tab-dialog');
  const search = document.getElementById('tab-search');
  const list = document.getElementById('tab-list');
  if (!globalThis.chrome?.tabs?.query) {
    trigger.hidden = true;
    return;
  }
  let tabs = [];
  function render() {
    list.replaceChildren();
    const query = search.value.trim().toLowerCase();
    for (const tab of tabs) {
      const domain = new URL(tab.url).host || 'Local file';
      if (!(tab.title + ' ' + domain).toLowerCase().includes(query)) continue;
      const row = document.createElement('button');
      const initial = document.createElement('b');
      const title = document.createElement('span');
      const source = document.createElement('small');
      initial.textContent = domain.replace(/^www\./,'')[0].toUpperCase();
      title.textContent = tab.title || domain;
      source.textContent = domain;
      row.append(initial,title,source);
      row.onclick = () => {
        dialog.close();
        loadUrl(tab.url);
      };
      list.append(row);
    }
    if (!list.childElementCount) list.textContent = t('noTabs','No matching web tabs');
  }
  trigger.onclick = async () => {
    closePicker();
    closeSettings();
    document.getElementById('url-history-dropdown').classList.remove('open');
    search.value = '';
    dialog.showModal();
    search.focus();
    const all = await chrome.tabs.query({windowType:'normal'});
    if (!dialog.open) return;
    tabs = all.filter(tab => isValidTargetUrl(tab.url) && tab.incognito === chrome.extension.inIncognitoContext)
      .sort((a,b) => b.lastAccessed-a.lastAccessed);
    render();
  };
  search.oninput = render;
  search.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); list.firstElementChild?.click(); }
    if (e.key === 'ArrowDown') list.firstElementChild?.focus();
  };
  list.onkeydown = e => {
    if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'ArrowDown') e.target.nextElementSibling?.focus();
    else (e.target.previousElementSibling || search).focus();
  };
  dialog.onclose = () => { tabs = []; list.replaceChildren(); };
  document.getElementById('dismiss-tabs').onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
}

function initUrlBar(settings) {
  const input      = document.getElementById('url-input');
  const histBtn    = document.getElementById('url-history-btn');
  const histDrop   = document.getElementById('url-history-dropdown');
  if (!input || !histBtn || !histDrop) return;

  // Render history dropdown
  function renderHistory(history) {
    histDrop.innerHTML = '';
    if (!history || !history.length) {
      histDrop.innerHTML = '<div class="history-item" style="color:var(--text-secondary);pointer-events:none">No history yet</div>';
      return;
    }
    history.forEach((url) => {
      const item = document.createElement('div');
      item.className = 'history-item';
      item.tabIndex = 0;
      item.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target === item) item.click();
      });
      item.setAttribute('role', 'option');
      item.innerHTML = `
        <div class="history-item-content">
          <span class="history-item-icon">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/>
            </svg>
          </span>
          <span class="history-item-url" title="${escHtml(url)}">${escHtml(url)}</span>
        </div>
        <button class="history-item-delete" type="button" aria-label="Delete ${escHtml(url)}" title="Remove from history">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            <line x1="10" y1="11" x2="10" y2="17"/>
            <line x1="14" y1="11" x2="14" y2="17"/>
          </svg>
        </button>
      `;

      item.addEventListener('click', (e) => {
        if (e.target.closest('.history-item-delete')) return;
        input.value = url;
        closeHistory();
        if (frameCount() === 0) {
          autoAddInitialDevices();
        }
        loadUrl(url);
      });

      const delBtn = item.querySelector('.history-item-delete');
      if (delBtn) {
        delBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          e.preventDefault();
          const nextHistory = await removeUrlHistory(url);
          renderHistory(nextHistory);
        });
      }

      histDrop.appendChild(item);
    });

    const footer = document.createElement('div');
    footer.className = 'history-footer';
    footer.innerHTML = `
      <button class="history-clear-all" type="button" title="Clear all history entries">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="3 6 5 6 21 6"/>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        </svg>
        Clear All History
      </button>
    `;
    const clearBtn = footer.querySelector('.history-clear-all');
    if (clearBtn) {
      clearBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        e.preventDefault();
        const nextHistory = await clearUrlHistory();
        renderHistory(nextHistory);
      });
    }
    histDrop.appendChild(footer);
  }

  function openHistory() {
    closePicker();
    closeSettings();

    loadSettings().then(s => {
      renderHistory(s.urlHistory || []);
      histDrop.classList.add('open');
    });
  }
  function closeHistory() { histDrop.classList.remove('open'); }

  histBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    histDrop.classList.contains('open') ? closeHistory() : openHistory();
  });

  function submit() {
    const url = normalizeUrl(input.value);
    if (!url) return input.focus();
    closeHistory();
    loadUrl(url);
  }
  input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  input.addEventListener('input', () => input.setCustomValidity(''));
  document.getElementById('go-btn').onclick = submit;

  // Close history on outside click
  document.addEventListener('click', (e) => {
    if (!histDrop.contains(e.target) && e.target !== histBtn) closeHistory();
  });
}

export async function loadUrl(url) {
  const input = document.getElementById('url-input');
  if (!isValidTargetUrl(url)) {
    input?.setCustomValidity?.('Enter a valid web address.');
    input?.reportValidity?.();
    return;
  }
  if (input) {
    input.setCustomValidity?.('');
    input.value = url;
  }
  if (!frameCount()) autoAddInitialDevices();
  loadUrlInAllFrames(url);
  const saved = pushUrlHistory(url);

  // Synchronize browser tab location dynamically so refresh/bookmark preserves the active URL
  if (typeof window !== 'undefined' && window.history && window.history.replaceState) {
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('url', url);
      window.history.replaceState(null, '', nextUrl.toString());
    } catch {}
  }
  await saved;
}

/**
 * Perform a hard reset back to default preset devices, 50% global zoom,
 * and clear custom saved frames.
 */
export async function hardResetToDefault() {
  await saveSettings({ savedFrames: null, globalZoom: 0.5 });
  autoFit = true;
  initZoom(0.5);
  clearAllFrames();
  autoAddInitialDevices();
  const input = document.getElementById('url-input');
  const currentUrl = input ? normalizeUrl(input.value.trim()) : '';
  if (currentUrl && isValidTargetUrl(currentUrl)) await loadUrl(currentUrl);
  await saveSettings({ autoFit, savedFrames: serializeFrames() });
  const resetBtn = document.getElementById('reset-btn');
  if (resetBtn) {
    resetBtn.classList.add('btn-spin');
    setTimeout(() => resetBtn.classList.remove('btn-spin'), 400);
  }
}


// ────────────────────────────────────────────────────────────────────────────
// Zoom
// ────────────────────────────────────────────────────────────────────────────
let autoFit = true;

function showSample() {
  const input = document.getElementById('url-input');
  input.value = '';
  input.setCustomValidity('');
  if (!frameCount()) autoAddInitialDevices();
  loadUrlInAllFrames(new URL('./sample/index.html', import.meta.url).href);
}

function fitWorkspace() {
  const canvas = document.getElementById('canvas');
  const frames = [...getFrames().values()];
  if (!frames.length || !canvas?.clientWidth) return;
  const widths = frames.map(f => f.rotated ? f.device.height : f.device.width);
  const height = Math.max(...frames.map(f => f.rotated ? f.device.width : f.device.height));
  const available = canvas.clientWidth - (canvas.clientWidth < 700 ? 36 : 88);
  const rowWidth = z => widths.reduce((sum,w) => sum + Math.max(184, Math.round(w*z)), 0) + 28*(widths.length-1);
  let z = Math.min(1, (canvas.clientHeight-188)/height, available/Math.max(...widths));
  const minimum = Math.min(z, .29);
  while (z > minimum && rowWidth(z) > available) z -= .005;
  initZoom(Math.max(.05, Math.floor(z*100)/100));
}

const ZOOM_STEPS = [0.1, 0.15, 0.2, 0.25, 0.33, 0.4, 0.5, 0.6, 0.67, 0.75, 0.8, 0.9, 1.0, 1.25, 1.5, 2.0];

function initZoom(initialZoom) {
  setGlobalZoom(initialZoom);
  updateZoomLabel(initialZoom);
}

function stepZoom(direction) {
  const current = getGlobalZoom();
  autoFit = false;
  const next = direction === 'in'
    ? ZOOM_STEPS.find(z => z > current + .001) ?? 2
    : ZOOM_STEPS.findLast(z => z < current - .001) ?? .1;
  setGlobalZoom(next);
  updateZoomLabel(next);
  saveSettings({ autoFit, globalZoom: next, savedFrames: serializeFrames() });
}

function updateZoomLabel(zoom) {
  const label = document.getElementById('global-zoom-label');
  if (label) label.textContent = `${Math.round(zoom * 100)}%`;
}

// ────────────────────────────────────────────────────────────────────────────
// Toolbar buttons
// ────────────────────────────────────────────────────────────────────────────
function initToolbarButtons(settings) {
  // Zoom
  document.getElementById('zoom-in-btn')?.addEventListener('click', () => stepZoom('in'));
  document.getElementById('zoom-out-btn')?.addEventListener('click', () => stepZoom('out'));

  // Reload all (normal refresh of page in frames)
  document.getElementById('reload-all-btn')?.addEventListener('click', () => reloadAll());

  // Hard reset to defaults
  document.getElementById('reset-btn')?.addEventListener('click', () => hardResetToDefault());

  // Sync scroll
  const syncBtn = document.getElementById('sync-scroll-btn');
  let syncOn = settings.syncScroll ?? false;
  setSyncScroll(syncOn);
  if (syncBtn) {
    syncBtn.classList.toggle('active', syncOn);
    syncBtn.setAttribute('aria-pressed', String(syncOn));

    syncBtn.addEventListener('click', () => {
      syncOn = !syncOn;
      setSyncScroll(syncOn);
      syncBtn.classList.toggle('active', syncOn);
      syncBtn.setAttribute('aria-pressed', String(syncOn));
      saveSettings({ syncScroll: syncOn });
    });
  }

  // Screenshot all
  const screenshotAllBtn = document.getElementById('screenshot-all-btn');
  screenshotAllBtn?.addEventListener('click', async () => {
    screenshotAllBtn.style.opacity = '0.5';
    try {
      await screenshotAll();
    } finally {
      setTimeout(() => { screenshotAllBtn.style.opacity = '1'; }, 300);
    }
  });

  // Settings gear
  document.getElementById('settings-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closePicker();
    document.getElementById('url-history-dropdown').classList.remove('open');
    toggleSettings();
  });

  // Close settings on outside click
  document.addEventListener('click', (e) => {
    const panel = document.getElementById('settings-panel');
    const gear  = document.getElementById('settings-btn');
    if (panel && !panel.contains(e.target) && e.target !== gear) {
      closeSettings();
    }
  });

  // Add device button
  document.getElementById('add-device-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    openDevicePicker(e.currentTarget, 'add');
  });

  // Top-bar floating device toggle button
  document.getElementById('floating-device-btn')?.addEventListener('click', () => {
    const activeState = getActiveFrameState() || [...getFrames().values()][0];
    if (!activeState) return;
    const inputVal = document.getElementById('url-input')?.value?.trim() || '';
    const targetUrl = activeState.url || (inputVal ? normalizeUrl(inputVal) : '');
    if (targetUrl) {
      openPreview(activeState, targetUrl);
    }
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Device Picker
// ────────────────────────────────────────────────────────────────────────────
let pickerOpen = false;
let pickerMode = 'add'; // 'add' | 'switch'
let pickerTargetFrameId = null;
let pickerAnchor = null;
let activeCategory = 'iPhone';

const CATEGORY_ICONS = {
  Favorites: `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  iPhone: `<svg width="13" height="13" viewBox="0 0 170 170" fill="currentColor"><path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.35.13-9.16-1.9-14.42-6.08-3.7-3.04-7.58-7.7-11.64-13.98-5.44-8.48-9.82-18.3-13.14-29.47-3.32-11.16-4.98-21.72-4.98-31.67 0-14.13 3.66-26.04 10.98-35.73 7.32-9.69 16.63-14.62 27.93-14.78 4.9 0 10.37 1.34 16.42 4.02 6.05 2.68 10.02 4.07 11.92 4.18 1.58-.11 5.88-1.61 12.91-4.5 7.03-2.89 12.87-4.14 17.52-3.75 13.06 1.06 23.49 6.22 31.3 15.48-11.4 6.9-17 16.5-16.8 28.8.2 9.68 3.87 17.65 11 23.9 7.14 6.25 15.34 9.94 24.6 11.08-2.3 7.18-5.18 14.33-8.64 21.46zM119.22 31.84c0-7.22 2.63-14.07 7.9-20.55 5.26-6.48 11.83-10.43 19.7-11.86.32 1.06.48 2.22.48 3.48 0 7.33-2.73 14.28-8.19 20.85-5.46 6.57-12.18 10.4-20.16 11.5-.21-1.16-.32-2.3-.32-3.42z"/></svg>`,
  Android: `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18c0 .55.45 1 1 1h1v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V19h2v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V19h1c.55 0 1-.45 1-1V8H6v10zM3.5 8C2.67 8 2 8.67 2 9.5v6c0 .83.67 1.5 1.5 1.5S5 16.33 5 15.5v-6C5 8.67 4.33 8 3.5 8zm17 0c-.83 0-1.5.67-1.5 1.5v6c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5v-6c0-.83-.67-1.5-1.5-1.5zm-4.97-5.84l1.3-1.3c.2-.2.2-.51 0-.71-.2-.2-.51-.2-.71 0l-1.48 1.48C13.62 1.23 12.36 1 11 1c-1.36 0-2.62.23-3.64.63L5.88.15c-.2-.2-.51-.2-.71 0-.2.2-.2.51 0 .71l1.3 1.3C4.54 3.32 3.2 5.03 3.03 7.09h15.94c-.17-2.06-1.51-3.77-3.44-4.93zM8 5c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm8 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z"/></svg>`,
  Tablets: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>`,
  Monitors: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,
  Custom: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`
};

function initDevicePicker() {
  const picker      = document.getElementById('device-picker');
  const searchInput = document.getElementById('device-search');
  const catNav      = document.getElementById('category-nav');
  const deviceList  = document.getElementById('device-list');

  // Listen for device switch requests from individual frame cards
  onDeviceSwitchRequest((frameId, anchorEl) => {
    openDevicePicker(anchorEl, 'switch', frameId);
  });

  // Render categories
  function renderCategories() {
    catNav.innerHTML = '';
    const cats = getCategories();
    ['iPhone', 'Android', 'Tablets', 'Monitors'].forEach((c) => {
      if (!cats.includes(c)) cats.push(c);
    });
    if (!cats.includes('Custom')) cats.push('Custom');

    cats.forEach((cat) => {
      const item = document.createElement('button');
      item.className = 'category-item' + (cat === activeCategory ? ' active' : '');
      const icon = CATEGORY_ICONS[cat] || CATEGORY_ICONS.Custom;
      let countText = '';
      if (cat === 'Favorites') {
        const favCount = getDevicesForCategory('Favorites')?.length || 0;
        countText = `${favCount}/5`;
      } else {
        const count = getDevicesForCategory(cat)?.length || 0;
        countText = String(count);
      }

      item.innerHTML = `
        <span class="category-item-icon">${icon}</span>
        <span class="category-item-label">${cat}</span>
        <span class="category-item-count">${countText}</span>
      `;

      item.addEventListener('click', (e) => {
        e.stopPropagation();
        activeCategory = cat;
        searchInput.value = '';
        renderCategories();
        renderDeviceList(searchInput.value);
      });
      catNav.appendChild(item);
    });
  }

  // Render device list for a category (or search results)
  function renderDeviceList(query) {
    deviceList.innerHTML = '';
    const targetState = (pickerMode === 'switch' && pickerTargetFrameId)
      ? getFrames().get(pickerTargetFrameId)
      : null;
    const activeState = targetState || getActiveFrameState();

    if (query && query.trim()) {
      const results = searchDevices(query);
      const heading = document.createElement('div');
      heading.className = 'device-category-heading';
      heading.textContent = 'SEARCH RESULTS';
      deviceList.appendChild(heading);

      if (!results || !results.length) {
        const emptyMsg = document.createElement('div');
        emptyMsg.className = 'no-favorites-msg';
        emptyMsg.textContent = 'No devices match your search.';
        deviceList.appendChild(emptyMsg);
        return;
      }

      results.forEach(({ device }) => {
        const isCurrent = activeState && activeState.device.name === device.name;
        deviceList.appendChild(buildDeviceItem(device, isCurrent));
      });
    } else {
      const heading = document.createElement('div');
      heading.className = 'device-category-heading';
      heading.textContent = activeCategory.toUpperCase();
      deviceList.appendChild(heading);

      if (activeCategory === 'Custom') {
        renderCustomPane();
        return;
      }

      const devices = getDevicesForCategory(activeCategory);
      if (!devices || !devices.length) {
        const msg = document.createElement('div');
        msg.className = 'no-favorites-msg';
        msg.textContent = activeCategory === 'Favorites'
          ? (t('noFavorites') || 'No favorites yet — click the star on any device to add it.')
          : 'No devices in this category.';
        deviceList.appendChild(msg);
        return;
      }

      devices.forEach((d, idx) => {
        const isCurrent = activeState
          ? (activeState.device.name === d.name)
          : (activeCategory === 'iPhone' && idx === 0);
        deviceList.appendChild(buildDeviceItem(d, isCurrent));
      });
    }
  }

  // Build a single device picker row
  function buildDeviceItem(device, isCurrent = false) {
    const item = document.createElement('div');
    item.className = 'device-picker-item' + (isCurrent ? ' active-preview' : '');
    item.setAttribute('role', 'option');
    item.tabIndex = 0;

    const starred = isFavorite(device.name);

    item.innerHTML = `
      <div class="device-info">
        <div class="device-info-name">${escHtml(device.name)}</div>
        <div class="device-info-size">${device.width} × ${device.height} · dpr ${device.dpr}</div>
      </div>
      <div class="device-item-actions">
        <button class="device-star ${starred ? 'starred' : ''}" aria-label="${starred ? 'Unstar' : 'Star'} ${escHtml(device.name)}" title="Toggle favorite">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="${starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
          </svg>
        </button>
      </div>
    `;

    // Star toggle
    item.querySelector('.device-star').addEventListener('click', async (e) => {
      e.stopPropagation();
      await toggleFavorite(device.name);
      renderCategories();
      renderDeviceList(searchInput.value);
    });

    // Add or switch device on item click
    item.addEventListener('click', () => {
      if (pickerMode === 'switch' && pickerTargetFrameId) {
        switchFrameDevice(pickerTargetFrameId, device);
      } else {
        addFrame(device);
      }
      closePicker();
    });

    // Keyboard support
    item.addEventListener('keydown', (e) => {
      if (e.target === item && e.key === 'Enter') {
        item.click();
      }
    });

    return item;
  }

  // Custom device view inside the pane
  function renderCustomPane() {
    const pane = document.createElement('div');
    pane.className = 'custom-device-pane';
    pane.innerHTML = `
      <div class="settings-label">Create Custom Device</div>
      <input type="text" id="custom-name" name="custom-name" placeholder="Device Name (e.g. My Phone)" />
      <div class="custom-device-grid">
        <input type="number" id="custom-width" name="custom-width" placeholder="Width" />
        <input type="number" id="custom-height" name="custom-height" placeholder="Height" />
        <input type="number" id="custom-dpr" name="custom-dpr" placeholder="DPR" value="1" step="0.5" />
      </div>
      <button class="btn btn-primary" id="add-custom-btn" style="width:100%;height:32px;font-size:12px;margin-top:4px">Add Device</button>
    `;

    pane.querySelector('#add-custom-btn').addEventListener('click', async () => {
      const name = pane.querySelector('#custom-name').value.trim();
      const width = parseInt(pane.querySelector('#custom-width').value, 10);
      const height = parseInt(pane.querySelector('#custom-height').value, 10);
      const dpr = parseFloat(pane.querySelector('#custom-dpr').value) || 1;

      if (!name || !(width >= 100 && width <= 7680 && height >= 100 && height <= 7680 && dpr >= .5 && dpr <= 8)) {
        alert('Enter a name, dimensions of 100 to 7680 pixels and a DPR of 0.5 to 8.');
        return;
      }
      const device = { name, width, height, dpr };
      await addCustomDevice(device);
      if (pickerMode === 'switch' && pickerTargetFrameId) {
        switchFrameDevice(pickerTargetFrameId, device);
      } else {
        addFrame(device);
      }
      closePicker();
    });

    deviceList.appendChild(pane);

    const customDevs = getDevicesForCategory('Custom');
    if (customDevs && customDevs.length > 0) {
      const divider = document.createElement('div');
      divider.className = 'device-category-heading';
      divider.style.marginTop = '12px';
      divider.textContent = 'SAVED CUSTOM DEVICES';
      deviceList.appendChild(divider);
      customDevs.forEach(d => deviceList.appendChild(buildDeviceItem(d)));
    }
  }

  searchInput.addEventListener('keydown', e => {
    const first = deviceList.querySelector('.device-picker-item');
    if (e.key === 'ArrowDown') first?.focus();
    if (e.key === 'Enter' && searchInput.value.trim()) first?.click();
  });
  deviceList.addEventListener('keydown', e => {
    const rows = [...deviceList.querySelectorAll('.device-picker-item')];
    const i = rows.indexOf(e.target);
    if (i < 0 || !['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'ArrowDown') rows[i+1]?.focus();
    else (rows[i-1] || searchInput).focus();
  });

  // Search input
  searchInput.addEventListener('input', () => {
    renderDeviceList(searchInput.value);
  });

  // Prevent clicks inside picker from bubbling to document
  picker.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  // Close on outside click
  document.addEventListener('click', (e) => {
    if (!pickerOpen) return;
    // If element was detached from DOM during re-render, ignore
    if (!e.target || !document.contains(e.target)) return;
    const picker2 = document.getElementById('device-picker');
    const addBtn  = document.getElementById('add-device-btn');
    if (!picker2?.contains(e.target) && !addBtn?.contains(e.target) && !e.target.closest?.('.frame-quick-switch-trigger')) {
      closePicker();
    }
  });

  // Initial render
  renderCategories();
  renderDeviceList(null);

  // Store re-render refs for picker open
  picker._renderFn = () => {
    renderCategories();
    renderDeviceList(searchInput.value);
  };
}

function openDevicePicker(anchorEl, mode = 'add', targetFrameId = null) {
  const picker = document.getElementById('device-picker');
  if (pickerOpen && pickerAnchor === anchorEl) {
    closePicker();
    return;
  }

  closeSettings();
  document.getElementById('url-history-dropdown')?.classList.remove('open');

  document.getElementById('device-search').value = '';
  pickerAnchor = anchorEl;
  pickerMode = mode;
  pickerTargetFrameId = targetFrameId;

  if (anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    const pickerW = 440;
    const pickerH = 440;

    let left = rect.left;
    if (typeof window !== 'undefined') {
      const winW = window.innerWidth || 1200;
      const winH = window.innerHeight || 800;
      if (left + pickerW > winW - 12) {
        left = Math.max(12, winW - pickerW - 12);
      }
      if (left < 12) left = 12;

      let top = rect.bottom + 8;
      if (top + pickerH > winH - 12) {
        if (rect.top - pickerH - 8 > 12) {
          top = rect.top - pickerH - 8;
        } else {
          top = Math.max(12, winH - pickerH - 12);
        }
      }
      picker.style.top  = `${top}px`;
      picker.style.left = `${left}px`;
    } else {
      picker.style.top  = `${rect.bottom + 8}px`;
      picker.style.left = `${Math.max(8, rect.left)}px`;
    }
  }

  picker.classList.remove('hidden');
  pickerOpen = true;
  // Re-render to pick up latest favorites/custom
  if (picker._renderFn) picker._renderFn();
  document.getElementById('device-search')?.focus();
}

function closePicker() {
  const picker = document.getElementById('device-picker');
  if (picker) picker.classList.add('hidden');
  pickerOpen = false;
  pickerAnchor = null;
  pickerTargetFrameId = null;
  pickerMode = 'add';
}

// ────────────────────────────────────────────────────────────────────────────
// Keyboard shortcuts
// ────────────────────────────────────────────────────────────────────────────
function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (document.getElementById('tab-dialog')?.open) return;
    if (e.altKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      document.getElementById('tabs-btn')?.click();
      return;
    }
    // Esc → close any open overlay regardless of what element currently has focus
    if (e.key === 'Escape') {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) {
        e.target.blur();
      }
      closePicker();
      closeSettings();
      document.getElementById('url-history-dropdown')?.classList.remove('open');
      document.getElementById('help-overlay')?.classList.add('hidden');
      return;
    }

    // Ignore remaining shortcuts when typing in inputs/textareas
    const tag = document.activeElement?.tagName;
    const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    // Hard refresh: Ctrl/Cmd + Shift + R or Ctrl + F5 → Hard reset to default devices & sizes
    if (((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'r' || e.key === 'R')) ||
        (e.ctrlKey && e.key === 'F5')) {
      e.preventDefault();
      hardResetToDefault();
      return;
    }

    // Normal refresh: F5 or Ctrl/Cmd + R → reload frames/link only, not the extension
    if ((e.key === 'F5' && !e.ctrlKey && !e.shiftKey) ||
        ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'r' || e.key === 'R'))) {
      e.preventDefault();
      reloadAll();
      return;
    }

    // Ctrl/Cmd + K → focus URL bar
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      const input = document.getElementById('url-input');
      input?.focus();
      input?.select();
      return;
    }

    if (inInput) return;

    // + → zoom in
    if (e.key === '+' || e.key === '=') { stepZoom('in');  return; }
    // - → zoom out
    if (e.key === '-')                  { stepZoom('out'); return; }
  });
}

// ────────────────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── Run ─────────────────────────────────────────────────────────────────────
main().catch(console.error);
