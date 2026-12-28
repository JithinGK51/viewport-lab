// Run with Playwright Core installed, CHROMIUM_PATH pointing to full Chromium.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const dir = process.env.EXTENSION_DIR || path.resolve(__dirname, '..');
const server = http.createServer((req,res) => {
  if (req.url === '/restricted') res.setHeader('Content-Security-Policy',"frame-ancestors 'none'");
  if (req.url === '/deny') res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Type','text/html');
  res.end(`<!doctype html><style>body{margin:0;height:3500px;background:#ec6842;font:32px sans-serif}
    @media(max-width:950px){body{background:#29b87e}} @media(max-width:600px){body{background:#356de2}}
    </style><body>Responsive test</body>`);
});
async function test() {
  const context = await chromium.launchPersistentContext('', {
    executablePath: process.env.CHROMIUM_PATH, headless:true, viewport:null,
    args:['--headless=new','--disable-extensions-except='+dir,'--load-extension='+dir]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:5000});
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>console.log(m.text().slice(0,180)));
    await page.goto(new URL('app/index.html',worker.url()).href);
    await page.waitForSelector('.device-card:nth-of-type(3)');
    for (const width of [320,390,520,700,820,1024,1280,1440]) {
      await page.setViewportSize({width,height:900});
      await page.waitForTimeout(180);
      assert(await page.evaluate(()=>['toolbar','canvas'].every(id=>{
        const el = document.getElementById(id);
        return el.scrollWidth <= el.clientWidth;
      })), 'overflow at '+width);
    }
    const cards = page.locator('.device-card');
    assert.equal(await cards.count(),3);
    const download = async selector => {
      const [file] = await Promise.all([page.waitForEvent('download'),page.click(selector)]);
      const bytes = fs.readFileSync(await file.path());
      assert.equal(bytes.toString('ascii',1,4),'PNG');
      console.log(file.suggestedFilename(), bytes.readUInt32BE(16),bytes.readUInt32BE(20));
    };
    await download('#screenshot-all-btn');
    await download('[data-action=screenshot]');
    await page.click('#sync-scroll-btn');
    await page.frames()[1].evaluate(()=>scrollTo(0,450));
    for (let i=0;i<30 && !await page.frames()[2].evaluate(()=>scrollY>0);i++) await page.waitForTimeout(60);
    assert(await page.frames()[2].evaluate(()=>scrollY>0));
    await cards.last().locator('.more').click();
    await page.click('.expanded [data-action=rotate]');
    assert.equal(await cards.last().locator('iframe').evaluate(el=>el.offsetWidth),874);
    await page.click('#zoom-in-btn');
    await page.click('#fit-btn');
    await page.click('#add-device-btn');
    await page.fill('#device-search','Pixel 5');
    await page.click('.device-picker-item');
    assert.equal(await cards.count(),4);
    await cards.last().locator('[data-action=remove]').click();
    await page.click('#settings-btn');
    await page.click('.toggle-slider');
    await page.waitForSelector('html[data-theme=light]');
    await page.keyboard.press('Escape');
    await page.fill('#url-input','http://127.0.0.1:'+server.address().port+'/demo');
    await page.click('#go-btn');
    for (const frame of page.frames().slice(1)) await frame.waitForSelector('text=Responsive test');
    await page.frames()[1].evaluate(()=>scrollTo(0,450));
    for (let i=0;i<30 && !await page.frames()[2].evaluate(()=>scrollY>0);i++) await page.waitForTimeout(60);
    assert(await page.frames()[2].evaluate(()=>scrollY>0));
    await page.reload();
    await page.waitForSelector('html[data-theme=light] .device-card');
    assert.equal(await cards.count(),3);
    assert.equal(await cards.last().locator('iframe').evaluate(el=>el.offsetWidth),874);
    const base = 'http://127.0.0.1:'+server.address().port;
    await page.locator('[data-status=ready]').nth(2).waitFor();
    const source = await context.newPage();
    await source.goto(base+'/restricted');
    await page.bringToFront();
    await page.click('#tabs-btn');
    await page.waitForSelector('#tab-list button');
    await page.fill('#tab-search','127.0.0.1');
    await page.press('#tab-search','Enter');
    await page.locator('[data-status=snapshot]').nth(2).waitFor({timeout:34000});
    await page.click('#settings-btn');
    await page.click('.toggle-slider');
    await page.keyboard.press('Escape');
    await cards.last().locator('.more').click();
    await page.click('.expanded [data-action=rotate]');
    await page.keyboard.press('Escape');
    await page.locator('[data-status=snapshot]').nth(2).waitFor({timeout:20000});
    const results = await page.locator('.snapshot-image').evaluateAll(images=>images.map(img=>{
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(img,-50,-100);
      return [img.naturalWidth,...ctx.getImageData(0,0,1,1).data.slice(0,3)];
    }));
    console.log('Rendered widths and colors',results);
    assert.deepEqual(results,[[1440,236,104,66],[820,41,184,126],[402,53,109,226]]);
    await download('#screenshot-all-btn');
    assert.equal(context.pages().filter(p=>p.url()===base+'/restricted').length,1,'Only original tab remains after render');
    if (process.env.PREVIEW) await page.screenshot({path:process.env.PREVIEW});
    const popupEvent = context.waitForEvent('page',{timeout:5000});
    await cards.last().locator('.snapshot-badge').click();
    const popup = await popupEvent;
    await popup.waitForSelector('text=Responsive test');
    assert.equal(popup.url(),base+'/restricted');
    await page.waitForTimeout(800);
    console.log('Actual viewport',await popup.evaluate(()=>[innerWidth,innerHeight]));
    console.log('Popup size:',await cards.last().locator('.window-size').innerText());
    const actual = await popup.evaluate(()=>[innerWidth,innerHeight]);
    assert.equal(await cards.last().locator('.window-size').innerText(),'Window '+actual.join(' \u00d7 '));
    assert(Math.abs(actual[0]-402)<10);

    await page.bringToFront();
    await cards.last().locator('.snapshot-badge').click();
    await page.waitForTimeout(350);
    assert.equal(context.pages().filter(p=>p.url()===base+'/restricted').length,2);
    await popup.close();
    await page.bringToFront();
    await page.fill('#url-input',base+'/deny');
    await page.press('#url-input','Enter');
    await page.locator('[data-status=snapshot]').nth(2).waitFor({timeout:34000});
    await page.locator('.snapshot-scroll').first().evaluate(el=>el.scrollTop=200);
    await page.waitForTimeout(200);
    assert(await cards.last().locator('.snapshot-scroll').evaluate(el=>el.scrollTop>0));
    await page.fill('#url-input',base+'/demo');
    await page.press('#url-input','Enter');
    await page.locator('[data-status=ready]').nth(2).waitFor();
    const reply = await worker.evaluate(async url => {
      const tabs = await chrome.tabs.query({});
      const targetTabId = tabs.find(tab => tab.url.startsWith(chrome.runtime.getURL('app/index.html'))).id;
      return chrome.runtime.sendMessage({type:'VLAB_LOAD_URL',targetTabId,url});
    },base+'/from-action');
    assert(reply.accepted);
    assert.equal(await page.inputValue('#url-input'),base+'/from-action');
    await page.locator('[data-status=ready]').nth(2).waitFor();
    assert.deepEqual(errors,[]);
    console.log('Chromium extension checks passed');
  } finally {
    await context.close();
  }
}
server.listen(0,'127.0.0.1',()=>test().finally(()=>server.close()));
