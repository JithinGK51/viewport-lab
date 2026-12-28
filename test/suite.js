/**
 * test/suite.js — Comprehensive verification suite for Viewport Lab.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

let failures = 0;
function assert(condition, message) {
  if (!condition) {
    console.error('❌ FAIL:', message);
    failures++;
  } else {
    console.log('✅ PASS:', message);
  }
}

console.log('====================================================');
console.log('  VIEWPORT LAB COMPREHENSIVE VERIFICATION SUITE');
console.log('====================================================\n');

// 1. MANIFEST V3 SPECIFICATION TEST
console.log('--- 1. Manifest V3 Integrity ---');
const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
assert(manifest.permissions.includes('sidePanel'), 'Browser side panel permission present');
assert(manifest.side_panel.default_path === 'app/sidebar.html' && fs.existsSync(manifest.side_panel.default_path), 'Sidebar entry point exists');
assert(manifest.manifest_version === 3, 'manifest_version is 3');
assert(manifest.name === 'Viewport Lab', 'name is Viewport Lab');
assert(manifest.default_locale === 'en', 'default_locale is en');
assert(manifest.permissions.includes('storage'), 'storage permission present');
assert(!manifest.permissions.includes('declarativeNetRequest'), 'No browser-wide header modification permission');
assert(manifest.permissions.includes('declarativeNetRequestWithHostAccess'), 'Scoped declarativeNetRequestWithHostAccess permission present');
assert(manifest.permissions.includes('tabs'), 'tabs permission present');
assert(manifest.host_permissions.includes('<all_urls>'), 'host_permissions includes <all_urls>');
assert(manifest.action && manifest.action.default_icon, 'action.default_icon defined');
assert(manifest.background && manifest.background.service_worker === 'background.js', 'background service worker is background.js');
assert(manifest.content_scripts && manifest.content_scripts[0].world === 'MAIN', 'content_script runs in MAIN world');
assert(manifest.content_scripts[0].all_frames === true, 'content_script injected into all_frames');

assert(!manifest.declarative_net_request, 'No global frame header rules');
// 3. DEVICE LIBRARY INTEGRITY
console.log('\n--- 3. Device Library Presets ---');
const devices = JSON.parse(fs.readFileSync('data/devices.json', 'utf8'));
const categories = Object.keys(devices);
assert(categories.includes('iPhone'), 'iPhone category present');
assert(categories.includes('Android'), 'Android category present');
assert(categories.includes('Tablets'), 'Tablets category present');
assert(categories.includes('Monitors'), 'Monitors category present');

let totalPresets = 0;
for (const cat of categories) {
  for (const dev of devices[cat]) {
    totalPresets++;
    assert(typeof dev.name === 'string' && dev.name.length > 0, `Valid name for ${dev.name}`);
    assert(typeof dev.width === 'number' && dev.width > 0, `Valid width for ${dev.name} (${dev.width})`);
    assert(typeof dev.height === 'number' && dev.height > 0, `Valid height for ${dev.name} (${dev.height})`);
    assert(typeof dev.dpr === 'number' && dev.dpr > 0, `Valid dpr for ${dev.name} (${dev.dpr})`);
  }
}
assert(totalPresets >= 15, `Found ${totalPresets} presets (expected >= 15)`);

// 4. LOCALIZATION COVERAGE (All 8 locales + new quick-switch keys)
console.log('\n--- 4. Multilingual Locale Verification ---');
const enLocale = JSON.parse(fs.readFileSync('_locales/en/messages.json', 'utf8'));
const enKeys = Object.keys(enLocale);
assert(enKeys.length >= 60, `English locale has ${enKeys.length} keys`);
assert(enKeys.includes('quickSwitch'), 'quickSwitch key present in en');
assert(enKeys.includes('quickSwitchTitle'), 'quickSwitchTitle key present in en');
assert(enKeys.includes('switchMode'), 'switchMode key present in en');
assert(enKeys.includes('addMode'), 'addMode key present in en');
assert(enKeys.includes('switchActive'), 'switchActive key present in en');
assert(enKeys.includes('switchAll'), 'switchAll key present in en');
assert(enKeys.includes('resetDefault'), 'resetDefault key present in en');

const targetLocales = ['es', 'fr', 'de', 'ja', 'zh_CN', 'pt_BR', 'ar'];
for (const loc of targetLocales) {
  const filePath = `_locales/${loc}/messages.json`;
  assert(fs.existsSync(filePath), `Locale file exists: ${filePath}`);
  const locData = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const missingKeys = enKeys.filter(k => !locData[k]);
  assert(missingKeys.length === 0, `Locale ${loc} has all ${enKeys.length} keys (missing: ${missingKeys.join(', ') || 'none'})`);
  let emptyCount = 0;
  for (const k of enKeys) {
    if (!locData[k] || !locData[k].message || locData[k].message.trim() === '') emptyCount++;
  }
  assert(emptyCount === 0, `Locale ${loc} has 0 empty messages`);
}

// 5. HTML DOM STRUCTURE & DEVICE PICKER
console.log('\n--- 5. HTML Structure & Device Picker ---');
const htmlFiles = [
  { name: 'app/index.html', content: fs.readFileSync('app/index.html', 'utf8') },
  { name: 'index.html (main global)', content: fs.readFileSync('index.html', 'utf8') }
];

for (const { name, content } of htmlFiles) {
  console.log(`Checking ${name}...`);
  assert(content.includes('id="toolbar"'), `${name}: Toolbar element present`);
  assert(content.includes('id="url-input"'), `${name}: URL input element present`);
  assert(content.includes('id="add-device-btn"'), `${name}: Add Device button present`);
  assert(content.includes('id="reset-btn"'), `${name}: Reset button present in toolbar`);
  assert(!content.includes('id="global-quick-switch-btn"'), `${name}: Global Quick Switch button cleanly removed`);
  assert(!content.includes('id="global-quick-switch-dropdown"'), `${name}: Global Quick Switch dropdown cleanly removed`);
  assert(!content.includes('id="breakpoint-bar"'), `${name}: Breakpoint bar cleanly removed`);

  assert(content.includes('id="canvas"'), `${name}: Preview canvas present`);
  assert(content.includes('id="device-picker"'), `${name}: Device picker dialog present`);
  assert(content.includes('id="device-picker-search-wrap"'), `${name}: Device picker search wrap present`);
  assert(content.includes('id="device-search"'), `${name}: Device search input present`);
  assert(content.includes('id="category-nav"'), `${name}: Device picker category nav present`);
  assert(content.includes('class="device-picker-categories"'), `${name}: Device picker categories nav styled`);
  assert(content.includes('id="device-list"'), `${name}: Device picker list present`);
  assert(content.includes('class="device-picker-list"'), `${name}: Device picker list styled`);
  assert(content.includes('id="settings-panel"'), `${name}: Settings panel present`);
  assert(content.includes('class="settings-title"'), `${name}: Settings title styled`);
  assert(content.includes('class="toggle"'), `${name}: Settings toggle switch styled`);
  assert(content.includes('class="settings-row-label"'), `${name}: Settings row label styled`);
  assert(content.includes('id="help-overlay"'), `${name}: Help modal overlay present`);
  assert(content.includes('id="fit-btn"'), `${name}: Fit control present`);
}

// 6. CSS DESIGN TOKENS & ZERO OVERFLOW CHECKS
console.log('\n--- 6. CSS Tokens & Zero Overflow Guarantees ---');
const layoutCss = fs.readFileSync('app/styles/layout.css', 'utf8');
assert(layoutCss.includes('overflow: hidden'), 'html/body overflow: hidden strictly enforced');
assert(!layoutCss.includes('#breakpoint-bar'), '#breakpoint-bar layout rules cleanly removed');
assert(layoutCss.includes('overflow-x: hidden') && layoutCss.includes('overflow-y: auto'), 'Canvas never scrolls horizontally');

const compCss = fs.readFileSync('app/styles/components.css', 'utf8');
assert(compCss.includes('.device-picker-categories'), 'device-picker-categories component styling present');
assert(compCss.includes('.device-picker-list'), 'device-picker-list component styling present');
assert(compCss.includes('.category-item'), 'category-item styling present');
assert(compCss.includes('.device-picker-item'), 'device-picker-item styling present');
assert(!compCss.includes('#breakpoint-ruler'), 'breakpoint-ruler styling cleanly removed');
assert(!compCss.includes('#global-quick-switch-btn'), 'global-quick-switch-btn styling cleanly removed');
assert(!compCss.includes('.frame-quick-switch-menu'), '.frame-quick-switch-menu cleanly removed from components.css');
assert(compCss.includes('.device-card.active-frame'), 'device-card.active-frame styling present');
assert(compCss.includes('.btn-spin'), 'btn-spin animation present in components.css');
assert(!compCss.includes('transform: scale(var(--zoom))'), 'components.css avoids blurry transform scale on iframes');

const frameRendererSrc = fs.readFileSync('app/modules/frameRenderer.js', 'utf8');
assert(!frameRendererSrc.includes('data-action="quick-switch" aria-label="Switch device"'), 'Quick-switch toolbar button cleanly removed from frameRenderer.js');
assert(!frameRendererSrc.includes('class="frame-quick-switch-menu"'), 'frame-quick-switch-menu popup markup cleanly removed from frameRenderer.js');
assert(frameRendererSrc.includes('data-action="switch-device"'), 'frame-label has switch-device action in frameRenderer.js');
assert(frameRendererSrc.includes('export function onDeviceSwitchRequest'), 'onDeviceSwitchRequest hook exported in frameRenderer.js');
assert(frameRendererSrc.includes('export function serializeFrames'), 'serializeFrames exported in frameRenderer.js');
assert(frameRendererSrc.includes('export function clearAllFrames'), 'clearAllFrames exported in frameRenderer.js');
assert(frameRendererSrc.includes('export function restoreSavedFrames'), 'restoreSavedFrames exported in frameRenderer.js');
assert(frameRendererSrc.includes('export function reorderFrameCards'), 'reorderFrameCards exported in frameRenderer.js');
assert(!frameRendererSrc.includes('requestSnapshot('), 'frameRenderer does not spawn extra tabs via requestSnapshot');

const appJsSrc = fs.readFileSync('app/app.js', 'utf8');
assert(appJsSrc.includes('export async function hardResetToDefault'), 'hardResetToDefault exported in app.js');
assert(appJsSrc.includes('hardResetToDefault()'), 'hardResetToDefault wired in app.js');
assert(fs.existsSync('app/device-window.html') && fs.existsSync('app/styles/device-window.css'), 'Device window frame HTML and CSS exist');
const browserPreviewSrc = fs.readFileSync('app/modules/browserPreview.js', 'utf8');
assert(browserPreviewSrc.includes('device-window.html'), 'openPreview opens device-framed popup window');

// 7. JS MODULE SYNTAX VALIDATION
console.log('\n--- 7. JS Module Syntax Validation ---');
const jsFiles = [
  'background.js',
  'content-scripts/ua-override.js',
  'app/app.js',
  'app/sidebar.js',
  'app/device-window.js',
  'app/modules/urls.js',
  'app/modules/responsiveSnapshots.js',
  'app/modules/deviceManager.js',
  'app/modules/frameRenderer.js',
  'app/modules/screenshotManager.js',
  'app/modules/settingsPanel.js',
  'app/modules/storage.js',
  'app/modules/themeManager.js',
  'app/modules/uaSpoof.js',
  'app/modules/i18n.js'
];
for (const file of jsFiles) {
  try {
    execSync(`node --check ${file}`);
    assert(true, `Syntax check passed: ${file}`);
  } catch (e) {
    assert(false, `Syntax check error in ${file}: ${e.message}`);
  }
}

// 8. ROOT INDEX.HTML INTEGRITY & LINK
console.log('\n--- 8. Root index.html Integrity ---');
const rootHtml = fs.readFileSync('index.html', 'utf8');
assert(rootHtml.includes('app/index.html'), 'Root index.html contains link/canonical to app/index.html');
assert(rootHtml.includes('app/app.js'), 'Root index.html loads app.js');

// 9. RUNTIME MODULE BEHAVIORAL VERIFICATION
console.log('\n--- 9. Runtime Module Behavioral Verification ---');
try {
  const output = execSync('node test/unit-modules.js', { encoding: 'utf8' });
  assert(output.includes('ALL RUNTIME MODULE TESTS PASSED!'), 'All runtime module tests executed successfully');
} catch (e) {
  assert(false, `Runtime module tests failed: ${e.message}`);
}

// 10. ACTIVE TAB URL FORWARDING & BACKGROUND ACTION INTEGRITY
console.log('\n--- 10. Background Action & URL Forwarding Integrity ---');
const bgCode = fs.readFileSync('background.js', 'utf8');
assert(bgCode.includes('chrome.action.onClicked'), 'background.js registers chrome.action.onClicked');
assert(bgCode.includes('chrome.tabs.query'), 'background.js queries active tabs');
assert(bgCode.includes('VLAB_LOAD_URL'), 'background.js sends VLAB_LOAD_URL message to existing tab');
assert(bgCode.includes('app/index.html?url='), 'background.js passes active URL via app/index.html?url=');
assert(bgCode.includes('chrome.tabs.update'), 'background.js supports fallback tab navigation');
assert(bgCode.includes('chrome.tabs.onRemoved'), 'background.js cleans up on tab close');
assert(bgCode.includes('ensureFrameHeaderRules'), 'background.js registers scoped iframe header rules');
assert(manifest.permissions.includes('scripting'), 'scripting permission present for in-page extension overlay');
assert(Array.isArray(manifest.web_accessible_resources), 'web_accessible_resources configured for extension overlay');
assert(bgCode.includes('chrome.scripting.executeScript'), 'background.js supports in-page extension overlay on active tab');

const appCode = fs.readFileSync('app/app.js', 'utf8');
assert(appCode.includes('VLAB_LOAD_URL'), 'app.js listens for VLAB_LOAD_URL messages');
assert(appCode.includes('autoAddInitialDevices'), 'app.js contains autoAddInitialDevices function');
assert(appCode.includes('handleIncomingUrl'), 'app.js contains handleIncomingUrl function');
assert(appCode.includes('getUrlFromLocation'), 'app.js contains getUrlFromLocation function');
assert(appCode.includes('pendingIncomingUrl'), 'app.js contains message queue for startup async safety');

// 11. EMPTY STATE DISPLAY & CANVAS ZERO-OVERFLOW INTEGRITY
console.log('\n--- 11. Empty State & Canvas Zero-Overflow Integrity ---');
assert(layoutCss.includes('#empty-state.hidden { display: none !important; }'), 'layout.css enforces display: none !important on #empty-state.hidden');
const frCode = fs.readFileSync('app/modules/frameRenderer.js', 'utf8');
assert(frCode.indexOf('frames.set(id, state)') < frCode.indexOf('updateEmptyState()'), 'frameRenderer registers frame before updateEmptyState call');

console.log('\n====================================================');
if (failures === 0) {
  console.log('🎉 ALL TESTS PASSED! Module and structural checks complete.');
} else {
  console.error(`💥 ${failures} TEST FAILURES DETECTED!`);
  process.exit(1);
}
