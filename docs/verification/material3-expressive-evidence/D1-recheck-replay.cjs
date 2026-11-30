'use strict';
// From repository root: node D1-recheck-replay.cjs <vite-outDir> <scratch-output>
// Set PLAYWRIGHT_MODULE (installed playwright-core) and optionally CHROME_BIN.
// Build from frontend/: node node_modules/vite/bin/vite.js build --outDir <absolute scratch-build dir>
// Builds are not served: an isolated Chrome context mocks all app HTTP/WS routes.
// Fixture structure adapted from C-D-replay.cjs; only the D1 failure path is exercised.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const [build, output] = process.argv.slice(2).map(p => path.resolve(p));
if (!build || !output || output === build) throw Error('Pass separate build and scratch output directories');
fs.mkdirSync(output, {recursive:true});
process.env.TEMP = process.env.TMP = output;
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const chrome = process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin = 'https://vxs-d1-fixture.invalid';
const host = '/api/ai-access/host';
const stamp = '2026-11-25T12:00:00Z';
const version = JSON.parse(fs.readFileSync(path.join(build, 'studio-version.json')));
const hash = p => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const sources = [
  'frontend/src/components/settings/RemoteAiAccessSettings.vue',
  'frontend/src/views/ProjectSettingsView.vue',
  'frontend/src/styles/controls.css',
  'frontend/src/api/ai-access.ts',
];
const index = fs.readFileSync(path.join(build, 'index.html'), 'utf8');
const entry = [...index.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map(([,p]) => p);
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.ico':'image/x-icon','.png':'image/png','.woff2':'font/woff2'};
const state = {enabled:true, confirmed:true, pending:false, name:null};
const gate = () => {
  let release;
  const promise = new Promise(resolve => {release = resolve});
  return {promise, release};
};

async function waitGate(g, label) {
  let timer;
  try {
    await Promise.race([g.promise,new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error('Timed out waiting for '+label)),5000);
    })]);
  } finally {clearTimeout(timer)}
}

