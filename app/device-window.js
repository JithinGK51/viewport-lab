import { buildDeviceConfig, dispatchConfigToIframe } from './modules/uaSpoof.js';

const params = new URLSearchParams(location.search);
const targetUrl = params.get('url') || '';
const deviceName = params.get('name') || 'iPhone 16 Pro';
const width = Math.max(200, parseInt(params.get('width') || '402', 10) || 402);
const height = Math.max(200, parseInt(params.get('height') || '874', 10) || 874);
const dpr = parseFloat(params.get('dpr') || '3') || 3;
const rotated = params.get('rotated') === '1';
const floating = params.get('floating') === '1';

if (floating) {
  document.documentElement.dataset.floating = 'true';
}

const device = { name: deviceName, width, height, dpr };
const config = buildDeviceConfig(device);

const shell = document.getElementById('device-shell');
const screenEl = document.getElementById('device-screen');
const iframe = document.getElementById('preview-frame');
const timeEl = document.getElementById('status-time');
const floatingControls = document.getElementById('floating-controls');
const floatingSidebar = document.getElementById('floating-sidebar');
const floatingClose = document.getElementById('floating-close');

if (floating && floatingControls) {
  floatingControls.hidden = false;
  let currentWindowId = null;
  let sidePanelOpen = false;

  const syncSidebarButtonState = (open) => {
    sidePanelOpen = !!open;
    if (!floatingSidebar) return;
    floatingSidebar.setAttribute('aria-pressed', String(sidePanelOpen));
    floatingSidebar.title = sidePanelOpen ? 'Close side panel' : 'Open side panel';
    floatingSidebar.setAttribute('aria-label', floatingSidebar.title);
  };

  const refreshSidebarState = async () => {
    if (!globalThis.chrome?.windows?.getCurrent) return;
    try {
      const win = await chrome.windows.getCurrent();
      currentWindowId = win?.id ?? null;
      if (!currentWindowId || !chrome.runtime?.sendMessage) return;
      try {
        const res = await chrome.runtime.sendMessage({ type: 'VLAB_PING_SIDEBAR', windowId: currentWindowId });
        if (res && typeof res.open === 'boolean') {
          syncSidebarButtonState(res.open);
          return;
        }
      } catch {}
      syncSidebarButtonState(false);
    } catch {}
  };
  refreshSidebarState();
  window.addEventListener('focus', refreshSidebarState);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshSidebarState();
  });

  if (globalThis.chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender) => {
      if (sender.id !== chrome.runtime.id || msg?.type !== 'VLAB_SIDEBAR_STATE') return;
      if (!currentWindowId || !msg.windowId || msg.windowId === currentWindowId) {
        syncSidebarButtonState(!!msg.open);
      }
    });
  }

  floatingSidebar?.addEventListener('click', () => {
    if (sidePanelOpen) {
      syncSidebarButtonState(false);
      if (currentWindowId && globalThis.chrome?.sidePanel?.close) {
        chrome.sidePanel.close({ windowId: currentWindowId }).catch(() => {});
      }
      globalThis.chrome?.runtime?.sendMessage?.({
        type: 'VLAB_CLOSE_SIDEBAR',
        ...(currentWindowId ? { windowId: currentWindowId } : {})
      }).catch?.(() => {});
      return;
    }

    if (currentWindowId && globalThis.chrome?.sidePanel?.open) {
      syncSidebarButtonState(true);
      chrome.sidePanel.open({ windowId: currentWindowId }).catch(() => {
        syncSidebarButtonState(false);
        globalThis.chrome?.runtime?.sendMessage?.({ type: 'VLAB_OPEN_SIDEBAR' }).catch?.(() => {});
      });
      return;
    }

    globalThis.chrome?.runtime?.sendMessage?.({ type: 'VLAB_OPEN_SIDEBAR' }).catch?.(() => {});
  });
  floatingClose?.addEventListener('click', () => {
    window.parent?.postMessage({ type: 'VLAB_CLOSE_FLOATING' }, '*');
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      window.parent?.postMessage({ type: 'VLAB_CLOSE_FLOATING' }, '*');
    }
  });
  const dragTargets = [shell, document.getElementById('status-bar'), document.getElementById('home-indicator')];
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  for (const target of dragTargets) {
    target?.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#floating-controls') || e.target.closest('#preview-frame')) return;
      dragging = true;
      lastX = e.screenX;
      lastY = e.screenY;
      target.setPointerCapture?.(e.pointerId);
    });
  }
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.screenX - lastX;
    const dy = e.screenY - lastY;
    lastX = e.screenX;
    lastY = e.screenY;
    if (dx || dy) {
      window.parent?.postMessage({ type: 'VLAB_DRAG_FLOATING', dx, dy }, '*');
    }
  });
  window.addEventListener('pointerup', () => { dragging = false; });
  window.addEventListener('pointercancel', () => { dragging = false; });
}

function detectKind(name, w) {
  const lower = name.toLowerCase();
  if (lower.includes('ipad') || lower.includes('tablet')) return 'tablet';
  if (lower.includes('pixel') || lower.includes('galaxy') || lower.includes('android')) return 'android';
  if (lower.includes('iphone') || lower.includes('ios')) return 'iphone';
  if (w >= 1100) return 'desktop';
  if (w >= 600) return 'tablet';
  return 'iphone';
}

const kind = detectKind(deviceName, rotated ? height : width);
shell.dataset.kind = kind;
shell.dataset.rotated = rotated ? 'true' : 'false';

const vpW = rotated ? height : width;
const vpH = rotated ? width : height;
screenEl.style.setProperty('--vp-w', `${vpW}px`);
screenEl.style.setProperty('--vp-h', `${vpH}px`);
document.title = `${deviceName} (${vpW}×${vpH}) — Viewport Lab`;

function updateClock() {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  timeEl.textContent = `${h}:${m}`;
}
updateClock();
setInterval(updateClock, 30000);

function fitShellToWindow() {
  shell.style.transform = '';
  const availW = Math.max(100, window.innerWidth - 24);
  const availH = Math.max(100, window.innerHeight - 24);
  const rect = shell.getBoundingClientRect();
  const scale = Math.min(1, availW / rect.width, availH / rect.height);
  if (scale < 0.995) {
    shell.style.transform = `scale(${scale})`;
  }
}

window.addEventListener('resize', fitShellToWindow);
fitShellToWindow();

window.addEventListener('message', (event) => {
  if (event.source !== iframe.contentWindow) return;
  if (event.data?.type === 'VLAB_FRAME_READY') {
    dispatchConfigToIframe(iframe, config);
  }
});

iframe.addEventListener('load', () => {
  dispatchConfigToIframe(iframe, config);
});

if (targetUrl && /^(https?|file):\/\//i.test(targetUrl)) {
  iframe.title = `${deviceName} preview`;
  iframe.src = targetUrl;
}
