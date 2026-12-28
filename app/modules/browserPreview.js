// A real top-level page can work even when the origin disallows framing.
// Track only windows opened by this workspace, never redirect a user's tab.
import { t } from './i18n.js';

const previews = new Map();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export function dimensions(state) {
  const {width, height} = state.device;
  return state.rotated ? {width:height, height:width} : {width, height};
}

async function findPreview(entry) {
  if (!entry) return;
  try {
    const win = await chrome.windows.get(entry.windowId, {populate:true});
    if (win.type === 'popup' && win.tabs.length === 1 && win.tabs[0].id === entry.tabId) return win;
  } catch { /* Already closed. */ }
}

function displaySize(state, entry, tab) {
  if (previews.get(state.id) !== entry) return;
  const info = state.cardEl.querySelector('.window-size');
  info.textContent = tab?.width && tab?.height
    ? t('windowSize','Window') + ' ' + tab.width + ' \u00d7 ' + tab.height
    : '';
  const label = state.cardEl.querySelector('.launch-label');
  label.dataset.i18n = tab ? 'focusWindow' : 'openWindow';
  label.textContent = tab
    ? t('focusWindow','Focus window') : t('openWindow','Open window');
}

globalThis.chrome?.windows?.onRemoved?.addListener(id => {
  for (const [key,entry] of previews) {
    if (entry.windowId !== id) continue;
    displaySize(entry.state,entry,null);
    previews.delete(key);
  }
});

export function forgetPreview(state) {
  const entry = previews.get(state.id);
  if (!entry) return;
  displaySize(state,entry,null);
  previews.delete(state.id);
}

function setLaunchActive(state, active) {
  const buttons = [
    state?.cardEl?.querySelector('[data-action="window"]'),
    document.getElementById('launch'),
    document.getElementById('floating-device-btn')
  ].filter(Boolean);
  const label = active ? 'Hide floating device' : 'Show floating device';
  for (const btn of buttons) {
    btn.classList.toggle('active', !!active);
    btn.setAttribute('aria-pressed', String(!!active));
    btn.title = label;
    btn.setAttribute('aria-label', label);
    if (btn.hasAttribute('data-tooltip')) {
      btn.setAttribute('data-tooltip', label);
    }
  }
}

export function toggleLocalFloatingDevice(device, rotated, url, state = null) {
  const FLOAT_ID = 'vlab-floating-device';
  const existing = document.getElementById(FLOAT_ID);
  if (existing) {
    existing.remove();
    setLaunchActive(state, false);
    return false;
  }
  const params = new URLSearchParams({
    url,
    name: device?.name || 'iPhone 16 Pro',
    width: String(device?.width || 402),
    height: String(device?.height || 874),
    dpr: String(device?.dpr || 3),
    rotated: rotated ? '1' : '0',
    floating: '1'
  });
  const frameUrl = globalThis.chrome?.runtime?.getURL
    ? chrome.runtime.getURL(`app/device-window.html?${params.toString()}`)
    : new URL(`../device-window.html?${params.toString()}`, import.meta.url).href;
  const vpW = rotated ? (device?.height || 874) : (device?.width || 402);
  const vpH = rotated ? (device?.width || 402) : (device?.height || 874);
  const hostW = vpW + 44;
  const hostH = vpH + 92;
  const scale = Math.min(0.75, (window.innerWidth - 32) / hostW, (window.innerHeight - 32) / hostH);
  const boxW = Math.round(hostW * scale);
  const boxH = Math.round(hostH * scale);

  const frame = document.createElement('iframe');
  frame.id = FLOAT_ID;
  frame.src = frameUrl;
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
      setLaunchActive(state, false);
    } else if (e.data?.type === 'VLAB_DRAG_FLOATING') {
      posX = Math.max(0, Math.min(window.innerWidth - 80, posX + (e.data.dx || 0)));
      posY = Math.max(0, Math.min(window.innerHeight - 80, posY + (e.data.dy || 0)));
      frame.style.left = `${posX}px`;
      frame.style.top = `${posY}px`;
    }
  };
  window.addEventListener('message', onMsg);
  document.body.appendChild(frame);
  setLaunchActive(state, true);
  return true;
}

