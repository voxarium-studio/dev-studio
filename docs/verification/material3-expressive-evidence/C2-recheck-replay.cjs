'use strict';
// From frontend/: npm run build:only -- --outDir "<TASK-244/recheck/C2>/static" --emptyOutDir
// Then from repo root: node docs/verification/material3-expressive-evidence/C2-recheck-replay.cjs <fresh Vite outDir> <TASK-244/recheck/C2>
// PLAYWRIGHT_MODULE = path to existing playwright-core (or Node-resolvable name).
// CHROME_BIN = optional path to Chromium. All HTTP/WS handled in-process; no server.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const root = process.cwd(), staticDir = path.resolve(process.argv[2]), out = path.resolve(process.argv[3]);
fs.mkdirSync(out, {recursive:true}); process.env.TEMP = process.env.TMP = out;
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const read = p => fs.readFileSync(p);
const sha = p => createHash('sha256').update(read(p)).digest('hex');
const origin = 'https://c2-recheck.invalid', asset = '/api/plugins/unreal/assets/SettingsPage.js';
const index = path.join(staticDir,'index.html');
const version = JSON.parse(read(path.join(staticDir,'studio-version.json'))).version;
const pluginFile = 'backend/plugins_builtin/unreal/frontend/SettingsPage.js';
const sources = [pluginFile,'frontend/src/components/teams/TaskComposerDialog.vue',
  'frontend/src/components/ui/ModalDialog.vue','frontend/src/components/teams/TaskLauncher.vue'];
const report = {version, vite:JSON.parse(read(path.join(root,'frontend/node_modules/vite/package.json'))).version, sources:Object.fromEntries(sources.map(p=>[p,sha(path.join(root,p))])),
  assets:Object.fromEntries([index,...[...read(index).toString().matchAll(/(?:src|href)="\/?(assets\/[^"]+)"/g)]
    .map(m=>path.join(staticDir,m[1]))].map(p=>[path.relative(staticDir,p).replaceAll('\\','/'),sha(p)])), cases:[]};
const stamp = '2026-11-25T10:00:00Z', pause = ms => new Promise(r=>setTimeout(r,ms));
const opts={viewport:{width:1440,height:960},locale:'en-US',colorScheme:'dark',serviceWorkers:'block'};
const settingsFixture = {project:'D:/Synthetic/Fixture.uproject',transport:'auto'};
const fileRoute={id:'unreal-settings',plugin_id:'unreal',title:'Unreal',route:'/plugins/unreal/settings',icon:'gamepad-2',component_url:asset+'?v=c2-recheck'};
const unreal={id:'unreal',name:'Unreal Engine',version:'0.1.0',scope:'builtin',author:'Voxarium Studio',
  enabled:true,status:'loaded',node_types:[],pages:[fileRoute],previewers:[],search_providers:[]};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json',
  '.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.ico':'image/x-icon'};
