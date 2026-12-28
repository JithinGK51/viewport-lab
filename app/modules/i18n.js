/**
 * i18n.js — Internationalization module for Viewport Lab.
 *
 * Provides runtime locale switching and DOM auto-translation.
 * Loads string dictionaries from _locales/<lang>/messages.json.
 */

import { saveSettings } from './storage.js';

let currentLang = 'en';
let messages = {};

/**
 * Initialize i18n with a preferred language.
 * @param {string} [preferredLang]
 */
export async function initI18n(preferredLang) {
  let lang = preferredLang;
  if (!lang) {
    if (typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getUILanguage === 'function') {
      const uiLang = chrome.i18n.getUILanguage();
      lang = uiLang.split('-')[0];
    } else {
      lang = navigator.language?.split('-')[0] || 'en';
    }
  }

  await setLanguage(lang, false);
}

/**
 * Switch the active language and re-translate the UI.
 * @param {string} lang
 * @param {boolean} [persist=true]
 */
export async function setLanguage(lang, persist = true) {
  currentLang = lang;
  try {
    // Map zh -> zh_CN, pt -> pt_BR if needed
    let folder = lang;
    if (lang === 'zh') folder = 'zh_CN';
    if (lang === 'pt') folder = 'pt_BR';

    let url;
    let fallbackUrl;
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
      url = chrome.runtime.getURL(`_locales/${folder}/messages.json`);
      fallbackUrl = chrome.runtime.getURL('_locales/en/messages.json');
    } else {
      url = new URL(`../../_locales/${folder}/messages.json`, import.meta.url).href;
      fallbackUrl = new URL(`../../_locales/en/messages.json`, import.meta.url).href;
    }

    const res = await fetch(url);
    if (res.ok) {
      messages = await res.json();
    } else {
      const fbRes = await fetch(fallbackUrl);
      if (fbRes.ok) messages = await fbRes.json();
    }
  } catch (e) {
    console.warn('[ViewportLab i18n] Could not load locale:', lang, e);
  }

  // Handle RTL for Arabic
  document.documentElement.dir = (lang === 'ar') ? 'rtl' : 'ltr';
  document.documentElement.lang = lang;

  applyI18nToDOM();

  if (persist) {
    await saveSettings({ language: lang });
  }
}

/**
 * Get translated text for a key.
 * @param {string} key
 * @param {string} [fallback]
 * @returns {string}
 */
export function t(key, fallback = '') {
  if (messages[key] && messages[key].message) {
    return messages[key].message;
  }
  if (typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getMessage === 'function') {
    const msg = chrome.i18n.getMessage(key);
    if (msg) return msg;
  }
  return fallback || key;
}

/**
 * Scan document and update elements with data-i18n attributes.
 */
export function applyI18nToDOM() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const translation = t(key);
    if (translation) {
      el.textContent = translation;
    }
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    const translation = t(key);
    if (translation) {
      el.setAttribute('placeholder', translation);
    }
  });

  document.querySelectorAll('[data-i18n-tooltip]').forEach((el) => {
    const key = el.getAttribute('data-i18n-tooltip');
    const translation = t(key);
    if (translation) {
      el.setAttribute('data-tooltip', translation);
      el.setAttribute('aria-label', translation);
    }
  });

  document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria-label');
    const translation = t(key);
    if (translation) {
      el.setAttribute('aria-label', translation);
    }
  });

  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    const translation = t(key);
    if (translation) {
      el.setAttribute('title', translation);
    }
  });
}

export function getCurrentLanguage() {
  return currentLang;
}
