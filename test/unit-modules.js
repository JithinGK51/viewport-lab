/**
 * test/unit-modules.js — Runtime behavioral tests for modules in node environment.
 */

const assert = require('assert');

function createMockElement(tag) {
  const children = [];
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    dataset: {},
    style: { setProperty: () => {}, display: '' },
    value: '',
    children,
    classList: {
      classes: new Set(),
      add(c) { this.classes.add(c); },
      remove(c) { this.classes.delete(c); },
      contains(c) { return this.classes.has(c); },
      toggle(c, force) {
        if (force !== undefined) {
          force ? this.classes.add(c) : this.classes.delete(c);
        } else {
          this.contains(c) ? this.classes.delete(c) : this.classes.add(c);
        }
      }
    },
    setAttribute: () => {},
    removeAttribute: () => {},
    appendChild: (child) => { children.push(child); child.parentElement = el; return child; },
    removeChild: (child) => {
      const idx = children.indexOf(child);
      if (idx !== -1) children.splice(idx, 1);
      child.parentElement = null;
      return child;
    },
    remove: function() {
      if (this.parentElement) {
        this.parentElement.removeChild(this);
      }
    },
    click: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelector: () => createMockElement('div'),
    querySelectorAll: (sel) => {
      if (sel === '.device-card') {
        return children.filter(c => c.classList && c.classList.contains('device-card'));
      }
      return [];
    },
    getContext: () => ({
      fillRect: () => {},
      fillText: () => {},
      measureText: () => ({ width: 50 }),
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
      fill: () => {},
      quadraticCurveTo: () => {},
      closePath: () => {},
      drawImage: () => {}
    }),
    toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  };
  return el;
}

const mockElements = {
  canvas: createMockElement('div'),
  'empty-state': createMockElement('div'),
  'url-input': createMockElement('input')
};

global.window = {
  innerWidth: 1920,
  innerHeight: 1080,
  devicePixelRatio: 1,
  location: { pathname: '/index.html' },
  __VLAB_TEST_ENV__: true,
  addEventListener: () => {},
  removeEventListener: () => {}
};
global.document = {
  body: createMockElement('body'),
  documentElement: {
    getAttribute: () => 'dark',
    setAttribute: () => {},
    removeAttribute: () => {},
    dataset: {},
    dir: 'ltr',
    clientWidth: 1920,
    clientHeight: 1080,
    scrollHeight: 2000,
    scrollWidth: 1920
  },
  getElementById: (id) => mockElements[id] || null,
  querySelectorAll: () => [],
  createElement: createMockElement,
  addEventListener: () => {}
};
global.localStorage = {
  store: {},
  getItem(k) { return this.store[k] || null; },
  setItem(k, v) { this.store[k] = String(v); },
  removeItem(k) { delete this.store[k]; }
};

global.fetch = async (url) => {
  const fs = require('fs');
  const { fileURLToPath } = require('url');
  try {
    const urlStr = String(url);
    const filePath = urlStr.startsWith('file:') ? fileURLToPath(urlStr) : urlStr;
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf8');
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(data)
      };
    }
  } catch (e) {}
  return { ok: false, status: 404, json: async () => ({}) };
};

