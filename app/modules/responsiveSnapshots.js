// One short-lived, extension-created tab per viewport. Never attach to the
// source tab or modify response headers. Images stay in the preview DOM.
const pending = new Set();
let running = 0;
const active = new Set();
let timer;
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));

export function requestSnapshot(url, size, signal) {
  return new Promise((resolve,reject) => {
    const job = {url,...size,signal,resolve,reject};
    pending.add(job);
    signal.addEventListener('abort', () => {
      pending.delete(job);
      reject(new DOMException('Cancelled','AbortError'));
    },{once:true});
    if (running < 4) {
      clearTimeout(timer);
      timer = setTimeout(processQueue,180);
    }
  });
}

function processQueue() {
  while (running < 4 && pending.size) {
    const job = pending.values().next().value;
    pending.delete(job);
    running++;
    renderViewport(job).then(job.resolve,job.reject).finally(() => {
      running--;
      processQueue();
    });
  }
}

function release(session) {
  if (!session || session.closed) return;
  session.closed = true;
  chrome.debugger.detach(session.target).catch(()=>{});
  if (!session.claimed) chrome.tabs.remove(session.target.tabId).catch(()=>{});
  active.delete(session);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { pending.clear(); active.forEach(release); });
}

async function renderViewport(job) {
  const {url,signal} = job;
  const tab = await chrome.tabs.create({url:'about:blank',active:false});
  const target = {tabId:tab.id};
  const session = {target,claimed:tab.active};
  active.add(session);
  const onActivated = info => {
    if (info.tabId === tab.id) {
      session.claimed = true;
      release(session);
    }
  };
  chrome.tabs.onActivated.addListener(onActivated);
  const check = () => {
    if (session.closed || session.claimed || signal.aborted) {
      throw new Error('Preview stopped');
    }
  };
  const send = (method,params={}) => {
    check();
    return chrome.debugger.sendCommand(target,method,params);
  };
  const resize = ({width,height,touch}) => send('Emulation.setDeviceMetricsOverride',{
    width,height,screenWidth:width,screenHeight:height,
    deviceScaleFactor:1,mobile:!!touch
  });
  async function verifyPage() {
    const {frameTree} = await send('Page.getFrameTree');
    if (frameTree.frame.unreachableUrl || !/^https?:\/\//i.test(frameTree.frame.url)) {
      throw new Error('Preview navigation left this site or failed');
    }
  }
  const stop = () => release(session);
  signal.addEventListener('abort',stop,{once:true});
  const deadline = setTimeout(stop,35000);
  try {
    check();
    await chrome.debugger.attach(target,'1.3');
    await send('Page.enable');
    if (job.ua) {
      await send('Emulation.setUserAgentOverride',{
        userAgent:job.ua,
        platform:job.platform || ''
      });
    }
    if (job.touch) {
      await send('Emulation.setTouchEmulationEnabled',{
        enabled:true,
        maxTouchPoints:5
      });
    }
    // Let background pages paint their responsive content before capturing.
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await resize(job);
    const navigation = await send('Page.navigate',{url});
    if (navigation.errorText || navigation.isDownload) throw new Error('Page unavailable');
    const start = Date.now();
    while (true) {
      check();
      const current = await chrome.tabs.get(tab.id);
      if (current.status === 'complete' && current.url !== 'about:blank') break;
      if (Date.now()-start>20000) throw new Error('Page load timed out');
      await wait(120);
    }
    await wait(3000);
    await verifyPage();
    const {cssLayoutViewport,cssContentSize} = await send('Page.getLayoutMetrics');
    if (Math.abs(cssLayoutViewport.clientWidth-job.width)>30) throw new Error('Unexpected viewport');
    // Bound the scrollable capture without changing the responsive viewport.
    const height = Math.max(job.height,Math.min(Math.ceil(cssContentSize.height),
      job.height*4,Math.floor(8000000/job.width),12000));
    const capture = () => send('Page.captureScreenshot',{
      format:'png',optimizeForSpeed:true,fromSurface:true,captureBeyondViewport:true,
      clip:{x:0,y:0,width:job.width,height,scale:1}
    });
    // Chromium sometimes stalls on a background surface. Request a repaint
    // and restore the exact viewport before retrying the capture.
    const retry = async () => {
      await wait(2500);
      check();
      await resize({...job,height:job.height+1});
      await resize(job);
      await wait(200);
      return capture();
    };
    const {data} = await Promise.race([capture(),retry(),wait(12000).then(()=>{
      throw new Error('Snapshot timed out');
    })]);
    await verifyPage();
    return 'data:image/png;base64,'+data;
  } finally {
    signal.removeEventListener('abort',stop);
    clearTimeout(deadline);
    chrome.tabs.onActivated.removeListener(onActivated);
    release(session);
  }
}
