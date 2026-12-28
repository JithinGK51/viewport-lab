import { loadSettings } from './modules/storage.js';
import { initI18n, t } from './modules/i18n.js';
import { applyTheme } from './modules/themeManager.js';
import { loadDeviceLibrary, hydrate, getCategories, getDevicesForCategory } from './modules/deviceManager.js';
import { addFrame, getActiveFrameState, switchFrameDevice, loadUrlInAllFrames, setGlobalZoom, reloadFrame, rotateFrame } from './modules/frameRenderer.js';
import { dimensions, openPreview } from './modules/browserPreview.js';
import { normalizeUrl, isValidTargetUrl } from './modules/urls.js';

const el = id => document.getElementById(id);
const canvas = el('canvas');
const input = el('address');
const select = el('preset');
const sample = chrome.runtime.getURL('app/sample/index.html');
const prefsKey = 'vlab:sidebar';
let state, widthMode, target, noticeTimer;
let devices = [];

function notify(message) {
  el('notice').textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el('notice').textContent = ''; },4000);
}

function renderDevices(preferred) {
  select.replaceChildren();
  devices = [];
  for (const name of getCategories()) {
    const group = document.createElement('optgroup');
    group.label = name;
    for (const device of getDevicesForCategory(name)) {
      const index = devices.push(device)-1;
      group.append(new Option(device.name, String(index)));
    }
    if (group.childElementCount) select.append(group);
  }
  let index = devices.findIndex(d => d.name === preferred);
  if (index < 0 && state) {
    // A deleted custom preset can remain active until the next device switch.
    index = devices.push(state.device)-1;
    select.append(new Option(state.device.name,String(index)));
  }
  select.selectedIndex = Math.max(0,index);
}

function fit() {
  const {width,height} = dimensions(state);
  const scale = Math.max(.01,Math.min(1,(canvas.clientWidth-30)/width,
    widthMode ? 1 : (canvas.clientHeight-30)/height));
  setGlobalZoom(scale);
  el('size').textContent = width+' \u00d7 '+height+'  \u00b7  '+Math.round(scale*100)+'%';
  el('fit').textContent = widthMode ? t('fitAll','Fit device') : t('fitWidth','Fit width');
}

function remember() {
  fit();
  chrome.storage.local.set({[prefsKey]:{name:state.device.name,rotated:state.rotated,widthMode}});
}

function preview(url) {
  if (!isValidTargetUrl(url)) {
    notify(t('needSite','Open a website or enter its address.'));
    return;
  }
  target = url;
  input.value = url;
  el('launch').disabled = false;
  loadUrlInAllFrames(url);
  canvas.scrollTo(0,0);
}

async function currentSite() {
  const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
  if (!tab?.url) return '';
  if (tab.url.startsWith(chrome.runtime.getURL(''))) return new URL(tab.url).searchParams.get('url') || '';
  return isValidTargetUrl(tab.url) ? tab.url : '';
}

async function init() {
  const [{id:windowId}, settings, stored, initial] = await Promise.all([
    chrome.windows.getCurrent(),
    loadSettings(),
    chrome.storage.local.get(prefsKey),
    currentSite()
  ]);
  chrome.runtime.sendMessage({type:'VLAB_SIDEBAR_STATE', windowId, open:true}).catch(() => {});
  window.addEventListener('pagehide', () => {
    chrome.runtime.sendMessage({type:'VLAB_SIDEBAR_STATE', windowId, open:false}).catch(() => {});
  });
  chrome.runtime.onMessage.addListener((msg,sender,reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg?.type === 'VLAB_PING_SIDEBAR' && (!msg.windowId || msg.windowId === windowId)) {
      reply({ open: true, windowId });
      return;
    }
    if (msg?.type === 'VLAB_CLOSE_SIDEBAR' && (!msg.windowId || msg.windowId === windowId)) {
      chrome.runtime.sendMessage({type:'VLAB_SIDEBAR_STATE', windowId, open:false}).catch(() => {});
      window.close();
      return;
    }
    if (msg?.type === 'VLAB_SIDEBAR_URL' &&
        sender.tab?.windowId === windowId && isValidTargetUrl(msg.url) && msg.url !== target) {
      preview(msg.url);
    }
  });
  const prefs = stored[prefsKey] || {};
  applyTheme(settings.theme);
  await Promise.all([initI18n(settings.language), loadDeviceLibrary(), hydrate()]);
  renderDevices(prefs.name || 'iPhone 16 Pro');
  widthMode = prefs.widthMode ?? true;
  addFrame(devices[select.selectedIndex],1,!!prefs.rotated);
  state = getActiveFrameState();
  fit();
  new ResizeObserver(fit).observe(canvas);
  if (initial && isValidTargetUrl(initial)) preview(initial);
  else loadUrlInAllFrames(sample);

  select.onchange = () => {
    switchFrameDevice(state.id,devices[select.selectedIndex]);
    remember();
  };
  el('rotate').onclick = () => { rotateFrame(state); remember(); };
  el('refresh').onclick = () => reloadFrame(state);
  el('fit').onclick = () => { widthMode = !widthMode; remember(); };
  el('launch').onclick = () => openPreview(state,target);
  el('use-tab').onclick = async () => preview(await currentSite());
  input.form.onsubmit = event => {
    event.preventDefault();
    preview(normalizeUrl(input.value));
  };
  el('compare').onclick = async () => {
    try {
      if (!target) {
        await chrome.tabs.create({url:chrome.runtime.getURL('app/index.html')});
      } else if (!await chrome.runtime.sendMessage({type:'VLAB_COMPARE',url:target})) {
        throw new Error('Workspace unavailable');
      }
    } catch {
      notify('Could not open the workspace. Please reload the extension.');
    }
  };
  chrome.storage.onChanged.addListener(async (changes,area) => {
    const update = changes['vlab:settings'];
    if (area !== 'local' || !update) return;
    const {oldValue:before={},newValue:after={}} = update;
    if (after.theme !== before.theme) applyTheme(after.theme);
    if (after.language !== before.language) { await initI18n(after.language); fit(); }
    if (['favorites','customDevices'].some(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]))) {
      await hydrate();
      renderDevices(state.device.name);
      fit();
    }
  });
}
init().catch(error => { console.error(error); notify('Could not initialize the sidebar.'); });
