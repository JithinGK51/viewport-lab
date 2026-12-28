import { dimensions, openPreview, forgetPreview, openTab } from './browserPreview.js';
import { t } from './i18n.js';
/**
 * frameRenderer.js — Creates, manages, and updates device frame cards.
 *
 * Each card contains:
 *   - A "bezel" div acting as the physical device chrome
 *   - A scale-wrapper div that handles the CSS transform scaling trick
 *   - An <iframe> sized exactly to the device CSS dimensions
 *   - A blocked/error overlay
 *   - A loading shimmer overlay
 *   - A per-frame toolbar (label / preset switch trigger, zoom, rotate, reload, screenshot, remove)
 */

import { buildUA, buildDeviceConfig, setFrameConfig, dispatchConfigToIframe, clearFrameConfig } from './uaSpoof.js';
import { captureFrameScreenshot, captureAllFrames } from './screenshotManager.js';

/** @type {Map<string, FrameState>} */
const frames = new Map();

let globalZoom   = 0.5;
let currentUrl   = '';
let syncScrollOn = false;
let frameCounter = 0;

/** @type {Set<() => void>} */
const frameChangeCallbacks = new Set();

/**
 * @typedef {{
 *   id: string,
 *   device: import('./deviceManager.js').DevicePreset,
 *   zoom: number,
 *   rotated: boolean,
 *   cardEl: HTMLElement,
 * }} FrameState
 */

const canvas = () => document.getElementById('canvas');
const emptyState = () => document.getElementById('empty-state');

let activeFrameId = null;

/** Subscribe to any frame change (add, remove, switch, rotate). */
export function onFrameChange(cb) {
  frameChangeCallbacks.add(cb);
  return () => frameChangeCallbacks.delete(cb);
}

/** Backwards-compatible hook */
export function onFrameRemoved(cb) {
  onFrameChange(cb);
}

let deviceSwitchCallback = null;
/** Register callback to handle device switch requests (e.g. open main device picker). */
export function onDeviceSwitchRequest(fn) {
  deviceSwitchCallback = fn;
}

function notifyFrameChange() {
  for (const cb of frameChangeCallbacks) {
    try { cb(); } catch (e) { console.error('[ViewportLab] Frame change callback error:', e); }
  }
}

/** Return ID of the currently focused/active frame. */
export function getActiveFrameId() {
  return activeFrameId;
}

/** Return state of the currently active frame, or null. */
export function getActiveFrameState() {
  return activeFrameId ? (frames.get(activeFrameId) || null) : null;
}

/** Set the active frame with visual focus highlight and notification. */
export function setActiveFrame(id) {
  const targetId = frames.has(id) ? id : (frames.size > 0 ? frames.keys().next().value : null);
  if (targetId === activeFrameId) return;
  activeFrameId = targetId;
  for (const [fId, s] of frames) {
    s.cardEl.classList.toggle('active-frame', fId === activeFrameId);
  }
  notifyFrameChange();
}

/** Switch the currently active frame to a new device preset (or add if none exist). */
export function switchActiveFrameDevice(newDevice) {
  if (activeFrameId && frames.has(activeFrameId)) {
    switchFrameDevice(activeFrameId, newDevice);
    return activeFrameId;
  }
  if (frames.size > 0) {
    const firstId = frames.keys().next().value;
    setActiveFrame(firstId);
    switchFrameDevice(firstId, newDevice);
    return firstId;
  }
  return addFrame(newDevice);
}

/** Switch all active frames to a new device preset simultaneously. */
export function switchAllFramesDevice(newDevice) {
  if (frames.size === 0) {
    return addFrame(newDevice);
  }
  for (const [id] of frames) {
    switchFrameDevice(id, newDevice);
  }
}

/** Return array of current active frame widths for the live breakpoint ruler. */
export function getActiveFrameWidths() {
  const widths = [];
  for (const [, state] of frames) {
    const w = state.rotated ? state.device.height : state.device.width;
    widths.push(w);
  }
  return widths;
}

/** Fit frame zoom temporarily for complete screenshot capture on small displays. */
export function fitFrameForScreenshot(state, maxH) {
  const originalZoom = state.zoom;
  const h = state.rotated ? state.device.width : state.device.height;
  if (maxH && h * originalZoom > maxH) {
    const fitZ = Math.max(0.1, +(maxH / h).toFixed(2));
    state.zoom = fitZ;
    applyZoom(state);
    return { modified: true, originalZoom };
  }
  return { modified: false, originalZoom };
}

