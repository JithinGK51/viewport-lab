/**
 * themeManager.js — Applies and persists the dark/light theme.
 */

import { saveSettings } from './storage.js';

/**
 * Apply a theme to the document root.
 * @param {'dark'|'light'} theme
 */
export function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  // Keep the toggle checkbox in sync
  const toggle = document.getElementById('theme-toggle');
  if (toggle) toggle.checked = theme === 'dark';
}

/**
 * Toggle the current theme and persist.
 * Returns the new theme string.
 */
export async function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  await saveSettings({ theme: next });
  return next;
}

/**
 * Initialise the theme from stored settings.
 * Falls back to OS preference if no stored value.
 * @param {string|null} storedTheme
 */
export function initTheme(storedTheme) {
  if (storedTheme) {
    applyTheme(storedTheme);
  } else {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
  }
}
