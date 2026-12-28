// Run with the same environment as browser.cjs. Use a clean profile.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const dir = process.env.EXTENSION_DIR || path.resolve(__dirname,'..');
const server = http.createServer((req,res)=>{
  res.setHeader('Content-Type','text/html');
  if (req.url==='/deny') res.setHeader('X-Frame-Options','DENY');
  res.end('<!doctype html><title>Test site</title><p>Sidebar test page</p>');
});
async function test() {
  const context = await chromium.launchPersistentContext('',{
    executablePath:process.env.CHROMIUM_PATH,headless:true,viewport:null,
    ignoreDefaultArgs:['--disable-extensions','--headless','--no-sandbox'],
    args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir]
  });
  try {
    context.setDefaultTimeout(6000);
    const worker = context.serviceWorkers().find(w=>w.url().endsWith('/background.js')) ||
      await context.waitForEvent('serviceworker',{predicate:w=>w.url().endsWith('/background.js')});
    const panelPath = await worker.evaluate(async()=> (await chrome.sidePanel.getOptions({})).path);
    assert.equal(panelPath,'app/sidebar.html');
    const url = 'http://127.0.0.1:'+server.address().port+'/site';
    const home = new URL('app/index.html',worker.url()).href;
    const app = await context.newPage();
    await app.goto(home+'?url='+encodeURIComponent(url));
    await app.waitForSelector('[data-status=ready]');
    await app.click('#sidebar-btn');
    await app.waitForTimeout(900);
    const contexts = await worker.evaluate(async()=> (await chrome.runtime.getContexts({})).map(c=>c.contextType));
    console.log('Native contexts',contexts,'notice',await app.locator('#notice').innerText());
    assert(contexts.includes('SIDE_PANEL'));
    const panel = await context.newPage();
    const errors = [];
    panel.on('pageerror',e=>errors.push(e.message));
    panel.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,130))});
    await panel.setViewportSize({width:380,height:820});
    await panel.goto(new URL(panelPath,worker.url()).href);
    await panel.waitForSelector('[data-status=ready]');
    if (process.env.PANEL_SHOT) await panel.screenshot({path:process.env.PANEL_SHOT});
    for (const [width,height] of [[280,620],[320,700],[420,820],[580,600]]) {
      await panel.setViewportSize({width,height});
      await panel.waitForTimeout(150);
      assert(await panel.evaluate(()=>document.body.scrollWidth<=innerWidth && document.querySelector('#canvas').scrollWidth<=innerWidth));
    }
    await app.bringToFront();
    await panel.evaluate(()=>document.getElementById('use-tab').click());
    await panel.waitForSelector('.device-card.external[data-status=ready]');
    assert.equal(await panel.inputValue('#address'),url);
    await panel.bringToFront();
    await panel.fill('#address',url);
    await panel.press('#address','Enter');
    await panel.frameLocator('iframe').getByText('Sidebar test page').waitFor();
    await panel.waitForSelector('[data-status=ready]');
    await panel.selectOption('#preset',{label:'iPad Air'});
    await panel.click('#rotate');
    await panel.click('#fit');
    assert.equal(await panel.locator('iframe').evaluate(el=>el.offsetWidth),1180);
    await panel.reload();
    await panel.waitForSelector('[data-status=ready]');
    assert.equal(await panel.locator('iframe').evaluate(el=>el.offsetWidth),1180);
    await panel.fill('#address',url.replace('/site','/deny'));
    await panel.press('#address','Enter');
    await panel.waitForSelector('[data-status=snapshot]',{timeout:12000});
    await panel.fill('#address',url+'?compare');
    await panel.press('#address','Enter');
    await panel.click('#compare');
    await app.waitForURL(home+'?url='+encodeURIComponent(url+'?compare'));
    assert.equal(await app.locator('.device-card').count(),3);
    assert.deepEqual(errors,[]);
    console.log('Sidebar document checks passed');
  } finally { await context.close(); }
}
server.listen(0,'127.0.0.1',()=>test().finally(()=>server.close()));
