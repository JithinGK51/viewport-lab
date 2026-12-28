/**
 * screenshotManager.js — Real element-level screenshots and stitched multi-frame comparisons.
 *
 * Uses chrome.tabs.captureVisibleTab when running as an extension, with automatic
 * bounding-box calculation and pixel-accurate canvas cropping.
 */

/**
 * Capture visible tab via chrome.tabs API.
 * @returns {Promise<string>} dataUrl
 */
function captureVisibleTabAsync() {
  return new Promise((resolve, reject) => {
    if (typeof chrome !== 'undefined' && chrome.tabs && typeof chrome.tabs.captureVisibleTab === 'function') {
      chrome.tabs.captureVisibleTab(chrome.windows.WINDOW_ID_CURRENT, { format: 'png' }, (dataUrl) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (!dataUrl) {
          reject(new Error('captureVisibleTab returned empty dataUrl'));
        } else {
          resolve(dataUrl);
        }
      });
    } else {
      reject(new Error('chrome.tabs.captureVisibleTab is not available'));
    }
  });
}

/**
 * Load a data URL into an HTMLImageElement.
 * @param {string} src
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Trigger browser file download from a canvas dataUrl.
 * @param {string} dataUrl
 * @param {string} filename
 */
export function downloadDataUrl(dataUrl, filename) {
  if (typeof document === 'undefined' || !document.body) return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  if (typeof a.click === 'function') a.click();
  if (typeof document.body.removeChild === 'function') document.body.removeChild(a);
}

/**
 * Sleep helper.
 * @param {number} ms
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Apply temporary zoom scaling to a frame card DOM.
 */
function applyTempZoom(state, z) {
  const w = state.rotated ? state.device.height : state.device.width;
  const h = state.rotated ? state.device.width : state.device.height;
  state.zoom = z;
  const bezelW = Math.round(w * z);
  const bezelH = Math.round(h * z);
  const bezelEl = state.cardEl.querySelector('.device-bezel');
  if (bezelEl) {
    bezelEl.style.setProperty('--zoom', z);
    bezelEl.style.setProperty('--bezel-w', `${bezelW}px`);
    bezelEl.style.setProperty('--bezel-h', `${bezelH}px`);
    bezelEl.style.width = `${bezelW}px`;
    bezelEl.style.height = `${bezelH}px`;
  }
  const wrapper = state.cardEl.querySelector('.device-frame-wrapper');
  if (wrapper) {
    wrapper.style.width = `${bezelW}px`;
    wrapper.style.height = `${bezelH}px`;
  }
  const iframe = state.cardEl.querySelector('iframe');
  if (iframe) {
    iframe.style.zoom = String(z);
  }
}

let busy = false;
let lastCapture = 0;
let noticeTimer;
function notify(message) {
  const notice = document.getElementById('notice');
  if (!notice) return;
  clearTimeout(noticeTimer);
  notice.textContent = message;
  noticeTimer = setTimeout(() => { notice.textContent = ''; }, 4000);
}

async function runCapture(task) {
  if (busy) return null;
  if (!globalThis.chrome?.tabs?.captureVisibleTab) {
    notify('Open Viewport Lab as a browser extension to capture previews.');
    return null;
  }
  const app = document.getElementById('app');
  const canvas = document.getElementById('canvas');
  const { scrollLeft, scrollTop } = canvas;
  busy = true;
  app.classList.add('capturing');
  try {
    return await task();
  } catch (error) {
    console.warn('[Viewport Lab] Capture failed', error);
    notify('Capture failed. Keep this tab active and wait for previews to load.');
    return null;
  } finally {
    app.classList.remove('capturing');
    canvas.scrollTo(scrollLeft, scrollTop);
    busy = false;
  }
}