/** Restore frame zoom after screenshot capture. */
export function restoreFrameZoom(state, originalZoom) {
  state.zoom = originalZoom;
  applyZoom(state);
}

/** Get reference to all frame states. */
export function getFrames() {
  return frames;
}

/** Set the global zoom for all frames. */
export function setGlobalZoom(zoom) {
  globalZoom = zoom;
  for (const [, state] of frames) {
    state.zoom = zoom;
    applyZoom(state);
  }
}

/** Get the current global zoom. */
export function getGlobalZoom() { return globalZoom; }

/** Set the current URL and load it in all frames. */
export function loadUrlInAllFrames(url) {
  currentUrl = url;
  for (const [, state] of frames) {
    loadFrameUrl(state, url);
  }
}

/** Set sync-scroll flag. */
export function setSyncScroll(enabled) {
  syncScrollOn = enabled;
}

/** Return the number of active frames. */
export function frameCount() { return frames.size; }

/** Serialize all active frame states for persistence across page refreshes. */
export function serializeFrames() {
  const result = [];
  for (const [, state] of frames) {
    result.push({
      device: {
        name: state.device.name,
        width: state.device.width,
        height: state.device.height,
        dpr: state.device.dpr,
        _category: state.device._category
      },
      zoom: state.zoom,
      rotated: !!state.rotated
    });
  }
  return result;
}

/** Clear all active frames from the canvas. */
export function clearAllFrames() {
  const ids = Array.from(frames.keys());
  for (const id of ids) {
    removeFrame(id);
  }
}

function syncCardOrder() {
  let idx = 0;
  for (const [, st] of frames) {
    if (st.cardEl?.style) {
      st.cardEl.style.order = String(idx++);
    }
  }
}

/** Swap / reorder two frame cards visually via CSS order (no iframe reload) and update Map order. */
export function reorderFrameCards(sourceId, targetId) {
  if (!sourceId || !targetId || sourceId === targetId) return false;
  const sourceState = frames.get(sourceId);
  const targetState = frames.get(targetId);
  if (!sourceState || !targetState) return false;

  const entries = Array.from(frames.entries());
  const srcIdx = entries.findIndex(([id]) => id === sourceId);
  const dstIdx = entries.findIndex(([id]) => id === targetId);
  if (srcIdx < 0 || dstIdx < 0) return false;

  // Swap positions in the entries array
  [entries[srcIdx], entries[dstIdx]] = [entries[dstIdx], entries[srcIdx]];
  frames.clear();
  for (const [id, st] of entries) {
    frames.set(id, st);
  }
  syncCardOrder();

  notifyFrameChange();
  return true;
}

/** Restore previously serialized frames to the canvas. */
export function restoreSavedFrames(savedList) {
  if (!Array.isArray(savedList) || savedList.length === 0) return [];
  clearAllFrames();
  const addedIds = [];
  for (const item of savedList) {
    if (!item || !item.device) continue;
    const id = addFrame(item.device, item.zoom, item.rotated);
    if (id) addedIds.push(id);
  }
  return addedIds;
}

/**
 * Add a new device frame card to the canvas.
 * @param {{ name: string, width: number, height: number, dpr: number }} device
 * @param {number|null} [initialZoom]
 * @param {boolean} [initialRotated]
 */
export function addFrame(device, initialZoom = null, initialRotated = false) {
  if (!device || typeof device.width !== 'number' || typeof device.height !== 'number') {
    console.error('[ViewportLab] addFrame called with invalid device:', device);
    return null;
  }

  const id = `frame-${++frameCounter}`;
  const zoom = (typeof initialZoom === 'number' && initialZoom > 0) ? initialZoom : globalZoom;
  const rotated = !!initialRotated;

  // Build the card DOM
  const card = buildCard(id, device, zoom);

  /** @type {FrameState} */
  const state = { id, device: { ...device }, zoom, rotated, cardEl: card };
  frames.set(id, state);
  syncCardOrder();

  applyZoom(state);

  const cvs = canvas();
  if (cvs) {
    cvs.appendChild(card);
  }
  updateEmptyState();

  // Store UA and device configuration
  const config = buildDeviceConfig(device);
  setFrameConfig(id, config);

  // Set the newly created frame as active
  setActiveFrame(id);

  // Load URL if one is active
  if (currentUrl) {
    loadFrameUrl(state, currentUrl);
  }

  return id;
}

