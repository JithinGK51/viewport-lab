/**
 * deviceManager.js — Loads, manages, and searches the device library.
 * Handles favorites and custom devices persisted via storage.
 */

import { loadSettings, saveSettings } from './storage.js';

/** @type {{ [category: string]: DevicePreset[] }} */
let library = {};

/** @type {string[]} */
let favorites = [];

/** @type {DevicePreset[]} */
let customDevices = [];

/**
 * @typedef {{ name: string, width: number, height: number, dpr: number }} DevicePreset
 */

const FALLBACK_LIBRARY = {
  iPhone: [
    { name: 'iPhone 17 Pro Max', width: 440, height: 956, dpr: 3 },
    { name: 'iPhone Air',        width: 420, height: 912, dpr: 3 },
    { name: 'iPhone 16 Pro',     width: 402, height: 874, dpr: 3 },
    { name: 'iPhone 13 Pro',     width: 390, height: 844, dpr: 3 },
    { name: 'iPhone 11 Pro',     width: 375, height: 812, dpr: 3 },
    { name: 'iPhone 11',         width: 414, height: 896, dpr: 2 },
    { name: 'iPhone XS Max',     width: 414, height: 896, dpr: 3 },
    { name: 'iPhone SE',         width: 320, height: 568, dpr: 2 },
    { name: 'iPhone 5',          width: 320, height: 568, dpr: 2 }
  ],
  Android: [
    { name: 'Pixel 6 Pro',      width: 412, height: 892, dpr: 3.5 },
    { name: 'Pixel 5',          width: 393, height: 851, dpr: 2.75 },
    { name: 'Galaxy S22 Ultra', width: 412, height: 883, dpr: 3.5 }
  ],
  Tablets: [
    { name: 'iPad Pro 12.9"', width: 1024, height: 1366, dpr: 2 },
    { name: 'iPad Air',        width: 820,  height: 1180, dpr: 2 },
    { name: 'iPad Mini',       width: 768,  height: 1024, dpr: 2 }
  ],
  Monitors: [
    { name: 'Desktop (1280x800)',  width: 1280, height: 800,  dpr: 1 },
    { name: 'Laptop (1440x900)',   width: 1440, height: 900,  dpr: 1 },
    { name: 'Desktop (1920x1080)', width: 1920, height: 1080, dpr: 1 },
    { name: '4K (2560x1440)',      width: 2560, height: 1440, dpr: 1 }
  ]
};

/** Load the bundled devices.json. */
export async function loadDeviceLibrary() {
  try {
    let url;
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
      url = chrome.runtime.getURL('data/devices.json');
    } else {
      url = new URL('../../data/devices.json', import.meta.url).href;
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    library = await res.json();
  } catch (err) {
    console.info('[ViewportLab] Using bundled fallback device library:', err.message);
    library = JSON.parse(JSON.stringify(FALLBACK_LIBRARY));
  }
}

/** Hydrate favorites and custom devices from storage. */
export async function hydrate() {
  const s = await loadSettings();
  favorites     = s.favorites     || [];
  customDevices = s.customDevices || [];
}

/** Return all categories in display order (Favorites always first). */
export function getCategories() {
  return ['Favorites', ...Object.keys(library), 'Custom'];
}

/** Return display count string for a given category (e.g. "0/5" for favorites, "9" for iPhone). */
export function getCategoryCount(category) {
  if (category === 'Favorites') {
    return `${favorites.length}/5`;
  }
  if (category === 'Custom') {
    return `${customDevices.length}`;
  }
  return `${(library[category] || []).length}`;
}

/** Return devices for a given category (or all when query provided). */
export function getDevicesForCategory(category) {
  if (category === 'Favorites') {
    return getFavoriteDevices();
  }
  if (category === 'Custom') {
    return customDevices;
  }
  return library[category] || [];
}

/** Full list across all categories, flattened. */
export function getAllDevices() {
  const all = [];
  for (const cat of Object.keys(library)) {
    for (const d of library[cat]) {
      all.push({ ...d, _category: cat });
    }
  }
  for (const d of customDevices) {
    all.push({ ...d, _category: 'Custom' });
  }
  return all;
}

/** Filter all devices by a search query. Returns { category, device }[]. */
export function searchDevices(query) {
  const q = query.toLowerCase().trim();
  if (!q) return null;
  const results = [];
  for (const cat of Object.keys(library)) {
    for (const d of library[cat]) {
      if (d.name.toLowerCase().includes(q)) {
        results.push({ category: cat, device: d });
      }
    }
  }
  for (const d of customDevices) {
    if (d.name.toLowerCase().includes(q)) {
      results.push({ category: 'Custom', device: d });
    }
  }
  return results;
}

/** Return only favorited devices in the order they were starred. */
export function getFavoriteDevices() {
  const all = getAllDevices();
  return favorites
    .map((name) => all.find((d) => d.name === name))
    .filter(Boolean);
}

/** Check whether a device name is in favorites. */
export function isFavorite(name) {
  return favorites.includes(name);
}

/** Toggle favorite state for a device name. */
export async function toggleFavorite(name) {
  if (favorites.includes(name)) {
    favorites = favorites.filter((n) => n !== name);
  } else {
    favorites = [name, ...favorites];
  }
  await saveSettings({ favorites });
  return favorites.includes(name);
}

/** Add a custom device and persist. */
export async function addCustomDevice(device) {
  // Deduplicate by name
  customDevices = customDevices.filter((d) => d.name !== device.name);
  customDevices.push(device);
  await saveSettings({ customDevices });
}
