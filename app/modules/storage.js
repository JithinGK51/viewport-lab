/**
 * storage.js — Thin wrapper around chrome.storage.local using a single
 * namespaced key "vlab:settings" to avoid key collisions.
 */

const STORAGE_KEY = 'vlab:settings';

const defaults = {
  theme:         'dark',
  language:      'en',
  favorites:     [],     // array of device names
  customDevices: [],     // array of {name, width, height, dpr}
  urlHistory:    [],     // array of URL strings (most-recent first)
  globalZoom:    0.5,    // global zoom factor
  autoReload:    true,
  syncScroll:    false,
  onboardingDone: false,
  savedFrames:   null,   // array of { device, zoom, rotated }
};

/** Load the full settings object, merged with defaults. */
export async function loadSettings() {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEY, (result) => {
        const stored = result[STORAGE_KEY] || {};
        resolve({ ...defaults, ...stored });
      });
    });
  }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const stored = raw ? JSON.parse(raw) : {};
    return { ...defaults, ...stored };
  } catch (e) {
    return { ...defaults };
  }
}

/** Persist a partial patch over the existing settings. */
let writes = Promise.resolve();
export function saveSettings(patch) {
  writes = writes.catch(() => {}).then(() => persist(patch));
  return writes;
}

async function persist(patch) {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEY, (result) => {
        const current = result[STORAGE_KEY] || {};
        const next = { ...defaults, ...current, ...patch };
        chrome.storage.local.set({ [STORAGE_KEY]: next }, resolve);
      });
    });
  }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const current = raw ? JSON.parse(raw) : {};
    const next = { ...defaults, ...current, ...patch };
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
    return next;
  } catch (e) {
    return { ...defaults, ...patch };
  }
}

/** Push a URL to the front of history (deduplicated, max 20). */
export async function pushUrlHistory(url) {
  const s = await loadSettings();
  const filtered = (s.urlHistory || []).filter((u) => u !== url);
  const next = [url, ...filtered].slice(0, 20);
  await saveSettings({ urlHistory: next });
  return next;
}

/** Remove a URL from history. */
export async function removeUrlHistory(url) {
  const s = await loadSettings();
  const filtered = (s.urlHistory || []).filter((u) => u !== url);
  await saveSettings({ urlHistory: filtered });
  return filtered;
}

/** Clear all URLs from history. */
export async function clearUrlHistory() {
  await saveSettings({ urlHistory: [] });
  return [];
}