/** Remove a frame by id. */
export function removeFrame(id) {
  const state = frames.get(id);
  if (!state) return;
  state.cancelLoad?.();
  forgetPreview(state);
  state.cardEl.remove();
  frames.delete(id);
  syncCardOrder();
  clearFrameConfig(id);

  if (activeFrameId === id) {
    const nextId = frames.size > 0 ? frames.keys().next().value : null;
    setActiveFrame(nextId);
  } else {
    notifyFrameChange();
  }

  updateEmptyState();
}

/**
 * Switch an existing frame's device preset in-place with instant scaling.
 * @param {string} id
 * @param {import('./deviceManager.js').DevicePreset} newDevice
 */
export function switchFrameDevice(id, newDevice) {
  const state = frames.get(id);
  if (!state) return;

  state.device = { ...newDevice };
  state.rotated = false; // Reset orientation on device switch

  applyZoom(state);
  state.refreshSnapshot?.();

  // Update toolbar labels
  const nameSpan = state.cardEl.querySelector('.frame-label-name span');
  const sizeDiv = state.cardEl.querySelector('.frame-label-size');
  if (nameSpan) nameSpan.textContent = newDevice.name;
  if (sizeDiv) sizeDiv.textContent = `${newDevice.width} × ${newDevice.height} · ${newDevice.dpr}x`;

  // Update UA and dispatch to iframe
  const config = buildDeviceConfig(newDevice);
  setFrameConfig(id, config);
  const iframe = getIframe(state);
  if (iframe) {
    iframe.title = `${newDevice.name} preview`;
    dispatchConfigToIframe(iframe, config);
  }

  notifyFrameChange();
}

export function rotateFrame(state) {
  state.rotated = !state.rotated;
  applyZoom(state);
  state.refreshSnapshot?.();
  notifyFrameChange();
}

export function reloadAll() {
  for (const [, state] of frames) {
    reloadFrame(state);
  }
}

/** Reload a single frame. */
export function reloadFrame(state) {
  const iframe = getIframe(state);
  if (!iframe) return;
  if (iframe.src && iframe.src !== 'about:blank') {
    loadFrameUrl(state, iframe.src);
  } else if (currentUrl) {
    loadFrameUrl(state, currentUrl);
  }
}

/** Screenshot a single frame. */
export async function screenshotFrame(state) {
  return captureFrameScreenshot(state, currentUrl);
}

/** Screenshot all active frames stitched side-by-side. */
export async function screenshotAll() {
  return captureAllFrames(frames, currentUrl);
}

// ─── Internal helpers ────────────────────────────────────────────────────────

function getIframe(state) {
  return state.cardEl.querySelector('iframe');
}

function loadFrameUrl(state, url) {
  const iframe = getIframe(state);
  const loading = state.cardEl.querySelector('.frame-loading');
  const blocked = state.cardEl.querySelector('.frame-blocked-overlay');
  if (!iframe) return;

  if (!url || url === 'about:blank') return;

  state.cancelLoad?.();
  if (url !== state.url) forgetPreview(state);
  state.url = url;
  const external = /^(https?|file):\/\//i.test(url);
  state.cardEl.classList.toggle('external',external);
  let siteLabel = '';
  if (external) {
    try { siteLabel = new URL(url).hostname || 'Local file'; } catch { siteLabel = url; }
  }
  state.cardEl.querySelector('.site-name').textContent = siteLabel;
  let timer;
  let rafId = 0;
  const show = status => {
    clearTimeout(timer);
    state.status = status;
    state.cardEl.dataset.status = status;
    loading?.classList.toggle('visible',status === 'loading');
    blocked?.classList.toggle('visible',status === 'unconfirmed');
  };
  const unconfirmed = () => {
    show('unconfirmed');
  };
  const check = () => {
    // A browser-generated refusal document also fires load. Verify the
    // document via the existing bridge, including after in-frame navigation.
    dispatchConfigToIframe(iframe, buildDeviceConfig(state.device));
    if (!external || !globalThis.chrome?.runtime?.id) return show('ready');
    if (state.frameReady) {
      state.frameReady = false;
      return show('ready');
    }
    show('loading');
    state.checkToken = crypto.randomUUID();
    timer = setTimeout(unconfirmed, 4000);
    iframe.contentWindow?.postMessage({type:'VLAB_CHECK_PREVIEW',token:state.checkToken}, '*');
  };
  state.confirmPreview = () => { show('ready'); };
  state.revealPreview = () => show('manual');
  state.cancelLoad = () => {
    if (rafId) cancelAnimationFrame(rafId);
    clearTimeout(timer);
    state.checkToken = null;
    state.frameReady = false;
    iframe.removeEventListener('load', check);
    iframe.removeEventListener('error', unconfirmed);
  };
  const startLoad = () => {
    rafId = 0;
    state.frameReady = false;
    show('loading');
    iframe.addEventListener('load', check);
    iframe.addEventListener('error', unconfirmed);
    timer = setTimeout(unconfirmed, 20000);
    timer.unref?.();
    iframe.src = url;
  };
  if (iframe.src === url && typeof requestAnimationFrame === 'function') {
    show('loading');
    iframe.src = 'about:blank';
    rafId = requestAnimationFrame(startLoad);
  } else {
    startLoad();
  }
}