async function runUnitTests() {
  console.log('--- Unit Testing Modules ---');

  // 1. Test uaSpoof
  const uaSpoof = await import('../app/modules/uaSpoof.js');
  const iPhoneConfig = uaSpoof.buildDeviceConfig({ name: 'iPhone 16 Pro', width: 402, height: 874, dpr: 3 });
  assert(iPhoneConfig.platform === 'iPhone', 'iPhone platform must be iPhone');
  assert(iPhoneConfig.touch === true, 'iPhone touch must be true');
  assert(iPhoneConfig.dpr === 3, 'iPhone DPR must be 3');
  assert(iPhoneConfig.ua.includes('iPhone'), 'iPhone UA must contain iPhone');

  const androidConfig = uaSpoof.buildDeviceConfig({ name: 'Pixel 6 Pro', width: 412, height: 892, dpr: 3.5 });
  assert(androidConfig.platform.includes('Linux'), 'Android platform must be Linux');
  assert(androidConfig.touch === true, 'Android touch must be true');
  assert(androidConfig.dpr === 3.5, 'Android DPR must be 3.5');

  const tabletConfig = uaSpoof.buildDeviceConfig({ name: 'iPad Air', width: 820, height: 1180, dpr: 2 });
  assert(tabletConfig.platform === 'iPad', 'Tablet platform must be iPad');
  assert(tabletConfig.touch === true, 'Tablet touch must be true');

  const desktopConfig = uaSpoof.buildDeviceConfig({ name: 'Laptop (1440x900)', width: 1440, height: 900, dpr: 1 });
  assert(desktopConfig.platform === 'Win32', 'Desktop platform must be Win32');
  assert(desktopConfig.touch === false, 'Desktop touch must be false');
  console.log('✅ uaSpoof tests passed');

  // 2. Test storage fallback
  const storage = await import('../app/modules/storage.js');
  const settings = await storage.loadSettings();
  assert(settings.theme === 'dark', 'Default theme is dark');
  assert(settings.language === 'en', 'Default language is en');

  await storage.saveSettings({ language: 'es', theme: 'light' });
  const updatedSettings = await storage.loadSettings();
  assert(updatedSettings.language === 'es', 'Persisted language should be es');
  assert(updatedSettings.theme === 'light', 'Persisted theme should be light');

  // URL history operations
  await storage.pushUrlHistory('https://viewportlab.dev/test1');
  await storage.pushUrlHistory('https://viewportlab.dev/test2');
  let hSettings = await storage.loadSettings();
  assert(hSettings.urlHistory[0] === 'https://viewportlab.dev/test2', 'Pushed URL is first in history');
  await storage.removeUrlHistory('https://viewportlab.dev/test2');
  hSettings = await storage.loadSettings();
  assert(!hSettings.urlHistory.includes('https://viewportlab.dev/test2'), 'removeUrlHistory removes target URL');
  assert(hSettings.urlHistory.includes('https://viewportlab.dev/test1'), 'Other URLs preserved');
  await storage.clearUrlHistory();
  hSettings = await storage.loadSettings();
  assert(hSettings.urlHistory.length === 0, 'clearUrlHistory empties history array');
  console.log('✅ storage fallback tests passed');

  // 3. Test deviceManager
  const deviceManager = await import('../app/modules/deviceManager.js');
  await deviceManager.loadDeviceLibrary();
  const allDevices = deviceManager.getAllDevices();
  assert(allDevices.length >= 15, `Loaded ${allDevices.length} devices via fallback`);

  const searchResults = deviceManager.searchDevices('pixel');
  assert(searchResults.length >= 2, 'Search for pixel returns results');
  assert(searchResults[0].device.name.toLowerCase().includes('pixel'), 'Search result contains pixel');

  const favResult = await deviceManager.toggleFavorite('iPhone 16 Pro');
  assert(favResult === true, 'iPhone 16 Pro favorited');
  assert(deviceManager.isFavorite('iPhone 16 Pro') === true, 'isFavorite returns true');
  await deviceManager.toggleFavorite('iPhone 16 Pro');
  assert(deviceManager.isFavorite('iPhone 16 Pro') === false, 'isFavorite returns false after toggle');
  console.log('✅ deviceManager tests passed');

  // 4. Test frameRenderer
  const frameRenderer = await import('../app/modules/frameRenderer.js');
  assert(mockElements['empty-state'].classList.contains('hidden') === false, 'empty-state is not hidden before frames added');
  assert(mockElements['empty-state'].style.display === '', 'empty-state display is not none before frames added');

  const f1 = frameRenderer.addFrame({ name: 'iPhone 16 Pro', width: 402, height: 874, dpr: 3 });
  assert(typeof f1 === 'string', 'addFrame returns frame ID');
  assert(frameRenderer.frameCount() === 1, 'frameCount is 1');
  assert(frameRenderer.getActiveFrameId() === f1, 'Active frame ID is f1');
  assert(mockElements['empty-state'].classList.contains('hidden') === true, 'empty-state is strictly hidden after adding frame');
  assert(mockElements['empty-state'].style.display === 'none', 'empty-state display is none after adding frame');

  const f2 = frameRenderer.addFrame({ name: 'Pixel 6 Pro', width: 412, height: 892, dpr: 3.5 });
  assert(frameRenderer.frameCount() === 2, 'frameCount is 2');
  assert(frameRenderer.getActiveFrameId() === f2, 'Active frame ID is f2 after add');

  // Test active frame switching
  frameRenderer.setActiveFrame(f1);
  assert(frameRenderer.getActiveFrameId() === f1, 'Active frame switched back to f1');

  frameRenderer.switchActiveFrameDevice({ name: 'iPad Air', width: 820, height: 1180, dpr: 2 });
  const activeState = frameRenderer.getActiveFrameState();
  assert(activeState.device.name === 'iPad Air', 'Active frame device is now iPad Air');
  assert(activeState.device.width === 820, 'Active frame width is 820');
  assert(activeState.cardEl.querySelector('.frame-toolbar').classList.contains('compact') === false, 'iPad Air toolbar is not compact');

  // Test switchAllFramesDevice
  frameRenderer.switchAllFramesDevice({ name: 'Laptop (1440x900)', width: 1440, height: 900, dpr: 1 });
  const frames = frameRenderer.getFrames();
  for (const [, s] of frames) {
    assert(s.device.name === 'Laptop (1440x900)', 'All frames switched to Laptop');
  }

  // Test removeFrame
  frameRenderer.removeFrame(f1);
  assert(frameRenderer.frameCount() === 1, 'frameCount is 1 after removal');
  assert(frameRenderer.getActiveFrameId() === f2, 'Active frame transferred to f2');

  frameRenderer.removeFrame(f2);
  assert(frameRenderer.frameCount() === 0, 'frameCount is 0 after clearing');
  assert(mockElements['empty-state'].classList.contains('hidden') === false, 'empty-state is restored when all frames removed');
  assert(mockElements['empty-state'].style.display === '', 'empty-state display is restored when all frames removed');

  // Test switchAllFramesDevice when 0 frames exist (should add a frame)
  const autoAddedId = frameRenderer.switchAllFramesDevice({ name: 'Desktop (1280x800)', width: 1280, height: 800, dpr: 1 });
  assert(typeof autoAddedId === 'string', 'switchAllFramesDevice adds frame when count is 0');
  assert(frameRenderer.frameCount() === 1, 'frameCount is 1 after auto-add');
  const autoFrameState = frameRenderer.getActiveFrameState();
  assert(autoFrameState.device.width === 1280, 'Auto-added frame width is 1280');
  assert(autoFrameState.cardEl.innerHTML.includes('data-action="switch-device"'), 'Frame label has data-action="switch-device"');
  assert(!autoFrameState.cardEl.innerHTML.includes('data-action="quick-switch" aria-label="Switch device"'), 'Quick switch icon button cleanly removed from toolbar');
  assert(!autoFrameState.cardEl.innerHTML.includes('class="frame-quick-switch-menu"'), 'frame-quick-switch-menu cleanly removed from frame markup');
  assert(typeof frameRenderer.onDeviceSwitchRequest === 'function', 'onDeviceSwitchRequest is exported');

  let switchRequested = null;
  frameRenderer.onDeviceSwitchRequest((fId, btn) => {
    switchRequested = { fId, btn };
  });
  assert(typeof switchRequested === 'object', 'onDeviceSwitchRequest handler wired');

  // Test frame serialization & restoration
  const serialized = frameRenderer.serializeFrames();
  assert(Array.isArray(serialized) && serialized.length === 1, 'serializeFrames returns array of active frames');
  assert(serialized[0].device.name === 'Desktop (1280x800)', 'serialized device name matches');
  assert(typeof serialized[0].zoom === 'number', 'serialized zoom is number');

  frameRenderer.clearAllFrames();
  assert(frameRenderer.frameCount() === 0, 'clearAllFrames empties canvas');

  const restored = frameRenderer.restoreSavedFrames([
    { device: { name: 'iPhone 16 Pro', width: 402, height: 874, dpr: 3 }, zoom: 1.0, rotated: false },
    { device: { name: 'Pixel 6 Pro', width: 412, height: 892, dpr: 3.5 }, zoom: 0.9, rotated: true }
  ]);
  assert(restored.length === 2, 'restoreSavedFrames restores 2 frames');
  assert(frameRenderer.frameCount() === 2, 'frameCount is 2 after restore');
  const allCurrent = Array.from(frameRenderer.getFrames().values());
  assert(allCurrent[0].device.name === 'iPhone 16 Pro' && allCurrent[0].zoom === 1.0, 'Restored frame 1 has zoom 100%');
  assert(allCurrent[1].device.name === 'Pixel 6 Pro' && allCurrent[1].zoom === 0.9 && allCurrent[1].rotated === true, 'Restored frame 2 has zoom 90% and rotated true');

  const idsToSwap = Array.from(frameRenderer.getFrames().keys());
  assert(frameRenderer.reorderFrameCards(idsToSwap[0], idsToSwap[1]) === true, 'reorderFrameCards swaps two cards');
  const reordered = frameRenderer.serializeFrames();
  assert(reordered[0].device.name === 'Pixel 6 Pro' && reordered[1].device.name === 'iPhone 16 Pro', 'serializeFrames reflects swapped card order');
  console.log('✅ frameRenderer tests passed');

  // 5. Test i18n
  const i18n = await import('../app/modules/i18n.js');
  await i18n.initI18n('en');
  assert(i18n.getCurrentLanguage() === 'en', 'Active language is en');
  assert(i18n.t('quickSwitch') === 'Quick Switch', 'quickSwitch in en is Quick Switch');
  assert(i18n.t('switchMode') === 'Switch', 'switchMode in en is Switch');
  assert(global.document.documentElement.dir === 'ltr', 'en direction is ltr');

  await i18n.setLanguage('ar');
  assert(i18n.getCurrentLanguage() === 'ar', 'Active language is ar');
  assert(global.document.documentElement.dir === 'rtl', 'ar direction is rtl');

  await i18n.setLanguage('en');
  assert(global.document.documentElement.dir === 'ltr', 'reset direction is ltr');
  console.log('✅ i18n module tests passed');

  // 6. Test screenshotManager zoom restoration
  const screenshotManager = await import('../app/modules/screenshotManager.js');
  const testCard = frameRenderer.getActiveFrameState();
  const initialZoom = testCard.zoom;
  // Trigger capture fallback
  await screenshotManager.captureFrameScreenshot(testCard, 'https://example.com');
  assert(testCard.zoom === initialZoom, 'Frame zoom is preserved after screenshot capture');
  console.log('✅ screenshotManager zoom preservation tests passed');

  // 7. Test background.js Active Tab URL Validation
  const background = require('../background.js');
  assert(typeof background.isValidTargetUrl === 'function', 'isValidTargetUrl is a function');
  assert(background.isValidTargetUrl('https://example.com') === true, 'https is valid target URL');
  assert(background.isValidTargetUrl('http://localhost:3000') === true, 'http localhost is valid target URL');
  assert(background.isValidTargetUrl('file:///C:/Users/test.html') === true, 'file URL is valid target URL');
  assert(background.isValidTargetUrl('chrome://extensions') === false, 'chrome:// is not a valid target URL');
  assert(background.isValidTargetUrl('chrome-extension://lnkoeooccmjlpddbagpelkghnf/app/index.html') === false, 'chrome-extension:// is not a valid target URL');
  assert(background.isValidTargetUrl('edge://settings') === false, 'edge:// is not a valid target URL');
  assert(background.isValidTargetUrl('about:blank') === false, 'about:blank is not a valid target URL');
  assert(background.isValidTargetUrl('javascript:alert(1)') === false, 'javascript: is not a valid target URL');
  assert(background.isValidTargetUrl('') === false, 'empty string is not a valid target URL');
  assert(background.isValidTargetUrl(null) === false, 'null is not a valid target URL');
  assert(background.isValidTargetUrl(undefined) === false, 'undefined is not a valid target URL');
  console.log('✅ background active tab URL validation tests passed');

  // 8. Test app.js URL Routing, Normalization & Auto-add Presets
  const app = await import('../app/app.js');

  // Normalization
  assert(app.normalizeUrl('example.com') === 'https://example.com', 'example.com normalized to https');
  assert(app.normalizeUrl('localhost:3000') === 'http://localhost:3000', 'localhost:3000 normalized to http');
  assert(app.normalizeUrl('127.0.0.1:8080') === 'http://127.0.0.1:8080', '127.0.0.1:8080 normalized to http');
  assert(app.normalizeUrl('[::1]:3000') === 'http://[::1]:3000', 'IPv6 [::1]:3000 normalized to http');
  assert(app.normalizeUrl('http://mysite.org') === 'http://mysite.org', 'http://mysite.org kept as is');
  assert(app.normalizeUrl('https://mysite.org') === 'https://mysite.org', 'https://mysite.org kept as is');
  assert(app.normalizeUrl('file:///C:/index.html') === 'file:///C:/index.html', 'file URL kept as is');
  assert(app.normalizeUrl('') === '', 'empty url returns empty string');

  // Location Parsing & Nested Query Preservation
  assert(app.getUrlFromLocation({ search: '?url=https%3A%2F%2Fgoogle.com%2Fsearch%3Fq%3Dtest', hash: '' }) === 'https://google.com/search?q=test', 'decodes url from search params');
  assert(app.getUrlFromLocation({ search: '?url=https://example.com/search?q=foo&bar=baz', hash: '' }) === 'https://example.com/search?q=foo&bar=baz', 'preserves nested query params in raw url param');
  assert(app.getUrlFromLocation({ search: '', hash: '#url=https%3A%2F%2Fexample.org' }) === 'https://example.org', 'decodes url from hash params');
  assert(app.getUrlFromLocation({ search: '', hash: '#url=https://site.org/app?view=detail&tab=1' }) === 'https://site.org/app?view=detail&tab=1', 'preserves nested query params in hash param');
  assert(app.getUrlFromLocation({ search: '?url=http%3A%2F%2Flocalhost%3A5000%2Fclient%2F%3Fview%3Ddashboard', hash: '' }) === 'http://localhost:5000/client/?view=dashboard', 'decodes localhost:5000 dashboard url');
  assert(app.getUrlFromLocation({ search: '?url=http://localhost:5000/client/?view=dashboard', hash: '' }) === 'http://localhost:5000/client/?view=dashboard', 'decodes unencoded localhost:5000 dashboard url');
  assert(app.isValidTargetUrl('http://localhost:5000/client/?view=dashboard') === true, 'localhost dashboard is valid target URL');
  assert(app.getUrlFromLocation({ search: '', hash: '' }) === null, 'returns null when no url param');
  assert(app.getUrlFromLocation(null) === null, 'returns null for null location');

  // Auto-add Initial Devices
  frameRenderer.clearAllFrames();
  assert(frameRenderer.frameCount() === 0, 'frameCount is 0 after clearing');
  const addedInitial = app.autoAddInitialDevices();
  assert(addedInitial.length === 3, 'autoAddInitialDevices adds 3 standard devices');
  assert(frameRenderer.frameCount() === 3, 'frameCount is 3 after autoAddInitialDevices');
  assert(mockElements['empty-state'].classList.contains('hidden') === true, 'empty-state is hidden after autoAddInitialDevices');
  assert(mockElements['empty-state'].style.display === 'none', 'empty-state display is none after autoAddInitialDevices');

  // Verify calling it again when frames exist is a no-op
  const secondAdd = app.autoAddInitialDevices();
  assert(secondAdd.length === 0, 'autoAddInitialDevices does nothing when frames exist');
  assert(frameRenderer.frameCount() === 3, 'frameCount remains 3');

  // Test handleIncomingUrl
  frameRenderer.clearAllFrames();
  assert(frameRenderer.frameCount() === 0, 'frameCount is 0');
  await app.handleIncomingUrl('https://example.com/demo');
  assert(mockElements['url-input'].value === 'https://example.com/demo', 'url-input updated with incoming URL');
  assert(frameRenderer.frameCount() === 3, 'frames auto-added on incoming URL');
  assert(frameRenderer.getCurrentUrl() === 'https://example.com/demo', 'currentUrl loaded in all frames');
  assert(mockElements['empty-state'].classList.contains('hidden') === true, 'empty-state hidden');
  assert(mockElements['empty-state'].style.display === 'none', 'empty-state display none');

  // Test incoming URL when frames already exist
  await app.handleIncomingUrl('https://updated-site.com');
  assert(mockElements['url-input'].value === 'https://updated-site.com', 'url-input updated');
  assert(frameRenderer.frameCount() === 3, 'frameCount unchanged when frames already exist');
  assert(frameRenderer.getCurrentUrl() === 'https://updated-site.com', 'all frames updated to new URL');

  console.log('✅ app.js URL routing & auto-frame loading tests passed');

  // 9. Test background.js handleActionClick Full Lifecycle & Worker Resumption
  let createdTabUrl = null;
  let sentMessages = [];
  let updatedTabInfo = [];
  let existingTabs = [];
  let tabIdCounter = 100;

  global.chrome = {
    runtime: {
      async sendMessage(msg) {
        sentMessages.push({id:msg.targetTabId,msg});
        return {accepted:true};
      },
      getURL: (path) => `chrome-extension://test-ext-id/${path}`
    },
    tabs: {
      async create(info) {
        createdTabUrl = info.url;
        const newTab = { id: ++tabIdCounter, url: info.url, active: info.active, windowId: 1 };
        existingTabs.push(newTab);
        return newTab;
      },
      async get(id) {
        return existingTabs.find(t => t.id === id) || null;
      },
      async query(queryInfo) {
        if (queryInfo && queryInfo.active && queryInfo.currentWindow) {
          return existingTabs.filter(t => t.active);
        }
        return existingTabs;
      },
      async update(id, updateInfo) {
        updatedTabInfo.push({ id, updateInfo });
        const t = existingTabs.find(tab => tab.id === id);
        if (t) Object.assign(t, updateInfo);
        return t;
      },
      async sendMessage(id, msg) {
        if (msg._fail) throw new Error('Could not establish connection. Receiving end does not exist.');
        sentMessages.push({ id, msg });
        return { success: true };
      }
    },
    windows: {
      async update() {}
    }
  };

  // Scenario 9A: App tab does not exist yet -> create tab with ?url=
  background.setAppTabId(null);
  existingTabs = [];
  sentMessages = [];
  updatedTabInfo = [];
  createdTabUrl = null;

  await background.handleActionClick({ id: 1, url: 'https://news.ycombinator.com', active: true });
  assert(createdTabUrl && createdTabUrl.includes('app/index.html?url=https%3A%2F%2Fnews.ycombinator.com'), 'handleActionClick creates tab with encoded url');
  const appTabId = background.getAppTabId();
  assert(appTabId !== null, 'background sets appTabId');

  // Scenario 9B: App tab exists in memory -> focus and sendMessage
  sentMessages = [];
  updatedTabInfo = [];
  await background.handleActionClick({ id: 2, url: 'https://github.com/trending', active: true });
  assert(sentMessages.length === 1, 'message sent to existing app tab');
  assert(sentMessages[0].id === appTabId, 'message sent to correct appTabId');
  assert(sentMessages[0].msg.type === 'VLAB_LOAD_URL' && sentMessages[0].msg.url === 'https://github.com/trending', 'message carries new target url');

  // Scenario 9C: Service worker restarted (appTabId lost) -> discovers tab via query and reuses it
  background.setAppTabId(null);
  sentMessages = [];
  await background.handleActionClick({ id: 3, url: 'https://reddit.com', active: true });
  assert(sentMessages.length === 1, 're-discovered app tab after worker restart');
  assert(sentMessages[0].msg.url === 'https://reddit.com', 'passed url to re-discovered tab');

  // Scenario 9D: Existing tab discarded / sendMessage fails -> falls back to tabs.update
  sentMessages = [];
  updatedTabInfo = [];
  const origSendMessage = global.chrome.runtime.sendMessage;
  global.chrome.runtime.sendMessage = async () => { throw new Error('Receiving end does not exist'); };
  await background.handleActionClick({ id: 4, url: 'https://wikipedia.org', active: true });
  const fallbackUpdate = updatedTabInfo.find(u => u.updateInfo.url && u.updateInfo.url.includes('wikipedia.org'));
  assert(fallbackUpdate !== undefined, 'falls back to chrome.tabs.update when sendMessage throws');
  global.chrome.runtime.sendMessage = origSendMessage;

  // Scenario 9E: Click on chrome:// or chrome-extension:// -> does not pass url param
  existingTabs = [];
  background.setAppTabId(null);
  createdTabUrl = null;
  await background.handleActionClick({ id: 5, url: 'chrome://settings', active: true });
  assert(createdTabUrl === 'chrome-extension://test-ext-id/app/index.html', 'opens clean app/index.html when clicked on chrome:// page');

  console.log('✅ background handleActionClick lifecycle & fallback tests passed');

  console.log('\n🎉 ALL RUNTIME MODULE TESTS PASSED!');
}

runUnitTests().catch(err => {
  console.error('❌ Unit test error:', err);
  process.exit(1);
});
