'use strict';
// Usage from repository root: node C-D-replay.cjs <built-static> <output-directory>
// PLAYWRIGHT_MODULE and CHROME_BIN point at existing dependencies. No network or Studio process.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = process.cwd(), staticDir = path.resolve(process.argv[2]), out = path.resolve(process.argv[3]);
fs.mkdirSync(out,{recursive:true}); process.env.TEMP=process.env.TMP=out;
const chrome = process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const origin='https://vxs-cd-fixture.invalid', asset='/api/plugins/unreal/assets/SettingsPage.js';
const entry=JSON.parse(fs.readFileSync(path.join(staticDir,'studio-version.json'),'utf8'));
const pluginFile=path.join(root,'backend/plugins_builtin/unreal/frontend/SettingsPage.js');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.ico':'image/x-icon'};
const args=['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND','--disable-preconnect','--disable-background-networking','--disable-component-update','--no-first-run'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async (f,label)=>{for(let i=0;i<120;i++){const r=await f(); if(r)return r; await sleep(18)} throw Error(label)};
const stamp='2026-11-25T10:00:00Z';
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const measuredSources=['frontend/src/styles/controls.css','frontend/src/styles/base.css','frontend/src/lib/touch-press.ts',
  'frontend/src/DesktopShell.vue','frontend/src/desktop/tabs.ts','frontend/src/components/teams/TaskComposerDialog.vue',
  'frontend/src/views/TasksView.vue','frontend/src/components/settings/RemoteAiAccessSettings.vue',
  'backend/plugins_builtin/unreal/frontend/SettingsPage.js'];
const report={C:[], D:[], errors:[], provenance:{...entry,pluginSHA256:sha(pluginFile),
  sourceSHA256:Object.fromEntries(measuredSources.map(p=>[p,sha(path.join(root,p))])),
  assets:fs.readFileSync(path.join(staticDir,'index.html'),'utf8').match(/assets\/[^"]+/g)}};
const member=(id,kind,builtin)=>({id,kind,builtin,name:'Fixture '+id,team_id:'team-qa',role_title:id,
  manager_id:builtin==='director'?null:'director',can_assign_to:['*'],tags:[],agent_backend:'codex',
  model:'auto',effort:null,allowed_tools:[],skills:[],created_at:stamp});
const fileRoute={id:'unreal-settings',plugin_id:'unreal',title:'Unreal',route:'/plugins/unreal/settings',icon:'gamepad-2',component_url:asset+'?v=fixture'};
const unreal={id:'unreal',name:'Unreal Engine',version:'0.1.0',scope:'builtin',author:'Voxarium Studio',enabled:true,status:'loaded',
  node_types:[],pages:[fileRoute],previewers:[],search_providers:[]};
const starter={project:'D:/Fixture/QAGame.uproject',transport:'auto'};
async function setup(ctx,v,kind){
  const config={language:v.lang,theme:{mode:v.theme,accent:'#7761bc',text_size:14},docs:{},teams:{},plugins:{},explorer:{},concurrency:{},sync:{}};
  const project={root:'D:/Synthetic/Expressive-QA',name:'Expressive fixture',data_dir:'D:/Synthetic/Expressive-QA/.voxarium_studio',
    version:entry,config,auth_required:false,vcs:null,is_git_repo:false,concurrency_limits:{},counts:{plugins:1,node_types:0,pipelines:0}};
  const team={id:'team-qa',name:'Fixture team',description:'Synthetic only',autostart_tasks:false,created_at:stamp,
    members:[member('director','human','director'),member('developer','agent',null)],tasks:[]};
  let dataset={enabled:false,confirmed:true,pending:false,name:null}, stored={...starter};
  const io={writes:[],reads:[],unknown:[],blocked:[],settings:[],fail:false,gates:{}, commitBeforeReject:false, pendingReply:false};
  io.hold=name=>{let release; io.gates[name]=new Promise(r=>{release=r}); return ()=>{delete io.gates[name];release()}};
  await ctx.routeWebSocket('**/*',ws=>{
    if(new URL(ws.url()).hostname!==new URL(origin).hostname){io.blocked.push(ws.url()); return ws.close()}
    const send=(type,data)=>ws.send(JSON.stringify({type,data,seq:0,ts:stamp}));
    send('system.hello',{version:entry.version,seq:0,resumed_from:null});
    ws.onMessage(msg=>{if(JSON.parse(msg).action==='ping')send('system.pong',{})});
  });
  await ctx.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),p=decodeURIComponent(u.pathname),m=req.method();
    const json=(data,status=200)=>r.fulfill({status,json:data});
    if(u.origin!==origin){io.blocked.push(req.url());return r.abort('blockedbyclient')}
    if(p===asset){io.reads.push('actual unreal module');return r.fulfill({path:pluginFile,contentType:mime['.js']})}
    if(p.startsWith('/api/')){
      io.reads.push(m+' '+p);
      const body=()=>req.postDataJSON();
      const write=async (name,key)=>{
        const value=body();io.writes.push({name,m,p,value});if(io.gates[name])await io.gates[name];
        return [value[key],io.fail];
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
        case '/api/plugins/unreal/settings': {
          if(m==='GET')return json({id:'unreal',settings:stored});
          const [value,fail]=await write('save','settings');
          if(fail)return json({detail:'Fixture: save rejected'},503);
          stored=value;return json({id:'unreal',settings:stored});
        }
        case '/api/node-types': return json({node_types:[]});
        case '/api/teams': return json([team]);
        case '/api/teams/team-qa': {
          if(m==='GET')return json(team);
          const [value,fail]=await write('autostart','autostart_tasks');
          if(fail)return json({detail:'Fixture: Autostart rejected'},503);
          team.autostart_tasks=value; return json(team);
        }
        case '/api/teams/team-qa/tasks': {
          const [title,fail]=await write('create','title');
          if(fail) return json({detail:'Fixture: create rejected'},503);
          const task={...body(),title,id:'task-qa',display_id:'QA-01',number:1,status:'todo',team_id:team.id,
            num_turns:0,total_cost_usd:0,total_tokens:0,created_at:stamp,error:null,archived:false};
          team.tasks.push(task); return json(task,201);
        }
        case '/api/teams/member-options':return json({agent_backends:{},suggested_models:[],common_tools:[],
          effort_levels:[],permission_modes:[],studio_tool_prefix:'fixture'});
        case '/api/ai-access/consumer':return json({detail:{code:'not_bound'}},409);
        case '/api/ai-access/host': {
          if(m==='GET'){if(io.gates.reread)await io.gates.reread;return json(dataset)}
          const [value,fail]=await write('host','enabled');
          if(!fail||io.commitBeforeReject)dataset={enabled:value,confirmed:!io.pendingReply,pending:io.pendingReply,name:null};
          if(fail)return json({detail:{code:'offline'}},503);
          return json(dataset);
        }
        case '/api/ai-access/host/producer':return json({export_id:'fixture-export',export_revision:1,sessions:[],devices:[],shares:[]});
        case '/api/ai-access/registrations':return json({registrations:[]});
        case '/api/ai-access/exports':return json({exports:[]});
        case '/api/remote/servers':return json({items:[]});
        case '/api/plugins/grammars':case '/api/settings/api-backends':case '/api/project/recent':case '/api/chats':
        case '/api/search/providers':
        case '/api/docs':case '/api/skills': return json([]);
      }
      io.unknown.push(m+' '+p);return json({detail:'Unmapped fixture'},404);
    }
    const f=path.resolve(staticDir,'.'+p);
    if(f.startsWith(staticDir+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())
      return r.fulfill({path:f,contentType:mime[path.extname(f)]||'application/octet-stream'});
    if(req.isNavigationRequest()&&!p.startsWith('/assets/')) return r.fulfill({path:path.join(staticDir,'index.html'),contentType:mime['.html']});
    io.unknown.push(m+' '+p);return r.fulfill({status:404});
  });
  const page=ctx.pages()[0]||await ctx.newPage();
  await page.addInitScript(({lang,theme,shell})=>{
    localStorage.setItem('voxarium_studio.locale',lang);
    localStorage.setItem('voxarium_studio.appearance.mode',theme);
    if(!shell)return;
    const st={role:'shell',window:{windowId:'fixture-window',revision:1,tabIds:[],activeTabId:null,
      insets:{top:44,left:0,right:0,bottom:0}},tabs:[]};
    window.fixtureIPC=[];window.fixtureIPCDelay=0;
    let menuOpen=false;
    window.voxariumTabs={bootstrap:async()=>st,getState:async()=>st,onStateChange:()=>()=>{},setDragGeometry:async()=>{},
      recentProjects:async()=>[],pickerStatus:async()=>({available:true,reason:'',home:'',default_start:''}),
      setMenuOpen:async opts=>{window.fixtureIPC.push(opts.open);if(window.fixtureIPCDelay)await new Promise(r=>setTimeout(r,window.fixtureIPCDelay));menuOpen=opts.open;}};
  },{...v,shell:kind==='shell'});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  const route={shell:'/',create:'/tasks',save:fileRoute.route,autostart:'/tasks',host:'/project-settings'}[kind];
  await page.goto(origin+route,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(v=>document.documentElement.lang===v.lang && document.documentElement.dataset.theme===v.theme,v);
  return {page,io,errors};
}
function install(el){
  function sample(){
    const t=el.querySelector('.vxs-switch-track'), h=t?.querySelector('.vxs-switch-thumb');
    const b=el.getBoundingClientRect(), s=getComputedStyle(el), ps=getComputedStyle(el,'::before');
    const hit=(x,y)=>el.contains(document.elementFromPoint(x,y));
    const box=[b.x,b.y,b.width,b.height].map(x=>+x.toFixed(2));
    const range=document.createRange(); range.selectNodeContents(el); const tx=range.getBoundingClientRect();
    const labelInside=tx.left>=b.left-.05&&tx.right<=b.right+.05;

    const info={t:performance.now(), box, offset:[el.offsetWidth,el.offsetHeight],
      hit:[hit(b.x+b.width/2,b.top+1),hit(b.x+b.width/2,b.bottom-1),hit(b.left+1,b.y+b.height/2),
        hit(b.right-1,b.y+b.height/2),hit(b.x+b.width/2,b.y+b.height/2),hit(b.left+2,b.top+2)],
      elScroll:[el.clientWidth,el.scrollWidth], labelInside, label:el.textContent.trim(), active:el.matches(':active'),
      focus:document.activeElement===el,focusVisible:el.matches(':focus-visible'),outline:[s.outlineStyle,s.outlineWidth,s.outlineOffset],
      activeTag:document.activeElement?.tagName, activeClass:String(document.activeElement?.className||'').split(' ')[0],
      touch:el.hasAttribute('data-vxs-touch-pressed'),disabled:el.matches(':disabled'),ariaDisabled:el.getAttribute('aria-disabled'),
      busy:el.closest('[aria-busy]')?.getAttribute('aria-busy')??null, checked:el.getAttribute('aria-checked'),
      scale:s.scale, translate:s.translate, fg:s.color, bg:ps.backgroundColor, layer:ps.backgroundImage,
      radius:parseFloat(ps.borderTopLeftRadius)||0, elRadius:s.borderTopLeftRadius,
      duration:ps.transitionDuration, face:s.transform, wrap:s.whiteSpace, pointerFace:ps.pointerEvents};
    if(t){
      const tr=t.getBoundingClientRect(), hr=h.getBoundingClientRect(), hs=getComputedStyle(h), ts=getComputedStyle(t);
      const refresh=el.closest('label')?.nextElementSibling;
      const rr=refresh?.getBoundingClientRect();
      info.refreshHit=rr?refresh.contains(document.elementFromPoint(rr.x+rr.width/2,rr.y+rr.height/2)):null;
      info.trackBeyondHit=[hit(tr.x+tr.width/2,tr.y-3),hit(tr.x+tr.width/2,tr.bottom+3)];
      info.trackInk=hs.backgroundColor;
      info.trackStroke=ts.borderTopColor;

      Object.assign(info,{count:el.querySelectorAll('.vxs-switch-thumb').length,
        track:[tr.width,tr.height], trackRadius:ts.borderRadius, trackColor:ts.backgroundColor,
        trackDuration:ts.transitionDuration,
        trackAria:t.getAttribute('aria-hidden'), center:+(hr.x+hr.width/2-tr.x).toFixed(3),
        crossCenter:+(hr.y+hr.height/2-tr.y).toFixed(3),
        dial:[+hr.width.toFixed(3),+hr.height.toFixed(3)], circle:hs.borderRadius, dialDuration:hs.transitionDuration});
    }
    return info;
  }
  window.measureCD=sample;
  window.measureRun=(ms)=>{
    const data=[],start=performance.now();
    return new Promise(resolve=>{
      function frame(){
        const obj=sample();obj.t=+(obj.t-start).toFixed(2);data.push(obj);
        if(obj.t<ms)requestAnimationFrame(frame);else resolve(data)
      }
      frame();
    });
  };
}
const snap=page=>page.evaluate(()=>window.measureCD());
const run=async(page,ms=210)=>page.evaluate(n=>{window.framesCD=window.measureRun(n)},ms);
const frames=page=>page.evaluate(()=>window.framesCD);
const frameWith=(data,key,lo,hi)=>data.find(s=>s[key]>lo+.02&&s[key]<hi-.02)||null;
const brief=(series,keys)=>series.map(s=>Object.fromEntries(['t',...keys].map(k=>[k,s[k]])));
async function pos(loc){ await loc.scrollIntoViewIfNeeded(); const b=await loc.boundingBox(); return {x:b.x+b.width/2,y:b.y+b.height/2}; }
async function focus(loc,page){
  await pos(loc);await loc.focus();
  if(!await loc.evaluate(e=>e.matches(':focus-visible'))){await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');}
  if(!await loc.evaluate(e=>document.activeElement===e && e.matches(':focus-visible'))) {
    await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  }
}
async function touch(ctx,page,point){const cdp=await ctx.newCDPSession(page); await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});return async(type='touchCancel')=>{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:[]});await cdp.detach()};}
async function shot(page,loc,name) {
  const b=await loc.boundingBox(),{w,h,dpr}=await page.evaluate(()=>({w:innerWidth,h:innerHeight,dpr:devicePixelRatio}));
  // Browser page zoom offsets the Chromium clip coordinates. Keep those PNGs uncropped.
  if(dpr!==1){await loc.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,name+'.png'),scale:'device',timeout:3000});return;}

  const clip={x:Math.max(0,b.x-14),y:Math.max(0,b.y-14), width:Math.min(w-b.x+14,b.width+28),height:Math.min(h-b.y+14,b.height+28)};
  await page.screenshot({path:path.join(out,name+'.png'),clip,scale:'device',timeout:3000});
}
function derived(sample){
  const channels=c=>{
    const cssColor=c.match(/(?:color\(srgb|rgba?\()[^)]+\)/)?.[0];
    if(!cssColor)return [];
    const srgb=cssColor.startsWith('color('), n=cssColor.match(/[-.\d]+/g).map(Number);
    return srgb?n.map((x,i)=>i<3?x*255:x):n;
  };
  const luminance=values=>values.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
    .reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
  const fg=channels(sample.fg),bg=channels(sample.bg),l=channels(sample.layer);
  const base=bg.slice(0,3).map((x,i)=>l.length>=4?x*(1-l[3])+l[i]*l[3]:x);
  const a=luminance(fg),b=luminance(base);
  return +((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2);
}
async function cRun(ctx,v,kind,info){
  const {page,io,errors}=info;
  const btn=page.locator('.vxs-btn--shape-press');
  if(kind==='create'){
    const fab=page.locator('.vxs-fab:not(.vxs-fab--tonal)');await fab.waitFor();await fab.click();
  }
  await btn.waitFor(); await page.evaluate(()=>document.fonts.ready);
  const add=async()=>{if(kind==='create'){
    await page.getByRole('dialog').locator('input.vxs-field').first().fill('Synthetic C task');
  }};
  const name=kind==='shell'?'ipc':kind;
  const count=()=>kind==='shell'?page.evaluate(()=>window.fixtureIPC.filter(x=>x).length):Promise.resolve(io.writes.filter(x=>x.name===name).length);
  const data={kind,variant:v,env:await page.evaluate(()=>({viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,scale:visualViewport.scale,
    fine:matchMedia('(pointer:fine)').matches,coarse:matchMedia('(pointer:coarse)').matches,lang:document.documentElement.lang,
    theme:document.documentElement.dataset.theme})),checks:{}};
  assert.equal(data.env.coarse,v.touch);
  assert.equal(data.env.dpr,v.zoom ?? 1);
  report.C.push(data);
  await btn.evaluate(install);
  if(kind==='create'){
    await pos(btn);
    const q=await pos(btn);await page.mouse.move(q.x,q.y);await page.mouse.down();await sleep(130);
    data.disabled=await snap(page);await page.mouse.up();
  }
  await add();
  await until(()=>btn.isEnabled(),'pilot button enabled');
  let q=await pos(btn); await focus(btn,page);
  data.rest=await snap(page);
  await run(page,210);
  let stop;
  if(v.touch)stop=await touch(ctx,page,q);else{await page.mouse.move(q.x,q.y);await page.mouse.down()}
  await sleep(125);
  data.press=await snap(page);
  if(v.touch)await stop();else{await page.mouse.move(q.x,Math.max(2,q.y-85));await page.mouse.up()}
  data.pressFrames=brief(await frames(page),['radius','focus','active','touch','box']);
  await sleep(140);data.release=await snap(page);data.cancelWrites=await count();
  data.contrast=[derived(data.rest),derived(data.press)];
  const R=data.rest.radius;
  data.checks.nominal=R===(v.touch?24:20)&&data.press.radius===8&&data.release.radius===R;
  data.checks.intermediate=!!frameWith(data.pressFrames,'radius',8,R);
  data.checks.fixedGeometry=JSON.stringify(data.rest.box)===JSON.stringify(data.press.box)&&JSON.stringify(data.rest.hit)===JSON.stringify(data.press.hit)
    &&data.rest.hit.slice(0,5).every(Boolean)&&data.press.scale==='none';
  data.checks.labelNotClipped=data.rest.labelInside&&data.press.labelInside;
  data.checks.focusAndContrast=data.rest.focus&&data.rest.focusVisible&&data.contrast.every(n=>n>=4.5);
  data.checks.cancelNoAction=data.cancelWrites===0&&(!v.touch||data.press.touch&&!data.release.touch);
  if(data.disabled)data.checks.disabled=data.disabled.disabled&&data.disabled.radius===R;
  if(!v.touch){
    if(kind==='shell'){
      await focus(btn,page);await shot(page,btn,'C-open-rest');
      await page.keyboard.down('Space');
      await until(async()=>{
        const r=(await snap(page)).radius;return r>8.1&&r<19.9
      },'press transition visible before freeze').catch(()=>{});
      const frozen=await btn.evaluate(e=>{
        const moves=e.getAnimations({subtree:true}).filter(a=>a.transitionProperty?.includes('radius'));
        for(const a of moves){a.pause();a.currentTime=10}
        return moves.length;
      });
      if(frozen){data.stillIntermediate=await snap(page);await shot(page,btn,'C-open-intermediate');
        await btn.evaluate(e=>e.getAnimations({subtree:true}).filter(a=>a.transitionProperty?.includes('radius')).forEach(a=>a.play()));}
      await sleep(145);data.spaceDown=await snap(page);await shot(page,btn,'C-open-pressed');
      await page.keyboard.up('Space');
      await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({state:'hidden'});
      data.restoredFocus=(await snap(page)).focus;data.spaceWrites=await count();
      data.checks.space=data.spaceDown.radius===8&&data.spaceDown.focus&&data.restoredFocus&&data.spaceWrites===1;
    } else {
      await focus(btn,page);await page.keyboard.down('Space');await sleep(140);data.spaceDown=await snap(page);
      // Move focus while the key is still held; releasing elsewhere must not submit.
      await btn.evaluate(e=>e.blur());await sleep(150);data.spaceBlur=await snap(page);
      await page.keyboard.up('Space');data.spaceBlurWrites=await count();
      data.checks.space=data.spaceDown.radius===8&&data.spaceDown.focus&&data.spaceBlur.radius===data.rest.radius&&!data.spaceBlurWrites;
    }
  }
  // Reverse a release that is still in flight, without firing the domain command.
  q=await pos(btn);
  async function quickDown(){
    if(v.touch)return touch(ctx,page,q);
    await page.mouse.move(q.x,q.y);await page.mouse.down();
    return async()=>{await page.mouse.move(q.x,Math.max(2,q.y-85));await page.mouse.up()};
  }
  stop=await quickDown();await sleep(115);
  await run(page,260);await stop(); await sleep(23);
  const prior=await snap(page);stop=await quickDown(); const retarget=await snap(page);
  await sleep(116);await stop();await sleep(150);
  data.retry={prior,retarget,frames:brief(await frames(page),['radius','touch','active'])};
  data.checks.quickRetarget=data.retry.frames.some(x=>x.radius>8.1&&x.radius<R-.1)&&prior.radius<R&&retarget.radius<R;
  // Blur the actual focused button during a pointer hold (without ending the gesture).
  await focus(btn,page);stop=await quickDown();await sleep(115);
  await btn.evaluate(e=>e.blur());await sleep(150); data.pointerBlur=await snap(page);
  await stop();await sleep(130);
  data.checks.blurClears=data.pointerBlur.radius===R;
  // Change OS preference with this control still mounted; verify an independent paint layer.
  await page.emulateMedia({reducedMotion:'reduce'});
  await sleep(145);data.reduceRest=await snap(page);
  stop=await quickDown();await sleep(110);data.reducePress=await snap(page);await stop();
  data.checks.reduce=data.reducePress.radius===R&&data.reducePress.duration.split(', ').every(x=>x==='0s')&&data.reducePress.scale==='none';
  await focus(btn,page);
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  const forcedRest=await snap(page), next=await quickDown();await sleep(110);const forcedDown=await snap(page);await next();
  data.forced={rest:forcedRest,pressed:forcedDown};
  await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'none'});
  const before=await count();
  if(kind==='shell'){
    await page.evaluate(()=>{window.fixtureIPCDelay=550});
    await focus(btn,page);await page.keyboard.press('Enter');await sleep(45);
    await focus(btn,page);
    await page.keyboard.press('Enter');await sleep(45); data.ipcWhilePending=await count()-before;
    await page.getByRole('dialog').waitFor(); data.ipcOpened=await count()-before;
    data.checks.busyGuard=data.ipcOpened===1;
    await page.evaluate(()=>{window.fixtureIPCDelay=0});await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({state:'hidden'});
    if(v.touch){
      const opening=await count(), target=await pos(btn), release=await touch(ctx,page,target);
      await release('touchEnd');
      await page.getByRole('dialog').waitFor();data.touchOpens=await count()-opening;
      await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
    }
  }else{
    const release=io.hold(name);io.fail=true;
    await focus(btn,page);await page.keyboard.press('Enter');
    await until(()=>io.writes.some(x=>x.name===name),'write on Enter');
    await until(()=>btn.isDisabled(),'busy control disabled');
    data.busy=await snap(page);
    const q=await pos(btn); await page.mouse.click(q.x,q.y); await page.keyboard.press('Space'); await page.keyboard.press('Enter');
    data.busyWrites=await count()-before;
    release();await until(()=>btn.isEnabled(),'control reenabled after 503');data.afterFailure=await snap(page);
    io.fail=false;await focus(btn,page);
    if(v.touch){
      const p=await pos(btn), release=await touch(ctx,page,p);await release('touchEnd');
    }else if(kind==='save')await page.keyboard.press('Space');
    else {const p=await pos(btn);await page.mouse.click(p.x,p.y);}

    await until(async()=>await count()-before===2,'one retry accepted');
    if(kind==='create'){
      await page.getByRole('dialog').waitFor({state:'hidden'});
      data.returnedToLauncher=await page.locator('.vxs-fab:not(.vxs-fab--tonal)').evaluate(e=>document.activeElement===e);
    }else{
      await until(()=>btn.isEnabled(),'save enabled again');data.afterSave=await snap(page);
    }
    data.afterSuccess=await count()-before;
    data.checks.busyGuard=data.busy.disabled&&data.busy.radius===R&&data.busyWrites===1&&data.afterSuccess===2;
  }
  data.writes=io.writes;data.unknown=io.unknown;data.blocked=io.blocked;data.pageErrors=errors;
  data.realUnrealModule=io.reads.includes('actual unreal module');
  console.log('C',kind,v.id,JSON.stringify(data.checks));
}
async function dRun(ctx,v,kind,{page,io,errors}){
  const sw=kind==='host'?page.getByTestId('ai-owner-host-toggle'):page.locator('.task-board-options [role=switch]');
  if(kind==='autostart'&&!await sw.isVisible()) {
    const opt=page.locator('.task-board-header button[aria-controls]');if(await opt.isVisible())await opt.click();
  }
  await sw.waitFor(); await until(()=>sw.isEnabled(),'switch ready');
  await sw.evaluate(install); await focus(sw,page);
  const data={kind,variant:v,env:await page.evaluate(()=>({viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,
    fine:matchMedia('(pointer:fine)').matches,coarse:matchMedia('(pointer:coarse)').matches,lang:document.documentElement.lang,
    theme:document.documentElement.dataset.theme})),checks:{},steps:[]};
  assert.equal(data.env.coarse,v.touch);
  assert.equal(data.env.dpr,v.zoom ?? 1);
  report.D.push(data);
  const count=()=>io.writes.filter(x=>x.name===kind).length;
  const reads=()=>io.reads.filter(x=>x==='GET /api/ai-access/host').length;
  data.rest=await snap(page);data.accessible=await sw.ariaSnapshot();
  let q=await pos(sw),stop;
  if(v.touch)stop=await touch(ctx,page,q);else{await page.mouse.move(q.x,q.y);await page.mouse.down();stop=async()=>{await page.mouse.move(q.x,Math.max(2,q.y-85));await page.mouse.up()}}
  await sleep(155);data.heldOff=await snap(page);await stop();await sleep(155);
  if(kind==='host'&&v.touch)await shot(page,sw,'D-host-target');
  data.afterCancel=await snap(page);data.cancelWrites=count();
  data.checks.trackAndThumb=JSON.stringify(data.rest.track)==='[52,32]'&&data.rest.trackAria==='true'
    &&data.rest.count===1&&data.rest.center===17&&data.rest.dial[0]===16&&data.rest.circle==='50%';
  data.checks.target=(!v.touch||data.rest.box[3]>=48)&&data.rest.hit.slice(0,5).every(Boolean);
  data.checks.press=data.heldOff.center===17&&data.heldOff.dial[0]===28&&data.afterCancel.dial[0]===16&&data.cancelWrites===0;
  async function action(name,key, desired, {fail=false,reread=false,reduce=false,mouse=false,tap=false,spam=true}={}){
    const step={name, key, desired, fail};
    data.steps.push(step);
    await focus(sw,page);step.before=await snap(page);const initial=step.before.checked;
    const base=count(), readBase=reads(), release=io.hold(kind), readRelease=reread?io.hold('reread'):null;
    io.fail=fail;
    if(tap){ await pos(sw); const b=await sw.boundingBox(); const release=await touch(ctx,page,{x:b.x+b.width/2,y:b.y+2});await release('touchEnd'); }
    else if(mouse){ const p=await pos(sw); await page.mouse.click(p.x,p.y); }else await page.keyboard.press(key);
    await until(()=>count()===base+1,'switch write '+name);
    await until(async()=>{const s=await snap(page);return s.busy==='true'},'switch busy '+name);
    step.pending=await snap(page);
    if(kind==='host'&&v.touch&&name==='fail on -> off')await shot(page,page.locator('#project-remote-ai label.vxs-choice').first(),'D-host-pending-on');
    if(spam){const pos0=await pos(sw); await page.mouse.click(pos0.x,pos0.y);await page.keyboard.press('Space');await page.keyboard.press('Enter');}
    step.pendingWrites=count()-base;
    await run(page,235);release();
    if(readRelease){
      await until(()=>reads()>readBase,'failure reread');await sleep(155);
      step.duringRead=await snap(page);
      if(kind==='host'&&v.touch&&name==='fail on -> off')await shot(page,page.locator('#project-remote-ai label.vxs-choice').first(),'D-host-reread-off');
      readRelease();
    }
    await until(async()=>!(await snap(page)).disabled&&(await snap(page)).busy!=='true','switch no longer busy');
    step.frames=brief(await frames(page),['checked','center','dial','count','focus','busy','track']);
    if(readRelease)await sleep(145);
    step.after=await snap(page);step.nWrites=count()-base;step.nReads=reads()-readBase;
    step.passPending=step.pending.checked===initial&&step.pending.center===step.before.center&&step.pendingWrites===1;
    const endCenter=desired?36:17, endDiameter=desired?24:16;
    step.passEnd=step.after.checked===String(desired)&&step.after.center===endCenter&&step.after.dial[0]===endDiameter&&step.nWrites===1;
    step.passIntermediate=fail?null:reduce?!frameWith(step.frames,'center',17,36):!!frameWith(step.frames,'center',17,36);
    step.accessibility=await sw.ariaSnapshot();
  }
  await action('fail off -> on','Space',false,{fail:true,reread:kind==='host'});
  await action('off -> on','Enter',true,{spam:false});
  // Press the on switch and cancel without extra write or changing its center.
  q=await pos(sw);
  if(v.touch)stop=await touch(ctx,page,q);else{await page.mouse.move(q.x,q.y);await page.mouse.down();stop=async()=>{await page.mouse.move(q.x,Math.max(2,q.y-85));await page.mouse.up()}}
  await sleep(150);data.heldOn=await snap(page);await stop();await sleep(140);
  await action('fail on -> off','Space',true,{fail:true,reread:kind==='host'});
  await action('on -> off','Space',false);
  const reverseWrites=count();
  data.reversal=await sw.evaluate(e=>new Promise(resolve=>{
    const start=performance.now(), samples=[];
    let resubmitted=false;
    // Drive a second write while render motion is halfway. Keyboard/finger paths are checked separately.
    e.click();
    function frame(){
      const o=window.measureCD(), t=+(o.t-start).toFixed(2);
      samples.push({t,center:o.center,diameter:o.dial[0],checked:o.checked,count:o.count});
      if(!resubmitted && o.checked==='true' && o.center>17.1&&o.center<35.9&&!e.disabled){
        resubmitted=true;e.click();
      }
      if(t<280)requestAnimationFrame(frame);
      else resolve({resubmitted,samples});
    }
    requestAnimationFrame(frame);
  }));
  data.reversal.writes=count()-reverseWrites;
  if((await snap(page)).checked==='true') await action('prepare reduce: on -> off','Space',false);
  await page.emulateMedia({reducedMotion:'reduce'});
  q=await pos(sw);
  if(v.touch)stop=await touch(ctx,page,q);else{await page.mouse.move(q.x,q.y);await page.mouse.down();stop=async()=>{await page.mouse.move(q.x,Math.max(2,q.y-85));await page.mouse.up()}}
  await sleep(80);data.reduceHeld=await snap(page);await stop();
  await action('reduce off -> on','Enter',true,{reduce:true,mouse:!v.touch,tap:v.touch});
  await action('reduce on -> off','Space',false,{reduce:true});
  data.checks.retarget=data.reversal.resubmitted&&data.reversal.writes===2
    &&data.reversal.samples.at(-1).center===17
    &&Math.max(...data.reversal.samples.map(s=>s.center))<36;
  data.checks.reduce=data.reduceHeld.dial[0]===16&&data.reduceHeld.dialDuration.split(', ').every(x=>x==='0s');
  data.checks.stateAndRequests=data.steps.every(x=>x.passPending&&x.passEnd&&x.passIntermediate!==false);
  data.checks.stableAriaAfterRejectedOff=data.steps.filter(s=>s.fail&&s.before.checked==='true').every(s=>!s.duringRead||s.duringRead.checked==='true');
  await focus(sw,page);await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  data.forced=await snap(page);
  data.writes=io.writes;data.pageErrors=errors;data.unknown=io.unknown;data.blocked=io.blocked;
  console.log('D',kind,v.id,JSON.stringify(data.checks));
}
const variants=[
 {id:'wide-en-dark-fine',lang:'en',theme:'dark',touch:false,viewport:{width:1440,height:960}},
 {id:'narrow-ru-light-coarse-150',lang:'ru',theme:'light',touch:true,viewport:{width:540,height:1080},zoom:1.5}
];
(async()=>{
  const browser=await chromium.launch({executablePath:chrome,headless:true,args});
  report.provenance.chromium=browser.version();
  try{
    for(const v of variants)for(const kind of ['shell','create','save','autostart','host']){
      const selected=process.env.CD_CASE;
      if(selected&&!selected.split(',').includes(v.id+':'+kind)&&!selected.split(',').includes(kind))continue;
      const options={viewport:v.viewport,deviceScaleFactor:1,hasTouch:v.touch,locale:v.lang==='en'?'en-US':'ru-RU',
        colorScheme:v.theme,serviceWorkers:'block',reducedMotion:'no-preference'};
      const ctx=v.zoom?await chromium.launchPersistentContext(fs.mkdtempSync(path.join(out,'zoom-profile-')),{...options,executablePath:chrome,headless:true,args:[...args,'--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1']}):await browser.newContext(options);
      ctx.setDefaultTimeout(3500);
      try{
        if(v.zoom){
          const p=ctx.pages()[0];await p.goto('chrome://settings/appearance',{waitUntil:'domcontentloaded'});
          await p.locator('settings-appearance-page #zoomLevel').selectOption(''+v.zoom);
        }
        const setupResult=await setup(ctx,v,kind);
        if(['shell','create','save'].includes(kind))await cRun(ctx,v,kind,setupResult);else await dRun(ctx,v,kind,setupResult);
      }catch(e){report.errors.push([v.id,kind,e.stack]);console.error(v.id,kind,e.stack);}
      finally{await ctx.close();}
    }
  }finally{
    await browser.close();
    for(const k of ['C','D'])fs.writeFileSync(path.join(out,k+'-measurements.json'),JSON.stringify({provenance:report.provenance,scenarios:report[k],errors:report.errors},null,2)+'\n');
  }
  if(report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