function applyZoom(state) {
  const w = state.rotated ? state.device.height : state.device.width;
  const h = state.rotated ? state.device.width  : state.device.height;
  const z = state.zoom;

  const wrapper   = state.cardEl.querySelector('.device-frame-wrapper');
  const bezel     = state.cardEl.querySelector('.device-bezel');
  const toolbar   = state.cardEl.querySelector('.frame-toolbar');
  const iframe    = getIframe(state);
  const zoomLabel = state.cardEl.querySelector('.frame-zoom-label');

  const bezelW = Math.round(w * z);
  const bezelH = Math.round(h * z);

  if (bezel) {
    bezel.style.setProperty('--device-w', `${w}px`);
    bezel.style.setProperty('--device-h', `${h}px`);
    bezel.style.setProperty('--zoom', z);
    bezel.style.setProperty('--bezel-w', `${bezelW}px`);
    bezel.style.setProperty('--bezel-h', `${bezelH}px`);
    bezel.style.width  = `${bezelW}px`;
    bezel.style.height = `${bezelH}px`;
  }
  if (wrapper) {
    wrapper.style.width  = `${bezelW}px`;
    wrapper.style.height = `${bezelH}px`;
  }
  if (iframe) {
    iframe.style.width  = `${w}px`;
    iframe.style.height = `${h}px`;
    iframe.style.zoom   = String(z);
  }
  if (toolbar) {
    const isCompact = bezelW < 440;
    if (!isCompact) {
      state.cardEl.classList.remove('expanded');
      state.cardEl.querySelector('.more')?.setAttribute('aria-expanded','false');
    }
    state.cardEl.dataset.kind = state.device.width < 600 ? 'phone' : state.device.width < 1100 ? 'tablet' : 'desktop';
    toolbar.classList.toggle('compact', isCompact);
    toolbar.style.width = `${Math.max(bezelW, 184)}px`;
  }
  if (zoomLabel) {
    zoomLabel.textContent = `${Math.round(z * 100)}%`;
  }
  const sizeDiv = state.cardEl.querySelector('.frame-label-size');
  if (sizeDiv) {
    sizeDiv.textContent = `${w} × ${h} · ${state.device.dpr}x`;
  }
}

