const fs = require('fs');
const path = require('path');

// Issue 1: DNR urlFilter - check MV3 declarativeNetRequest docs
// "*" is NOT a valid urlFilter - it needs to be omitted to match all OR use a proper regex filter
// Per Chrome docs, omitting urlFilter / urlFilter matches all is done by removing the condition entirely or using regexFilter
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'rules/strip-frame-headers.json'), 'utf8'));
console.log('Rule condition:', JSON.stringify(rules[0].condition));
// Correct fix: remove urlFilter to match all URLs, just keep resourceTypes

// Issue 2: URL input padding - history btn is positioned absolute on right, 
// but input padding right is only var(--space-3)=12px not enough for button (needs ~32px)
const layout = fs.readFileSync(path.join(__dirname, 'app/styles/layout.css'), 'utf8');
const urlInputMatch = layout.match(/#url-input \{[^}]+\}/s);
console.log('URL input styles:', urlInputMatch ? urlInputMatch[0].substring(0, 300) : 'not found');

// Issue 3: app.js imports frameCount but never calls it - just unused import (minor)
const appJs = fs.readFileSync(path.join(__dirname, 'app/app.js'), 'utf8');
console.log('frameCount usage besides import:', (appJs.match(/frameCount/g) || []).length, 'occurrences');

// Issue 4: manifest action{} has no default_icon set - toolbar icon will use 
// the extension-level "icons" as fallback (this is fine per MV3 spec)

// Issue 5: Check settingsPanel close vs closeHelp_ naming conflict
const sp = fs.readFileSync(path.join(__dirname, 'app/modules/settingsPanel.js'), 'utf8');
console.log('\n--- settingsPanel.js analysis ---');
console.log('Exports close function:', sp.indexOf('export function close()') !== -1 ? 'YES' : 'NO');
console.log('closeHelp_ function:', sp.indexOf('function closeHelp_()') !== -1 ? 'YES' : 'NO');
// Check for potential closeHelp conflict
const closeHelpMatch = sp.match(/closeHelp[^_]/g);
console.log('closeHelp (without underscore) references:', closeHelpMatch);

// Issue 6: Check if devices.json needs web_accessible_resources in MV3
// chrome.runtime.getURL returns extension URL which is accessible - no WAR needed

// Issue 7: Check iframe sandbox attribute - missing allow-top-navigation?
const fr = fs.readFileSync(path.join(__dirname, 'app/modules/frameRenderer.js'), 'utf8');
const sandboxMatch = fr.match(/sandbox="([^"]+)"/);
console.log('\nSandbox attr:', sandboxMatch ? sandboxMatch[1] : 'not found');

// Issue 8: Check for reloadFrame using iframe.src = iframe.src (may not work in all browsers)
const reloadSrc = fr.match(/iframe\.src = iframe\.src/);
console.log('iframe.src = iframe.src trick:', reloadSrc ? 'FOUND - may not trigger reload in all browsers' : 'not found');

// Issue 9: Check if content script UA override message is ever actually sent
// In uaSpoof.js, setFrameUA just stores but never sends chrome.runtime.sendMessage to frames
const ua = fs.readFileSync(path.join(__dirname, 'app/modules/uaSpoof.js'), 'utf8');
console.log('\nUA spoof sends message:', ua.indexOf('sendMessage') !== -1 ? 'YES' : 'NO - message never sent to content script!');
console.log('UA spoof uses tabs.sendMessage:', ua.indexOf('tabs.sendMessage') !== -1 ? 'YES' : 'NO');

// Issue 10: Check "no-favorites-msg" used in app.js device picker but not in frameRenderer
const appJsNoFav = appJs.indexOf('no-favorites-msg');
console.log('\nno-favorites-msg in app.js:', appJsNoFav !== -1 ? 'YES (correct - used in device picker)' : 'NO');
