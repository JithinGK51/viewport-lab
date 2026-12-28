const fs = require('fs');
const path = require('path');

const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
console.log('action.default_icon?', manifest.action.default_icon || 'none (uses extension icons fallback)');
console.log('action.default_popup?', manifest.action.default_popup || 'none (correct)');

// Check index.html exists
try { fs.statSync(path.join(__dirname, 'app/index.html')); console.log('index.html: OK'); } catch(e) { console.error('index.html: MISSING'); }

// Check script type=module in HTML
const html = fs.readFileSync(path.join(__dirname, 'app/index.html'), 'utf8');
console.log('app.js as module?', html.includes('type="module"') ? 'YES' : 'NO - MISSING module type!');

// Check CSS files exist
['tokens.css', 'layout.css', 'components.css'].forEach(function(f) {
  try { fs.statSync(path.join(__dirname, 'app/styles/' + f)); console.log('CSS OK:', f); }
  catch(e) { console.error('CSS MISSING:', f); }
});

// Check data/devices.json path
const dm = fs.readFileSync(path.join(__dirname, 'app/modules/deviceManager.js'), 'utf8');
console.log('devices.json path in deviceManager:', dm.indexOf("data/devices.json") !== -1 ? 'correct' : 'WRONG PATH');

// Check that app.js does NOT import screenshotManager (to avoid confusion)
const appJs = fs.readFileSync(path.join(__dirname, 'app/app.js'), 'utf8');
console.log('app.js imports screenshotManager?', appJs.indexOf('screenshotManager') !== -1 ? 'YES (check for redundancy)' : 'NO');
console.log('app.js imports screenshotAll from frameRenderer?', appJs.indexOf('screenshotAll') !== -1 ? 'YES' : 'NO');

// Check for "no-favorites-msg" CSS class referenced in JS
const fr = fs.readFileSync(path.join(__dirname, 'app/modules/frameRenderer.js'), 'utf8');
console.log('frameRenderer uses no-favorites-msg?', fr.indexOf('no-favorites-msg') !== -1 ? 'YES' : 'NO');
const compCss = fs.readFileSync(path.join(__dirname, 'app/styles/components.css'), 'utf8');
console.log('.no-favorites-msg in CSS?', compCss.indexOf('no-favorites-msg') !== -1 ? 'YES' : 'NO');

// Verify the DNR urlFilter value — "*" is not a valid urlFilter in MV3 DNR
// It should use "||*" or be omitted to match all
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'rules/strip-frame-headers.json'), 'utf8'));
console.log('DNR urlFilter value:', rules[0].condition.urlFilter);
console.log('DNR urlFilter WARNING: "*" alone may not match all URLs - should be omitted or use urlFilter with proper pattern');

// Check: app.js references frameCount but is it used?
console.log('frameCount imported in app.js?', appJs.indexOf('frameCount') !== -1 ? 'YES (unused import)' : 'NO');

// Check: screenshotAll imported from frameRenderer in app.js (not from screenshotManager)
console.log('screenshotAll from frameRenderer in app.js?', appJs.indexOf("from './modules/frameRenderer.js'") !== -1 ? 'YES' : 'NO');

console.log('\n--- Checking for critical bug: initUrlBar missing URL-input padding for history-btn ---');
const layoutCss = fs.readFileSync(path.join(__dirname, 'app/styles/layout.css'), 'utf8');
console.log('url-input has right padding:', layoutCss.indexOf('padding: 0 var(--space-3) 0 var(--space-6)') !== -1 ? 'YES (no space for chevron - bug!)' : 'has proper right padding');

// Check manifest has web_accessible_resources for data/devices.json
console.log('\n--- Checking web_accessible_resources ---');
console.log('web_accessible_resources in manifest?', manifest.web_accessible_resources ? 'YES' : 'NOT PRESENT - devices.json fetch via chrome.runtime.getURL should work without it');

// Check for action icons in manifest (needed for toolbar icon)
console.log('\nManifest action.default_icon:', JSON.stringify(manifest.action.default_icon || null));