/** Build the full device card DOM element. */
function buildCard(id, device, zoom) {
  const w = device.width;
  const h = device.height;
  const bw = Math.round(w * zoom);
  const bh = Math.round(h * zoom);
  const isCompact = bw < 380;
  const tbWidth = Math.max(bw, 184);

  const card = document.createElement('div');
  card.className = 'device-card' + (id === activeFrameId ? ' active-frame' : '');
  card.dataset.frameId = id;

  card.innerHTML = `
    <!-- Per-frame toolbar on top -->
    <div class="frame-toolbar${isCompact ? ' compact' : ''}" style="width:${tbWidth}px;">
      <!-- Clickable device label triggers device switch dialog -->
      <button class="frame-label frame-quick-switch-trigger" data-action="switch-device" title="Click to switch device preset">
        <div class="frame-label-name">
          <span>${escHtml(device.name)}</span>
          <svg class="quick-switch-chevron" width="10" height="10" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
            <path d="M6 8.5 L2 4 H10 Z"/>
          </svg>
        </div>
        <div class="frame-label-size">${w} × ${h} · ${device.dpr}x</div>
      </button>
      <button class="frame-btn more" aria-label="Frame controls" aria-expanded="false" data-action="more">...</button>
      <!-- Action buttons -->
      <div class="frame-toolbar-actions">
        <div class="frame-actions-group">
          <!-- Per-frame zoom stepper -->
          <button class="frame-btn" data-action="zoom-out" aria-label="Zoom out" title="Zoom out">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
          <span class="frame-zoom-label">${Math.round(zoom * 100)}%</span>
          <button class="frame-btn" data-action="zoom-in" aria-label="Zoom in" title="Zoom in">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>

          <!-- Rotate -->
          <button class="frame-btn" data-action="rotate" aria-label="Rotate" title="Rotate (portrait ↔ landscape)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/>
            </svg>
          </button>

          <!-- Reload -->
          <button class="frame-btn" data-action="reload" aria-label="Reload" title="Reload this frame">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-.49-3.51"/>
            </svg>
          </button>

          <button class="frame-btn launch" data-action="window" aria-label="Show floating device" title="Show floating device" aria-pressed="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="15" rx="2.5"/><rect x="13" y="8" width="8" height="13" rx="2" fill="var(--bg-surface)"/></svg>
          </button>
          <!-- Screenshot -->
          <button class="frame-btn" data-action="screenshot" aria-label="Screenshot" title="Screenshot this frame">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
              <circle cx="12" cy="13" r="4"/>
            </svg>
          </button>
        </div>
      </div>

      <!-- Remove -->
      <button class="frame-btn danger frame-btn-remove" data-action="remove" aria-label="Remove frame" title="Remove this frame">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </div>

    <!-- Device bezel with iframe below -->
    <div class="device-bezel"
         style="width:${bw}px;height:${bh}px;--device-w:${w}px;--device-h:${h}px;--zoom:${zoom};--bezel-w:${bw}px;--bezel-h:${bh}px;">
      <div class="device-frame-wrapper"
           style="width:${bw}px;height:${bh}px;">
        <iframe
          src="about:blank"
          style="width:${w}px;height:${h}px;zoom:${zoom};"
          allow="fullscreen"
          title="${escHtml(device.name)} preview"
          loading="eager" referrerpolicy="no-referrer"
        ></iframe>
      </div>
      <div class="snapshot-scroll" tabindex="0" aria-label="Scrollable responsive snapshot">
        <img class="snapshot-image" alt="Responsive site preview" draggable="false">
      </div>
      <button class="snapshot-badge" data-action="window" title="Static snapshot. Open the interactive site in a window.">Snapshot &#8599;</button>
      <div class="snapshot-progress" role="status">Rendering preview&hellip;</div>
      <!-- Blocked overlay -->
      <div class="frame-blocked-overlay" aria-live="polite">
        <span class="window-art" aria-hidden="true">
          <svg viewBox="0 0 64 60" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">
            <rect x="6" y="12" width="45" height="36" rx="6"/><path d="M6 23h45M13 18h.1m5 0h.1"/>
            <rect x="30" y="28" width="28" height="26" rx="6" fill="var(--bg-surface)"/><path d="M39 46l10-10m-9 0h9v9"/>
          </svg>
        </span>
        <strong class="site-name"></strong>
        <p data-i18n="frameHint">${t('frameHint','Preview unavailable. This site may block embedding.')}</p>
        <button class="btn btn-primary window-open" data-action="window"><span class="launch-label" data-i18n="openWindow">${t('openWindow','Open window')}</span> &#8599;</button>
        <span class="window-size"></span>
        <div class="recovery-links">
          <button data-action="reload" data-i18n="retry">${t('retry','Retry')}</button>
          <button data-action="tab" data-i18n="newTab">${t('newTab','New tab')}</button>
          <button data-action="show-frame" data-i18n="showFrame">${t('showFrame','Show frame')}</button>
        </div>
      </div>
      <!-- Loading shimmer -->
      <div class="frame-loading" aria-hidden="true"></div>
    </div>
  `;

  const scroller = card.querySelector('.snapshot-scroll');
  scroller.addEventListener('scroll', () => {
    if (!syncScrollOn || frames.get(id)?.status !== 'snapshot') return;
    if (scroller.scrollTop === scroller.mirroredTop) {
      scroller.mirroredTop = undefined;
      return;
    }
    const ratio = scroller.scrollTop / Math.max(1,scroller.scrollHeight-scroller.clientHeight);
    for (const other of frames.values()) {
      if (other.id === id || other.status !== 'snapshot') continue;
      const dest = other.cardEl.querySelector('.snapshot-scroll');
      dest.scrollTop = ratio * (dest.scrollHeight-dest.clientHeight);
      dest.mirroredTop = dest.scrollTop;
    }
  },{passive:true});

  // Focus and activate frame when clicked anywhere
  card.addEventListener('pointerdown', () => {
    setActiveFrame(id);
  });

  // Grab toolbar to drag and swap card position on canvas
  const toolbarEl = card.querySelector('.frame-toolbar');
  toolbarEl?.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, [data-action], input, select, a')) return;
    const cvs = canvas();
    if (!cvs || frames.size < 2) return;
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    const rect = card.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    let dragging = false;
    let ghost = null;
    let currentTarget = null;

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (ghost) ghost.remove();
      card.classList.remove('is-dragging');
      cvs.classList.remove('dragging-active');
      if (currentTarget) currentTarget.classList.remove('drag-over');
    };

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging) {
        if (Math.hypot(dx, dy) < 6) return;
        dragging = true;
        window.getSelection?.()?.removeAllRanges?.();
        card.classList.add('is-dragging');
        cvs.classList.add('dragging-active');

        ghost = document.createElement('div');
        ghost.className = 'drag-ghost';
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        const tbClone = toolbarEl.cloneNode(true);
        const bezelRect = card.querySelector('.device-bezel')?.getBoundingClientRect();
        const ghostBody = document.createElement('div');
        ghostBody.className = 'drag-ghost-body';
        if (bezelRect) {
          ghostBody.style.width = `${bezelRect.width}px`;
          ghostBody.style.height = `${bezelRect.height}px`;
        }
        ghost.append(tbClone, ghostBody);
        document.body.appendChild(ghost);
      }

      if (ghost) {
        ghost.style.left = `${ev.clientX - offsetX}px`;
        ghost.style.top = `${ev.clientY - offsetY}px`;
      }

      let validTarget = null;
      for (const [otherId, otherState] of frames) {
        if (otherId === id) continue;
        const r = otherState.cardEl.getBoundingClientRect();
        if (ev.clientX >= r.left - 14 && ev.clientX <= r.right + 14 &&
            ev.clientY >= r.top - 14 && ev.clientY <= r.bottom + 14) {
          validTarget = otherState.cardEl;
          break;
        }
      }
      if (currentTarget !== validTarget) {
        currentTarget?.classList.remove('drag-over');
        currentTarget = validTarget;
        currentTarget?.classList.add('drag-over');
      }
    };

    const onUp = () => {
      const targetId = currentTarget?.dataset?.frameId;
      cleanup();
      if (dragging && targetId) {
        reorderFrameCards(id, targetId);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });

  // Attach toolbar and card event listeners
  card.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const state = frames.get(id);
    if (!state) return;

    if (btn.dataset.action === 'more') {
      const opened = card.classList.toggle('expanded');
      btn.setAttribute('aria-expanded', String(opened));
      return;
    }
    if (['window','rotate','reload','screenshot'].includes(btn.dataset.action)) {
      card.classList.remove('expanded');
      card.querySelector('.more').setAttribute('aria-expanded','false');
    }
    if (btn.dataset.action.startsWith('zoom-')) document.dispatchEvent(new Event('manualzoom'));
    switch (btn.dataset.action) {
      case 'window':
        openPreview(state,state.url);
        break;
      case 'tab':
        openTab(state.url);
        break;
      case 'show-frame':
        state.revealPreview?.();
        break;
      case 'switch-device':
      case 'quick-switch':
        e.stopPropagation();
        if (deviceSwitchCallback) {
          deviceSwitchCallback(id, btn);
        }
        break;
      case 'zoom-in':
        state.zoom = Math.min(2, +(state.zoom + 0.1).toFixed(2));
        applyZoom(state);
        notifyFrameChange();
        break;
      case 'zoom-out':
        state.zoom = Math.max(0.1, +(state.zoom - 0.1).toFixed(2));
        applyZoom(state);
        notifyFrameChange();
        break;
      case 'rotate':
        rotateFrame(state);
        break;
      case 'reload':
        reloadFrame(state);
        break;
      case 'screenshot':
        screenshotFrame(state);
        break;
      case 'remove':
        removeFrame(id);
        break;
    }
  });

  return card;
}