async function cropFrame(state) {
  if (state.status === 'rendering') throw new Error('Still rendering');
  if (state.status === 'snapshot') {
    const scroller = state.cardEl.querySelector('.snapshot-scroll');
    const image = scroller.querySelector('img');
    const width = image.naturalWidth;
    const height = state.rotated ? state.device.width : state.device.height;
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = width;
    cropCanvas.height = height;
    const top = Math.max(0,Math.min(image.naturalHeight-height, Math.round(scroller.scrollTop*width/scroller.clientWidth)));
    cropCanvas.getContext('2d').drawImage(image,0,-top);
    return {state,cropCanvas,width,height};
  }
  const canvas = document.getElementById('canvas');
  const bezel = state.cardEl.querySelector('.device-bezel');
  const {width, height} = state.device;
  const original = state.zoom;
  const zoom = Math.min(original, (canvas.clientWidth-20)/(state.rotated ? height : width),
    (canvas.clientHeight-20)/(state.rotated ? width : height));
  try {
    if (zoom < original) applyTempZoom(state, zoom);
    bezel.scrollIntoView({behavior:'instant', block:'center', inline:'center'});
    await sleep(Math.max(180, lastCapture + 550 - Date.now()));
    const tab = await chrome.tabs.getCurrent();
    if (!tab?.active || document.hidden || state.status === 'unconfirmed' || state.cardEl.querySelector('.frame-loading.visible')) {
      throw new Error('Preview unavailable');
    }
    const rect = bezel.getBoundingClientRect();
    const bounds = canvas.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom || rect.left < 0 || rect.right > innerWidth) {
      throw new Error('Preview outside capture area');
    }
    lastCapture = Date.now();
    const tabImg = await loadImage(await captureVisibleTabAsync());
    if (document.hidden || !(await chrome.tabs.getCurrent())?.active) throw new Error('Tab changed');
    const sx = tabImg.naturalWidth / innerWidth;
    const sy = tabImg.naturalHeight / innerHeight;
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = Math.round(rect.width*sx);
    cropCanvas.height = Math.round(rect.height*sy);
    cropCanvas.getContext('2d').drawImage(tabImg, -Math.round(rect.left*sx), -Math.round(rect.top*sy));
    return { state, cropCanvas, width: cropCanvas.width, height: cropCanvas.height };
  } finally {
    if (zoom < original) applyTempZoom(state, original);
  }
}

export async function captureFrameScreenshot(state) {
  if (state.status === 'unconfirmed') return notify('Open the site in a window or retry the preview first.');
  return runCapture(async () => {
    const {cropCanvas} = await cropFrame(state);
    const data = cropCanvas.toDataURL('image/png');
    downloadDataUrl(data, state.device.name.replace(/[^a-zA-Z0-9_-]/g, '_') + '.png');
    return data;
  });
}

