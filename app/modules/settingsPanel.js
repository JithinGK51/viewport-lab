/**
 * settingsPanel.js — Manages the settings panel open/close and its interactions.
 */

import { toggleTheme }  from './themeManager.js';
import { setLanguage }  from './i18n.js';

let panelEl   = null;
let gearBtn   = null;
let isOpen    = false;

/** Initialise the settings panel after DOM is ready. */
export function initSettingsPanel(settings) {
  panelEl = document.getElementById('settings-panel');
  gearBtn = document.getElementById('settings-btn');

  // Position panel relative to gear button
  positionPanel();

  // Theme toggle
  const themeToggle = document.getElementById('theme-toggle');
  if (themeToggle) {
    themeToggle.addEventListener('change', async () => {
      await toggleTheme();
    });
  }

  // Language select
  const langSelect = document.getElementById('lang-select');
  if (langSelect) {
    langSelect.value = settings.language || 'en';
    langSelect.addEventListener('change', async () => {
      await setLanguage(langSelect.value);
    });
  }

  // Help link → open help overlay
  const helpLink = document.getElementById('help-link');
  if (helpLink) {
    helpLink.addEventListener('click', (e) => {
      e.preventDefault();
      close();
      openHelp();
    });
  }

  // Help overlay close button
  const closeHelp = document.getElementById('close-help-btn');
  if (closeHelp) {
    closeHelp.addEventListener('click', () => closeHelp_());
  }

  // Help overlay backdrop click
  const helpOverlay = document.getElementById('help-overlay');
  if (helpOverlay) {
    helpOverlay.addEventListener('click', (e) => {
      if (e.target === helpOverlay) closeHelp_();
    });
  }
}

export function open() {
  if (!panelEl) return;
  positionPanel();
  panelEl.classList.remove('hidden');
  gearBtn?.classList.add('active');
  isOpen = true;
}

export function close() {
  if (!panelEl) return;
  panelEl.classList.add('hidden');
  gearBtn?.classList.remove('active');
  isOpen = false;
}

export function toggle() {
  isOpen ? close() : open();
}

export function isSettingsOpen() { return isOpen; }

function positionPanel() {
  if (!panelEl || !gearBtn) return;
  const rect = gearBtn.getBoundingClientRect();
  panelEl.style.top  = `${rect.bottom + 8}px`;
  panelEl.style.right = `${Math.max(10, Math.min(document.documentElement.clientWidth - 310, document.documentElement.clientWidth - rect.right))}px`;
}

function openHelp() {
  const el = document.getElementById('help-overlay');
  if (el) el.classList.remove('hidden');
}

function closeHelp_() {
  const el = document.getElementById('help-overlay');
  if (el) el.classList.add('hidden');
}