const isSidebar = typeof location !== 'undefined' && location.pathname.endsWith('/sidebar.html');

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!isSidebar && msg?.type === 'VLAB_TOGGLE_FLOATING_ON_PAGE' && sender.id === chrome.runtime.id) {
      const open = toggleLocalFloatingDevice(msg.device, msg.rotated, msg.url);
      reply({ open });
      return true;
    }
  });
}

export async function openPreview(state, url) {
  if (!/^(https?|file):\/\//i.test(url) || state.opening) return;
  if (globalThis.chrome?.runtime?.sendMessage && /^https?:\/\//i.test(url)) {
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'VLAB_OPEN_FLOATING_DEVICE',
        url,
        device: state.device,
        rotated: !!state.rotated
      });
      if (res?.handled) {
        setLaunchActive(state, res.open);
        return;
      }
    } catch {}
  }
  if (isSidebar) return;
  toggleLocalFloatingDevice(state.device, state.rotated, url, state);
  return;
  const {width,height} = dimensions(state);
  const params = new URLSearchParams({
    url,
    name: state.device.name,
    width: String(state.device.width),
    height: String(state.device.height),
    dpr: String(state.device.dpr || 1),
    rotated: state.rotated ? '1' : '0'
  });
  const previewUrl = globalThis.chrome?.runtime?.getURL
    ? chrome.runtime.getURL(`app/device-window.html?${params.toString()}`)
    : new URL(`../device-window.html?${params.toString()}`, import.meta.url).href;
  const padW = width < 1100 ? 48 : 44;
  const padH = width < 1100 ? 64 : 56;
  const targetW = width + padW;
  const targetH = height + padH;
  if (!globalThis.chrome?.windows?.create) {
    window.open(previewUrl,'_blank','noopener,popup,width='+Math.min(targetW,screen.availWidth)+',height='+Math.min(targetH,screen.availHeight));
    return;
  }
  state.opening = true;
  try {
    let entry = previews.get(state.id);
    let win = await findPreview(entry);
    const bounds = {
      width:Math.min(targetW,screen.availWidth),
      height:Math.min(targetH,screen.availHeight)
    };
    if (!win) {
      win = await chrome.windows.create({type:'popup',url:previewUrl,focused:true,...bounds});
      entry = {windowId:win.id, tabId:win.tabs[0].id, state};
      if (state.url !== url || !state.cardEl.isConnected) return;
      previews.set(state.id,entry);
    } else {
      await chrome.windows.update(win.id,{focused:true});
    }
    // Window bounds include browser chrome. Correct from measured tab bounds.
    for (let n=0;n<3;n++) {
      await delay(180);
      win = await findPreview(entry);
      if (!win || previews.get(state.id) !== entry) return;
      const tab = win.tabs[0];
      displaySize(state,entry,tab);
      if (n===2 || !tab.width || !tab.height || win.state !== 'normal') return;
      const w = Math.min(screen.availWidth, win.width + targetW - tab.width);
      const h = Math.min(screen.availHeight, win.height + targetH - tab.height);
      if (w===win.width && h===win.height) return;
      await chrome.windows.update(win.id,{width:w,height:h});
    }
  } catch {
    const info = state.cardEl.querySelector('.window-size');
    info.textContent = t('windowFailed','Window unavailable. Try a new tab.');
  } finally {
    state.opening = false;
  }
}

export function openTab(url) {
  if (!/^(https?|file):\/\//i.test(url)) return;
  if (globalThis.chrome?.tabs?.create) return chrome.tabs.create({url});
  window.open(url,'_blank','noopener');
}