export async function captureAllFrames(framesInput, currentUrl = '') {
  const stateList = [...framesInput.values()];
  if (stateList.some(s => s.status === 'unconfirmed')) return notify('Retry unavailable previews before capturing all devices.');
  if (!stateList.length) {
    notify('Add a device to capture a preview.');
    return null;
  }
  return runCapture(async () => {
    const realCrops = [];
    for (const state of stateList) realCrops.push(await cropFrame(state));
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const timestamp = new Date().toLocaleString();
    const filename = 'viewport-lab-comparison-' + Date.now() + '.png';
    const PADDING = 28, GAP = 24, BANNER_H = 74, LABEL_H = 46;
    if (currentUrl === new URL('../sample/index.html',import.meta.url).href) currentUrl = 'Sample site';
    // Stitch real captured crops
    const totalW = realCrops.reduce((acc, c) => acc + c.width + GAP, 0) - GAP + PADDING * 2;
    const maxH = Math.max(...realCrops.map(c => c.height + LABEL_H)) + BANNER_H + PADDING * 2;

    const masterCanvas = document.createElement('canvas');
    masterCanvas.width = totalW;
    masterCanvas.height = maxH;
    const ctx = masterCanvas.getContext('2d');

    // Canvas background
    ctx.fillStyle = isDark ? '#0d0d0f' : '#f5f5f7';
    ctx.fillRect(0, 0, totalW, maxH);

    // Banner
    renderTopBanner(ctx, totalW, BANNER_H, currentUrl, timestamp, stateList.length, isDark);

    let x = PADDING;
    for (const crop of realCrops) {
      const y = BANNER_H + PADDING;
      const w = crop.width;
      const h = crop.height;

      // Device card border & background
      ctx.fillStyle = isDark ? '#17171a' : '#ffffff';
      ctx.strokeStyle = isDark ? '#2a2a2f' : '#e2e2e6';
      ctx.lineWidth = 1;
      roundRect(ctx, x, y, w, h + LABEL_H, 10);
      ctx.fill();
      ctx.stroke();

      // Device card label header
      ctx.fillStyle = '#ba422d';
      roundRect(ctx, x, y, w, LABEL_H, { tl: 10, tr: 10, bl: 0, br: 0 });
      ctx.fill();

      // Label text
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px -apple-system, system-ui, sans-serif';
      ctx.fillText(crop.state.device.name, x + 14, y + 20);

      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = '11px -apple-system, system-ui, sans-serif';
      const actualW = crop.state.rotated ? crop.state.device.height : crop.state.device.width;
      const actualH = crop.state.rotated ? crop.state.device.width : crop.state.device.height;
      ctx.fillText(`${actualW} × ${actualH} · ${crop.state.device.dpr}x DPR`, x + 14, y + 36);

      // Cropped image
      ctx.drawImage(crop.cropCanvas, x, y + LABEL_H, w, h);

      x += w + GAP;
    }

    const data = masterCanvas.toDataURL('image/png');
    if (!data.startsWith('data:image/png')) throw new Error('Image exceeds canvas limits');
    downloadDataUrl(data, filename);
    return data;
  });
}

/** Render standard branded top banner for comparison export. */
function renderTopBanner(ctx, totalW, bannerH, url, timestamp, count, isDark) {
  ctx.fillStyle = isDark ? '#17171a' : '#ffffff';
  ctx.fillRect(0, 0, totalW, bannerH);

  ctx.strokeStyle = isDark ? '#2a2a2f' : '#e2e2e6';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, bannerH);
  ctx.lineTo(totalW, bannerH);
  ctx.stroke();

  // Logo + title
  ctx.fillStyle = '#ba422d';
  ctx.fillRect(24, 20, 8, 34);

  ctx.fillStyle = isDark ? '#f2f2f3' : '#17171a';
  ctx.font = 'bold 18px -apple-system, system-ui, sans-serif';
  ctx.fillText('Viewport Lab — Multi-Device Comparison', 42, 38);

  ctx.fillStyle = isDark ? '#9a9aa0' : '#6a6a70';
  ctx.font = '13px monospace';
  ctx.fillText(url ? `URL: ${url}` : 'No URL loaded', 42, 54);

  // Metadata right-aligned
  ctx.font = '12px -apple-system, system-ui, sans-serif';
  const metaText = `${count} devices · Captured ${timestamp}`;
  const metaWidth = ctx.measureText(metaText).width;
  ctx.fillText(metaText, Math.max(200, totalW - metaWidth - 28), 44);
}

/**
 * Draw a rectangle with rounded corners on 2D context.
 */
function roundRect(ctx, x, y, w, h, r) {
  const radius = typeof r === 'number'
    ? { tl: r, tr: r, bl: r, br: r }
    : { tl: r?.tl ?? 0, tr: r?.tr ?? 0, bl: r?.bl ?? 0, br: r?.br ?? 0 };
  ctx.beginPath();
  ctx.moveTo(x + radius.tl, y);
  ctx.lineTo(x + w - radius.tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius.tr);
  ctx.lineTo(x + w, y + h - radius.br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius.br, y + h);
  ctx.lineTo(x + radius.bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius.bl);
  ctx.lineTo(x, y + radius.tl);
  ctx.quadraticCurveTo(x, y, x + radius.tl, y);
  ctx.closePath();
}

/** Backwards-compatibility alias */
export const screenshotAll = captureAllFrames;