// ─── Cross-Origin Bridge for User-Agent & Scroll Synchronization ─────────────
if (typeof window !== 'undefined' && window.addEventListener) {
  function dismissControls(e) {
    for (const {cardEl} of frames.values()) {
      if (!cardEl.contains(e.target) || e.key === 'Escape') {
        cardEl.classList.remove('expanded');
        cardEl.querySelector('.more')?.setAttribute('aria-expanded', 'false');
      }
    }
  }
  window.addEventListener('pointerdown', dismissControls, true);
  window.addEventListener('keydown', e => { if (e.key === 'Escape') dismissControls(e); });
  window.addEventListener('message', (event) => {
    if (!event.data || typeof event.data !== 'object') return;

    if (event.data.type === 'VLAB_PREVIEW_OK') {
      for (const state of frames.values()) {
        if (state.checkToken && state.checkToken === event.data.token &&
            getIframe(state)?.contentWindow === event.source) {
          state.confirmPreview();
          return;
        }
      }
    }
    // 1. Frame ready signal -> send device configuration & confirm live frame
    if (event.data.type === 'VLAB_FRAME_READY') {
      for (const [id, state] of frames) {
        const iframe = getIframe(state);
        if (iframe && iframe.contentWindow === event.source) {
          state.frameReady = true;
          state.confirmPreview?.();
          const config = buildDeviceConfig(state.device);
          setFrameConfig(id, config);
          dispatchConfigToIframe(iframe, config);
          break;
        }
      }
    }

    // 2. Cross-origin scroll mirror signal
    if (event.data.type === 'VLAB_FRAME_SCROLLED') {
      if (!syncScrollOn) return;

      let sourceId = null;
      for (const [id, state] of frames) {
        const iframe = getIframe(state);
        if (iframe && iframe.contentWindow === event.source) {
          sourceId = id;
          break;
        }
      }

      if (sourceId) {
        for (const [id, state] of frames) {
          if (id === sourceId) continue;
          const iframe = getIframe(state);
          if (iframe && iframe.contentWindow) {
            try {
              iframe.contentWindow.postMessage({
                type: 'VLAB_SCROLL_TO',
                ratioX: event.data.ratioX,
                ratioY: event.data.ratioY,
                scrollX: event.data.scrollX,
                scrollY: event.data.scrollY,
              }, '*');
            } catch (e) {}
          }
        }
      }
    }

    // 3. Frame focused signal -> activate frame
    if (event.data.type === 'VLAB_FRAME_FOCUSED') {
      dismissControls({key:'Escape',target:null});
      for (const [id, state] of frames) {
        const iframe = getIframe(state);
        if (iframe && iframe.contentWindow === event.source) {
          setActiveFrame(id);
          break;
        }
      }
    }
  });

  // Window blur listener to track clicks inside any iframe
  window.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement && document.activeElement.tagName === 'IFRAME') {
        const card = document.activeElement.closest('.device-card');
        if (card && card.dataset.frameId) {
          setActiveFrame(card.dataset.frameId);
        }
      }
    }, 50);
  });
}

export function updateEmptyState() {
  const el = emptyState();
  const hasFrames = frames.size > 0;
  if (el) {
    el.classList.toggle('hidden', hasFrames);
    if (hasFrames) {
      el.style.display = 'none';
    } else {
      el.style.display = '';
    }
  }
  // Ensure that if no frames exist, no orphaned card elements remain on the canvas
  if (!hasFrames) {
    const cvs = canvas();
    if (cvs && cvs.querySelectorAll) {
      const orphans = cvs.querySelectorAll('.device-card');
      orphans.forEach(c => c.remove());
    }
  }
}

export function getCurrentUrl() {
  return currentUrl;
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