async function trial(browser, depart) {
  const ctx = await browser.newContext({viewport:{width:1280,height:900}, serviceWorkers:'block', reducedMotion:'no-preference'});
  const page = await ctx.newPage();
  const put = gate(), read = gate(), putSeen = gate(), readSeen = gate();
  const unknown = [], blocked = new Set(), pageErrors = [], traffic = [], unexpectedWrites = [];
  let gotInitial = false;
  const config = {language:'en',theme:{mode:'dark',accent:'#7761bc',text_size:14},docs:{},teams:{},plugins:{},explorer:{},concurrency:{},sync:{}};
  const project = {root:'D:/Synthetic/D1-QA',name:'D1 fixture',data_dir:'D:/Synthetic/D1-QA/.voxarium_studio',version,
    config,auth_required:false,vcs:null,is_git_repo:false,concurrency_limits:{},counts:{plugins:0,node_types:0,pipelines:0}};
  const t0 = performance.now(), ms = () => Math.round(performance.now()-t0);
  const served = new Set();
  await ctx.routeWebSocket('**/*', ws => {
    if (new URL(ws.url()).hostname !== new URL(origin).hostname) {
      blocked.add(ws.url()); ws.close(); return;
    }
    const send = (type,data) => ws.send(JSON.stringify({type,data,seq:0,ts:stamp}));
    send('system.hello',{version:version.version,seq:0,resumed_from:null});
    ws.onMessage(data => {if (JSON.parse(data).action === 'ping') send('system.pong',{});});
  });
  await ctx.route('**/*', async r => {
    const req = r.request(), u = new URL(req.url()), p = decodeURIComponent(u.pathname), m = req.method();
    const json = (data,status=200) => r.fulfill({status,json:data});
    if (u.origin !== origin) {blocked.add(req.url()); return r.abort('blockedbyclient')}
    if (p === host && (m === 'GET' || m === 'PUT')) {
      const event = {method:m,receivedMs:ms()};
      if (m === 'PUT') event.body = req.postDataJSON();
      traffic.push(event);
      if (m === 'PUT') {
        putSeen.release(); await put.promise;
        Object.assign(event,{status:503,releasedMs:ms()});
        return json({detail:{code:'offline'}},503); // deliberately does not mutate state
      }
      if (gotInitial) {readSeen.release(); await read.promise}
      gotInitial = true;
      Object.assign(event,{status:200,releasedMs:ms(),body:state});
      return json(state);
    }
    if (p.startsWith('/api/')) {
      if (m !== 'GET') {
        unexpectedWrites.push(m+' '+p);
        return json({detail:'Unmapped fixture write'},404);
      }
      switch (p) {
        case '/api/project': return json(project);
        case '/api/settings': return json(config);
        case '/api/status': return json({database:true,event_seq:0,ws_clients:1,jobs:[],agent_backends:{},vcs_backends:{}});
        case '/api/updates': return json({enabled:false,supported:false,state:'idle',available:false,log:[]});
        case '/api/sync': return json({enabled:false,state:'disabled',peers:[]});
        case '/api/project/task-counts': return json({in_progress:0,needs_review:0});
        case '/api/teams/member-options': return json({agent_backends:{},suggested_models:[],common_tools:[],effort_levels:[],permission_modes:[]});
        case '/api/ai-access/consumer': return json({detail:{code:'not_bound'}},409);
        case '/api/ai-access/registrations': return json({registrations:[]});
        case '/api/ai-access/exports': return json({exports:[]});
        case '/api/remote/servers': return json({items:[]});
        case '/api/plugins': case '/api/plugins/pages': case '/api/plugins/grammars':
        case '/api/settings/api-backends': case '/api/project/recent': case '/api/chats':
        case '/api/search/providers': case '/api/teams': return json([]);
      }
    }
    const f = path.resolve(build,'.'+p);
    if (m === 'GET' && f.startsWith(build+path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) {
      served.add(p);
      return r.fulfill({path:f,contentType:mime[path.extname(f)] || 'application/octet-stream'});
    }
    if (m === 'GET' && req.isNavigationRequest() && p === '/project-settings') {
      return r.fulfill({body:index,contentType:'text/html; charset=utf-8'});
    }
    unknown.push(m+' '+p); return r.fulfill({status:404});
  });
  page.on('pageerror', e => pageErrors.push(e.message));
  try {
    await page.addInitScript(() => {
      localStorage.setItem('voxarium_studio.locale','en');
      localStorage.setItem('voxarium_studio.appearance.mode','dark');
    });
    await page.goto(origin+'/project-settings',{waitUntil:'domcontentloaded'});
    const select = '[data-testid="ai-owner-host-toggle"]';
    const busy = select+'[aria-disabled="true"]', ready = select+'[aria-disabled="false"]';
    const sw = page.locator(select);
    const card = page.locator('#project-remote-ai [aria-busy]').first();
    await page.locator(ready+'[aria-checked="true"]').waitFor({timeout:5000});
    const summary = page.locator('#project-remote-ai summary.vxs-disclosure');
    await sw.scrollIntoViewIfNeeded();
    await sw.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    // Start the measurement after initial GET's OFF-to-ON mount animation has settled.
    await page.waitForFunction(selector => {
      const track = document.querySelector(selector+' .vxs-switch-track');
      const tr = track.getBoundingClientRect(), th = track.firstElementChild.getBoundingClientRect();
      return th.x+th.width/2-tr.x===36 && th.width===24;
    },select,{timeout:5000});
    await sw.evaluate(el => {
      const card = el.closest('[aria-busy]');
      const track = el.querySelector('.vxs-switch-track'), thumb = track.querySelector('.vxs-switch-thumb');
      const identify = node => node === el ? 'switch' : node?.matches('#project-remote-ai summary.vxs-disclosure') ?
        'advanced-summary' : node?.getAttribute('data-testid') || node?.tagName || null;
      const round = n => +n.toFixed(3);
      const snap = () => {
        const tr = track.getBoundingClientRect(), th = thumb.getBoundingClientRect();
        return {ariaChecked:el.getAttribute('aria-checked'),ariaDisabled:el.getAttribute('aria-disabled'),
          nativeDisabled:el.matches(':disabled'),busy:card.getAttribute('aria-busy'),
          X:round(th.x+th.width/2-tr.x),diameter:round(th.width),track:[round(tr.width),round(tr.height)],
          focus:identify(document.activeElement),switchFocusVisible:el.matches(':focus-visible'),
          status:card.querySelector('[role=status]')?.textContent.trim() ?? null,
          alert:card.querySelector('[role=alert]')?.textContent.trim() ?? null};
      };
      const frames = [], mutations = [], focus = [];
      new MutationObserver(records => {
        for (const r of records) mutations.push({old:r.oldValue, now:el.getAttribute('aria-checked')});
      }).observe(el,{attributeFilter:['aria-checked'],attributeOldValue:true});
      for (const type of ['focusin','focusout']) {
        document.addEventListener(type,e=>focus.push({type,target:identify(e.target),related:identify(e.relatedTarget)}),true);
      }
      let frame;
      function sample() {frames.push(snap());frame=requestAnimationFrame(sample)}
      sample();
      window.d1 = {snap, finish:() => {
        cancelAnimationFrame(frame);
        const values = key => [...new Set(frames.map(f => f[key]))];
        const range = key => [Math.min(...values(key)),Math.max(...values(key))];
        return {frameCount:frames.length,ariaChecked:values('ariaChecked'),X:range('X'),diameter:range('diameter'),mutations,focus};
      }};
    });
    const snap = () => page.evaluate(() => window.d1.snap());
    const counts = () => Object.fromEntries(['GET','PUT'].map(m => [m,traffic.filter(r => r.method===m).length]));
    const checkpoint = async () => ({...await snap(),hostRequests:counts()});
    const checks = {initial:await checkpoint()};
    assert.equal(checks.initial.focus,'switch');
    assert.equal(checks.initial.switchFocusVisible,true);
    await page.keyboard.press('Space');
    await waitGate(putSeen,'PUT');
    await page.locator(busy).waitFor({timeout:5000});
    await page.keyboard.press('Space');
    await page.waitForTimeout(120);
    checks.putPending = await checkpoint();
    put.release();
    await waitGate(readSeen,'reconciliation GET');
    await page.keyboard.press('Enter');
    // Leave the reply gated across many frames (past the legacy collapse).
    await page.waitForTimeout(350);
    checks.reconciling = await checkpoint();
    if (!depart) await card.screenshot({path:path.join(output,'D1-recheck-reconciling.png')});
    if (depart) {
      await page.keyboard.press('Tab');
      assert.equal(await summary.evaluate(el=>document.activeElement===el),true);
      checks.afterTab = await checkpoint();
    }
    read.release();
    await page.locator(ready).waitFor({timeout:5000});
    await page.waitForTimeout(220);
    checks.reconciled = await checkpoint();
    if (!depart) await card.screenshot({path:path.join(output,'D1-recheck-reconciled.png')});
    const observed = await page.evaluate(() => window.d1.finish());
    const pass = {
      onAtEveryPaintSample: observed.frameCount > 5 && observed.ariaChecked.join() === 'true' &&
        observed.X.every(n=>n===36) && observed.diameter.every(n=>n===24) && observed.mutations.length===0,
      busyDisabledSemantically: ['putPending','reconciling'].every(k=>checks[k].busy==='true' && checks[k].ariaDisabled==='true' && !checks[k].nativeDisabled),
      focus: ['initial','putPending','reconciling'].every(k=>checks[k].focus==='switch' && checks[k].switchFocusVisible) &&
        (depart ? checks.afterTab.focus==='advanced-summary' && checks.reconciled.focus==='advanced-summary' &&
          observed.focus.length===2 && observed.focus[0].type==='focusout' && observed.focus[0].target==='switch' &&
          observed.focus[1].type==='focusin' && observed.focus[1].target==='advanced-summary' :
          checks.reconciled.focus==='switch' && checks.reconciled.switchFocusVisible && observed.focus.length===0),
      countsAndFixture: JSON.stringify(traffic.map(r=>[r.method,r.status])) === JSON.stringify([['GET',200],['PUT',503],['GET',200]]) &&
        JSON.stringify(traffic[1]?.body) === '{"enabled":false}' && traffic[2]?.receivedMs >= traffic[1]?.releasedMs &&
        traffic[2]?.releasedMs-traffic[2]?.receivedMs >= 350 &&
        unexpectedWrites.length===0,
      responseSettled: checks.reconciled.ariaDisabled==='false' && checks.reconciled.busy==='false' && !!checks.reconciled.alert,
      noFixtureErrors: pageErrors.length===0 && unknown.length===0 && entry.every(p=>served.has(p)),
    };
    return {case:depart?'Tab to Advanced while GET is held':'Stay on switch',checks,observed,traffic,pass,
      blocked:[...blocked].sort(), pageErrors,unknown,unexpectedWrites};
  } finally {
    put.release(); read.release();
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch({executablePath:chrome,headless:true,
    args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND','--disable-preconnect','--disable-background-networking','--disable-component-update','--no-first-run']});
  try {
    const report = {browser:browser.version(), viewport:[1280,900], deviceScaleFactor:1, theme:'dark', language:'en', reducedMotion:'no-preference',
      version:version.version, sourcesSHA256:Object.fromEntries(sources.map(p=>[p,hash(p)])),
      assetsSHA256:Object.fromEntries(entry.map(p=>[p,hash(path.join(build,'.'+p))])),
      cases:[await trial(browser,false),await trial(browser,true)]};
    fs.writeFileSync(path.join(output,'D1-recheck-measurements.json'),JSON.stringify(report,null,2)+'\n');
    for (const run of report.cases) {
      process.stdout.write(run.case+': '+JSON.stringify(run.pass)+'\n');
      assert.ok(Object.values(run.pass).every(Boolean),run.case+' failed; see measurements');
    }
  } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1});