const target = {
  dialog: '.vxs-dialog[role=dialog]', launcher: '.vxs-fab[aria-haspopup=dialog]:not(.vxs-fab--tonal)',
  create: '.vxs-dialog button[type=submit].vxs-btn--shape-press', save: '.vxs-btn--shape-press',
  autoStart: '.vxs-dialog footer input[type=checkbox]', transport: 'select[id$="-transport"]',
};
async function fixture(ctx, kind, status, result) {
  const config={language:'en',theme:{mode:'dark',accent:'#7761bc',text_size:14},docs:{},teams:{},plugins:{},explorer:{},concurrency:{},sync:{}};
  const project={root:'D:/Synthetic/C2',name:'C2 fixture',data_dir:'D:/Synthetic/C2/.voxarium_studio',
    version:{version},config,auth_required:false,vcs:null,is_git_repo:false,concurrency_limits:{},counts:{plugins:1,node_types:0,pipelines:0}};
  const team={id:'team-qa',name:'Fixture team',description:'Synthetic only',autostart_tasks:false,created_at:stamp,
    members:[{id:'developer',kind:'agent',builtin:null,name:'Fixture agent',team_id:'team-qa',role_title:'Developer',
      manager_id:null,can_assign_to:['*'],tags:[],agent_backend:'codex',model:'auto',effort:null,allowed_tools:[],skills:[],created_at:stamp}],tasks:[]};
  let release, seen;
  const pending = new Promise(r=>{release=r}), received = new Promise(r=>{seen=r});
  await ctx.routeWebSocket('**/*',ws=>{
    if(ws.url().replace(/^ws/,'http').startsWith(origin+'/')){
      const send=(type,data)=>ws.send(JSON.stringify({type,data,seq:0,ts:stamp}));
      send('system.hello',{version,seq:0,resumed_from:null});
      ws.onMessage(msg=>{if(JSON.parse(msg).action==='ping')send('system.pong',{})});
    }else{result.blocked.push(ws.url());ws.close()}
  });
  await ctx.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),p=decodeURIComponent(u.pathname),m=req.method();
    const json=(data,status=200)=>r.fulfill({status,json:data});
    if(u.origin!==origin){result.blocked.push(req.url());return r.abort('blockedbyclient')}
    if(p===asset){result.realUnrealModule=true;return r.fulfill({path:path.join(root,pluginFile),contentType:mime['.js']})}
    if(p.startsWith('/api/')){
      const write=async (success,okStatus)=>{
        const value=req.postDataJSON(), start=Date.now(), record={method:m,path:p,body:value};
        result.writes.push(record);seen();
        await pending;
        Object.assign(record,{status,delayMs:Date.now()-start});
        return status===503?json({detail:'Fixture: '+kind+' rejected'},503):json(success(value),okStatus);
      };
      switch(p){
        case '/api/project': return json(project);
        case '/api/settings': return json(config);
        case '/api/status': return json({database:true,event_seq:0,ws_clients:1,jobs:[],agent_backends:{},vcs_backends:{}});
        case '/api/updates': return json({enabled:false,supported:false,state:'idle',available:false,log:[]});
        case '/api/sync': return json({enabled:false,state:'disabled',peers:[]});
        case '/api/project/task-counts': return json({in_progress:0,needs_review:0});
        case '/api/plugins': return json([unreal]);
        case '/api/plugins/pages': return json([fileRoute]);
        case '/api/plugins/unreal/settings': return m==='GET'?json({id:'unreal',settings:settingsFixture}):
          write(value=>({id:'unreal',settings:value.settings}),200);
        case '/api/node-types': return json({node_types:[]});
        case '/api/teams': return json([team]);
        case '/api/teams/team-qa': return json(team);
        case '/api/teams/team-qa/tasks': return write(value=>{
          const task={...value,id:'task-qa',display_id:'QA-01',number:1,status:'todo',team_id:team.id,
            num_turns:0,total_cost_usd:0,total_tokens:0,created_at:stamp,error:null,archived:false};
          team.tasks.push(task);return task;
        },201);
        case '/api/ai-access/consumer': return json({detail:{code:'not_bound'}},409);
        case '/api/teams/member-options': return json({agent_backends:{},suggested_models:[],common_tools:[],
          effort_levels:[],permission_modes:[],studio_tool_prefix:'fixture'});
        case '/api/plugins/grammars':case '/api/settings/api-backends':case '/api/project/recent':case '/api/chats':
        case '/api/search/providers':case '/api/docs':case '/api/skills': return json([]);
      }
    }else{
      const f=path.resolve(staticDir,'.'+p);
      if(f.startsWith(staticDir+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())
        return r.fulfill({path:f,contentType:mime[path.extname(f)]||'application/octet-stream'});
      if(req.isNavigationRequest()&&!p.startsWith('/assets/'))return r.fulfill({path:index,contentType:mime['.html']});
    }
    result.unmapped.push(m+' '+p);return json({detail:'Unmapped fixture'},404);
  });
  const page=await ctx.newPage(); page.setDefaultTimeout(5000);
  page.on('pageerror',e=>result.pageErrors.push(e.message));
  await page.addInitScript(selectors=>{
    function classify(el){
      const tag=el.tagName, entry=Object.entries(selectors).find(([,s])=>el.matches(s));
      return {control:tag==='BODY'?'body':entry?.[0]||tag.toLowerCase(),tag,
        name:el.getAttribute('aria-label')||(tag==='BUTTON'?el.textContent.trim():null),
        disabled:el.matches(':disabled'),focusVisible:el.matches(':focus-visible')};
    }
    window.c2snap=()=>classify(document.activeElement);
    window.c2focus=[];
    document.addEventListener('focusin',e=>window.c2focus.push({atMs:Math.round(performance.now()),...classify(e.target)}),true);
  },target);
  await page.goto(origin+(kind==='create'?'/tasks':fileRoute.route),{waitUntil:'domcontentloaded'});
  return {page,release,received};
}
async function test(ctx, kind, status, move, result) {
  const {page,release,received}=await fixture(ctx,kind,status,result);
  const dialog=page.locator(target.dialog), button=page.locator(target[kind]), launcher=page.locator(target.launcher);
  const snap=()=>page.evaluate(()=>window.c2snap());
  const checkFocus=(actual,expected)=>assert.equal(actual.control,expected);
  try {
    if(kind==='create'){
      await launcher.focus(); await page.keyboard.press('Enter');
      await dialog.locator('input.vxs-field').first().fill('Synthetic C2 task');
    }else{
      await page.locator('#unreal-setting-project').fill('D:/Synthetic/Changed.uproject');
    }
    await button.focus();
    // Traverse back and forward by keyboard before activation to expose the focus ring.
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
    result.before=await snap();
    checkFocus(result.before,kind);
    assert.ok(result.before.focusVisible);
    await page.evaluate(()=>window.c2focus.length=0);
    await page.keyboard.press('Enter');
    for(let i=0;i<250&&!result.writes.length;i++)await pause(20);
    assert.equal(result.writes.length,1,'one write during busy state');
    await received;
    await page.waitForFunction(sel=>document.querySelector(sel)?.disabled,target[kind]);
    await pause(80);
    result.pending=await snap();
    result.buttonDisabled=await button.isDisabled();
    if(move){
      // Sequential keyboard navigation after browser/modal parked focus, with no element.focus().
      if(kind==='create'){
        await page.keyboard.press('Tab'); // The footer checkbox remains enabled during submission.
      }else{
        // Advance from the browser's sequential-focus starting point, wrapping to earlier fields if needed.
        for(let i=0;i<35;i++){
          await page.keyboard.press(i===0?'Shift+Tab':'Tab');
          if((await snap()).control==='transport')break;
        }
      }
      result.moved=await snap();
      checkFocus(result.moved,kind==='create'?'autoStart':'transport');
      assert.ok(result.moved.focusVisible && !result.moved.disabled);
    }
    await pause(550);
    const response=page.waitForResponse(r=>/\/(tasks|settings)$/.test(new URL(r.url()).pathname)&&r.request().method()!=='GET');
    release();
    result.observedStatus=(await response).status();
    if(status===503){
      const alert=(kind==='create'?dialog:page).getByRole('alert').filter({hasText:'Fixture: '+kind+' rejected'});
      await alert.waitFor(); result.feedback=await alert.innerText();
    }else if(kind==='save'){
      const saved=page.getByRole('status').filter({hasText:/Saved at/});
      await saved.waitFor(); result.feedback=await saved.innerText();
    }else{
      await dialog.waitFor({state:'hidden'}); result.feedback='dialog closed';
    }
    await pause(200);
    result.after=await snap();
    result.focusEvents=await page.evaluate(()=>window.c2focus);
    result.dialogOpen=await dialog.isVisible();
    result.expected=kind==='create'?(status===201?'launcher':move?'autoStart':'create'):move?'transport':'save';
    const expectedEvents=kind==='create'?
      ['dialog',...(move?['autoStart']:[]),...(status===201?['launcher']:move?[]:['create'])]:
      [move?'transport':'save'];
    result.pass=result.after.control===result.expected && result.after.focusVisible && !result.after.disabled &&
      JSON.stringify(result.focusEvents.map(event=>event.control))===JSON.stringify(expectedEvents) &&
      result.dialogOpen===(kind==='create'&&status===503) && result.pending.control===(kind==='create'?'dialog':'body') &&
      result.observedStatus===status && result.buttonDisabled &&
      result.writes.length===1 && result.writes[0].delayMs>=550 && (kind!=='save'||result.realUnrealModule) &&
      result.blocked.every(url=>url.startsWith('https://fonts.googleapis.com/'))&&!result.unmapped.length&&!result.pageErrors.length;
  }finally { release() }
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless:true,args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking','--disable-component-update','--no-first-run']});
  report.chromium=browser.version(); report.options=opts;
  try{
    for(const kind of ['create','save'])for(const status of [kind==='create'?201:200,503])for(const move of [false,true]){
      const result={kind,status,move,writes:[],unmapped:[],blocked:[],pageErrors:[]};
      report.cases.push(result);
      const ctx=await browser.newContext(opts);
      try {await test(ctx,kind,status,move,result)} catch(e){result.error=e.message;result.pass=false}
      finally{await ctx.close()}
      console.log(kind,status,move,JSON.stringify({pending:result.pending,moved:result.moved,after:result.after,pass:result.pass,error:result.error}));
    }
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(out,'C2-recheck-measurements.json'),JSON.stringify(report,null,2)+'\n');
  }
  if(report.cases.some(r=>!r.pass))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
