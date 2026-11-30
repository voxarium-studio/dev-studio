'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto'), {execFileSync}=require('node:child_process'), Module=require('node:module');
const repo=process.cwd(), [staticDirArg,tempArg]=process.argv.slice(2);
assert(staticDirArg && tempArg,'Usage from repo root: node A-replay.cjs STATIC A_TEMP');
const staticDir=path.resolve(staticDirArg), temp=path.resolve(tempArg), old=path.join(temp,'repo');
const chrome=process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pw=process.env.PLAYWRIGHT_MODULE || require.resolve('playwright-core');
process.env.PLAYWRIGHT_MODULE=pw;
process.env.TEMP=process.env.TMP=path.join(temp,'session-cache');
fs.mkdirSync(process.env.TEMP,{recursive:true});fs.mkdirSync(old,{recursive:true});
process.argv[3]=path.join(temp,'revision-import-output');
const {chromium}=require(pw);
const oldRevision=path.join(repo,'docs/verification/material3-revision-evidence/replay.cjs');
const oldFinal=path.join(repo,'docs/verification/material3-final-evidence');
const buildSha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
fs.copyFileSync(oldRevision,path.join(old,'revision-replay.cjs'));
execFileSync('tar',['-xf',path.join(oldFinal,'retest-replay.zip'),'-C',old,'pipeline/pipeline-retest.cjs']);
execFileSync('tar',['-xf',path.join(oldFinal,'replay.zip'),'-C',old,'host-electron.cjs']);
function mod(p,src){
  const m=new Module(p,module);m.filename=p;m.paths=module.paths;m._compile(src,p);return m.exports;
}
const revisionFile=path.join(old,'revision-replay.cjs');
const rev=mod(revisionFile,fs.readFileSync(revisionFile,'utf8').split('async function evidence(')[0]+'\nmodule.exports={mock,origin};');
const pipeFile=path.join(old,'pipeline/pipeline-retest.cjs');
const pipe=mod(pipeFile,fs.readFileSync(pipeFile,'utf8').split('async function goto(')[0]
  .replace("require('../qa-tools/node_modules/playwright-core')","require(process.env.PLAYWRIGHT_MODULE)")
  .replace("path.resolve(temp, '../static')",JSON.stringify(staticDir))
  .replace("require('../../../../frontend/src/locales/ru.json')","require("+JSON.stringify(path.join(repo,'frontend/src/locales/ru.json'))+")")
  +'\nmodule.exports={fixture,origin,originUrl};');
const hostFile=path.join(old,'host-electron.cjs');
const host=mod(hostFile,fs.readFileSync(hostFile,'utf8').split('const now = ')[1].split('const chat = ')[0]
  .replace(/^/,'const now = ')+'\nmodule.exports={team,task};');
host.team.tasks.push(host.task(6,'todo','Synthetic movable card'));
const graph=(()=>{
  const nodes=Array.from({length:22},(_,i)=>({path:['Notes/Handbook.md','Notes/Planning.md','Reference.md'][i] || 'Fixture/'+((i%3)+1)+'/Doc '+i+'.md',title:['Synthetic operations handbook with a deliberately long title','Planning','Reference'][i] || 'Graph fixture '+i,in_degree:2,out_degree:2}));
  const edges=nodes.flatMap((n,i)=>[(i+1)%nodes.length,(i+5)%nodes.length].map(j=>({source:n.path,target:nodes[j].path})));
  return {nodes,edges};
})();
const entries=['Sample folder','Reference folder'].map(n=>({path:'D:/Synthetic/Studio-QA/'+n,name:n,is_project:false,hidden:false}));
const report={head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),version:JSON.parse(fs.readFileSync(path.join(staticDir,'studio-version.json'),'utf8')).version,build:{index:buildSha(path.join(staticDir,'index.html'))},source:{},cases:{}};
for(const f of ['frontend/src/styles/base.css','frontend/src/styles/controls.css','frontend/src/views/DocsGraphView.vue','frontend/src/components/docs/BlockEditor.vue','frontend/src/components/docs/DocSidePanel.vue','frontend/src/styles/editor.css','frontend/src/components/project/ProjectSwitcher.vue','frontend/src/components/project/ProjectMenuPanel.vue','frontend/src/components/teams/TaskBoard.vue','frontend/src/node-renderer/GenericNode.vue'])report.source[f]=buildSha(path.join(repo,f));
const index=fs.readFileSync(path.join(staticDir,'index.html'),'utf8');
for(const [,f] of index.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g))report.build[f]=buildSha(path.join(staticDir,'assets',f));
for(const f of fs.readdirSync(path.join(staticDir,'assets')).filter(f=>/^(DocsGraphView|DocsView|PipelineEditorView|TasksView)[-_]/.test(f)))report.build[f]=buildSha(path.join(staticDir,'assets',f));
const elapsed=(ms)=>new Promise(r=>setTimeout(r,ms));
const o=(key,value)=>report.cases[key]=value;
async function run(name,f){try{await f();console.log(name,'PASS');}catch(e){console.log(name,'FAIL',e.stack);(report.cases[name] ||= {}).failure=e.stack;process.exitCode=1;}}
async function load(browser,route,{locale='en',theme='dark',width=1380,height=860,reducedMotion='no-preference',hasTouch=false,persistentContext}={}){
  const context=persistentContext ?? await browser.newContext({viewport:{width,height},locale,colorScheme:theme,reducedMotion,hasTouch,serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(4000);
  const api=rev.mock(locale,theme,14), augment=[], errors=[], websockets=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const req=r.request(), url=new URL(req.url());
    if(url.origin!==rev.origin)return api.route(r);
    let reply;
    const p=decodeURIComponent(url.pathname), m=req.method();
    if(m==='GET'){
      if(p==='/api/docs/graph')reply=graph;
      else if(p==='/api/fs/picker')reply={available:false,reason:'Synthetic browser fixture',home:'D:/Synthetic',default_start:'D:/Synthetic'};
      else if(p==='/api/fs/browse')reply={path:url.searchParams.get('path'),name:'Synthetic root',parent:'D:/Synthetic',is_project:true,entries,truncated:false};
      else if(p==='/api/teams')reply=[host.team];
      else if(p==='/api/teams/fixture-team')reply=host.team;
      else if(p.startsWith('/api/teams/fixture-team/tasks/task-')){
        const item=host.team.tasks.find(x=>p.endsWith('/'+x.id));
        if(item)reply={...item,assignee:host.team.members.at(-1),messages:[],subagents:[]}; else if(p.endsWith('/changes'))reply={files:[],available:false,reason:null}; else if(p.endsWith('/commit'))reply={status:'none',message:null};
      } else if(p==='/api/skills')reply={skills:[],project:[],installed:[]}; else if(['/api/notifications','/api/runs','/api/pipelines'].includes(p))reply=[];
    }
    if(reply!==undefined){augment.push([m,p]);return r.fulfill({json:reply});}
    return api.route(r);
  });
  await page.routeWebSocket('**/*',ws=>{
    const url=new URL(ws.url());websockets.push(url.origin);
    if(url.hostname!==new URL(rev.origin).hostname){void ws.close();return;}
    ws.onMessage(()=>{});ws.send(JSON.stringify({seq:0,type:'system.hello',data:{resumed_from:null}}));
  });
  await page.addInitScript(()=>{
    window.A={scroll:[],media:[],raf:[],doc:[],watching:false};
    const scroll=Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView=function(x){
      if(this.closest('.block-editor-scroller') && this.matches('h1,h2,h3,h4,h5,h6'))window.A.scroll.push({text:this.textContent,behavior:x?.behavior,block:x?.block,at:performance.now()});
      return Reflect.apply(scroll,this,arguments);
    };
    const mq=window.matchMedia, reduced='(prefers-reduced-motion: reduce)';
    window.matchMedia=function(q){
      const m=Reflect.apply(mq,this,arguments);
      if(q!==reduced)return m;
      const add=m.addEventListener, remove=m.removeEventListener;
      const stack=new Error().stack.split('\n')[2]?.trim();
      m.addEventListener=function(type,fn){if(type==='change')A.media.push({op:'add',stack});return Reflect.apply(add,this,arguments);};
      m.removeEventListener=function(type,fn){if(type==='change')A.media.push({op:'remove',stack});return Reflect.apply(remove,this,arguments);};
      return m;
    };
    const rAF=window.requestAnimationFrame,cAF=window.cancelAnimationFrame;
    window.requestAnimationFrame=function(fn){
      const id=Reflect.apply(rAF,this,arguments);
      if(A.watching)A.raf.push({op:'queue',id,stack:new Error().stack.split('\n')[2]?.trim(),at:performance.now()});
      return id;
    };
    window.cancelAnimationFrame=function(id){
      if(A.watching)A.raf.push({op:'cancel',id,stack:new Error().stack.split('\n')[2]?.trim(),at:performance.now()});
      return Reflect.apply(cAF,this,arguments);
    };
  });
  await page.goto(rev.origin+route);
  await page.locator('.studio-shell .vxs-main').waitFor();
  return {page, async close(name){
    const iso={errors,unknown:api.unexpected,foreignHttpBlocked:api.refused,websockets,writes:[...api.requests.filter(r=>r.method!=='GET'),...augment.filter(([m])=>m!=='GET')]};
    report.cases[name].isolation=iso;
    await context.close();
    assert.deepEqual([iso.errors,iso.unknown,iso.foreignHttpBlocked.filter(x=>x!=='https://fonts.googleapis.com'),iso.writes],[[],[],[],[]]);
  }};
}
const style=loc=>loc.evaluate(el=>{
  const s=getComputedStyle(el),c=el.firstElementChild && getComputedStyle(el.firstElementChild), r=el.getBoundingClientRect();
  return {scale:s.scale,translate:s.translate,transform:s.transform,childTranslate:c?.translate,
    childRotate:c?.rotate,childTransform:c?.transform, active:el.matches(':active'), focus:el.matches(':focus-visible'),
    bg:s.backgroundColor,layer:s.backgroundImage,outline:s.outline,opacity:s.opacity,rect:[r.x,r.y,r.width,r.height],control:[el.offsetWidth,el.offsetHeight],
    radius:s.borderRadius,ariaExpanded:el.getAttribute('aria-expanded'),ariaDisabled:el.getAttribute('aria-disabled')};
});
async function mode(p,reducedMotion){
  await p.emulateMedia({reducedMotion});
  await p.waitForFunction(reduced=> matchMedia('(prefers-reduced-motion: reduce)').matches===reduced,reducedMotion==='reduce');
}
async function capture(p,name){ const session=await p.context().newCDPSession(p); try{const {data}=await session.send('Page.captureScreenshot',{format:'png',fromSurface:true});fs.writeFileSync(path.join(temp,'A-'+name+'.png'),Buffer.from(data,'base64'));}finally{await session.detach();} }
async function center(loc){await loc.scrollIntoViewIfNeeded();const b=await loc.boundingBox();return [b.x+b.width/2,b.y+b.height/2];}
async function hold(p,loc,key){
  if(key){await loc.focus();await p.keyboard.down(key);}
  else {await p.mouse.move(...await center(loc));await elapsed(175);await p.mouse.down();}
  await elapsed(170);
  const s=await style(loc);
  if(key)await p.keyboard.up(key);else await p.mouse.up();
  return s;
}
async function docs(browser){
  const x=await load(browser,'/documents'),p=x.page,y=o('docs',{});
  try{
    await p.locator('aside.vxs-pane [role=button]').filter({hasText:'Synthetic operations handbook'}).first().click();
    await p.locator('.tiptap h2').filter({hasText:'Review checklist'}).waitFor();
    const panel=p.locator('.doc-side-panel');
    if(!await panel.isVisible())await p.locator('header.docs-header [aria-expanded]').click();
    const control=panel.locator('button[aria-controls=doc-link-graph]');
    const dest=panel.getByRole('button',{name:'Review checklist',exact:true});
    const scroller=p.locator('.block-editor-scroller');
    y.outline=[];
    for(const m of ['no-preference','reduce','no-preference']){
      await mode(p,m);
      const round={mode:m}; y.outline.push(round);
      for(const act of ['click','Enter']){
        await scroller.evaluate(e=>e.scrollTop=0);
        await elapsed(80);
        const prior=await p.evaluate(()=>A.scroll.length);
        if(act==='click')await dest.click();else{await dest.focus();await p.keyboard.press('Enter');}
        await p.waitForFunction(n=>A.scroll.length>n,prior);
        const first=await scroller.evaluate(e=>e.scrollTop);
        await p.waitForFunction(()=>document.querySelector('.block-editor-scroller').scrollTop>0);
        await elapsed(350);
        const focus=await style(dest);
        const marked=await dest.getAttribute('aria-current');
        const final=await scroller.evaluate(e=>e.scrollTop);
        const headingY=await p.locator('.tiptap h2').filter({hasText:'Review checklist'}).evaluate(e=>e.getBoundingClientRect().top-e.closest('.block-editor-scroller').getBoundingClientRect().top); const markedText=await panel.locator('button[aria-current=location]').allTextContents(); round[act]={call:(await p.evaluate(()=>A.scroll.at(-1))),first,final,headingY,focus,marked,markedText};
        assert.equal(round[act].call.behavior,m==='reduce'?'instant':'smooth');assert(headingY>=-1 && headingY<48,JSON.stringify(round[act]));
        if(act==='Enter')assert(focus.focus && focus.outline.endsWith('solid 2px'),JSON.stringify(focus));
      }
      if(m==='reduce')await capture(p,'docs-outline-reduce');
    }
    y.disclosure=[];
    for(const m of ['no-preference','reduce']){
      await mode(p,m);
      const before=await style(control), mouse=await hold(p,control), keyboard=await hold(p,control,'Space'), after=await style(control);
      y.disclosure.push({mode:m,before,mouse,keyboard,after,chevron:await control.locator('.vxs-chevron').evaluate(e=>getComputedStyle(e).rotate)});
      assert.equal(mouse.scale,'none');assert.equal(keyboard.scale,'none');assert(mouse.active && keyboard.active && keyboard.focus);
      assert.notEqual(before.ariaExpanded,keyboard.ariaExpanded);assert.equal(before.ariaExpanded,after.ariaExpanded);
      assert.notEqual(keyboard.layer,before.layer);
    }
  }finally{await x.close('docs');}
}
async function project(browser){
  const x=await load(browser,'/explorer',{theme:'light'}),p=x.page,y=o('project',{});
  try{
    const disclosure=p.locator('button.vxs-disclosure').filter({hasText:'Synthetic Studio QA'});
    await disclosure.waitFor();
    y.disclosure={before:await style(disclosure),mouse:await hold(p,disclosure)};
    assert.equal(y.disclosure.mouse.scale,'none');assert(y.disclosure.mouse.active);
    // CSS selector positive control: keep the existing Vue element and change only
    // its role class/ARIA in this ephemeral probe. The real disclosure above is untouched.
    const subject=p.locator('button.vxs-disclosure').filter({hasText:'Synthetic Studio QA'});
    await subject.evaluate(el=>{el.setAttribute('data-A-legacy-probe','');el.classList.remove('vxs-disclosure');});
    const legacy=p.locator('button[data-A-legacy-probe]');
    const cdp=await p.context().newCDPSession(p);
    try{
      await cdp.send('DOM.enable');await cdp.send('CSS.enable');
      const {root}=await cdp.send('DOM.getDocument');
      const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'button[data-A-legacy-probe]'});
      await cdp.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:['active']});
      await elapsed(160);y.legacy={active:await style(legacy)};
      await legacy.evaluate(el=>el.setAttribute('aria-disabled','true'));
      await elapsed(180);y.legacy.ariaDisabled=await style(legacy);
      await legacy.evaluate(el=>el.removeAttribute('aria-disabled'));
      await mode(p,'reduce');y.legacy.reduced=await style(legacy);
      assert.equal(y.legacy.active.scale,'0.97');
      assert.equal(y.legacy.ariaDisabled.scale,'none');
      assert.equal(y.legacy.reduced.scale,'none');
      await cdp.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
    }finally{
      await legacy.evaluate(el=>{el.classList.add('vxs-disclosure');el.removeAttribute('data-A-legacy-probe');el.removeAttribute('aria-disabled');});
      await cdp.detach();await mode(p,'no-preference');
    }
    const browser=p.locator('summary.vxs-disclosure').last();
    await browser.click();
    const row=p.locator('.vxs-row').filter({hasText:'Sample folder'});
    await row.waitFor();
    await p.mouse.move(3,3);await elapsed(175);
    y.row={rest:await style(row)};
    await row.hover();await elapsed(210);y.row.hover=await style(row);
    await mode(p,'reduce');y.row.reduceWhileHover=await style(row);
    await mode(p,'no-preference');await elapsed(200);y.row.backWhileHover=await style(row);
    assert.equal(y.row.hover.childTranslate,'2px');
    assert.equal(y.row.reduceWhileHover.childTranslate,'none');assert.equal(y.row.backWhileHover.childTranslate,'2px');
    assert.notEqual(y.row.hover.layer,y.row.rest.layer);assert.equal(y.row.hover.layer,y.row.reduceWhileHover.layer);
    await p.keyboard.press('Tab');await row.focus();
    y.row.keyboard=await style(row); assert(y.row.keyboard.focus);
  }finally{await x.close('project');}
}
async function board(browser){
  const x=await load(browser,'/tasks'),p=x.page,y=o('board',{});
  try{
    const tile=p.locator('.vxs-tile').filter({hasText:'Synthetic movable card'});
    await tile.waitFor();
    y.subject=await tile.getAttribute('draggable');assert.equal(y.subject,'true');
    await p.mouse.move(2,2);await elapsed(320);
    y.rest=await style(tile);
    await p.mouse.move(...await center(tile));await elapsed(210);
    y.hover=await style(tile);
    await p.mouse.down();await elapsed(160);y.active=await style(tile);
    await mode(p,'reduce');y.reduceWhileHeld=await style(tile);
    assert.equal(y.hover.translate,'0px -2px');assert.equal(y.active.scale,'1.02');
    assert.equal(y.reduceWhileHeld.scale,'none');assert.equal(y.reduceWhileHeld.translate,'none');
    assert.notEqual(y.rest.bg,y.hover.bg);assert.equal(y.hover.bg,y.reduceWhileHeld.bg);
    // Release off-card so this press doesn't select it. Verify valid vs invalid drag targets
    // using the actual TaskBoard handlers, without a drop or a synthetic persistence path.
    await p.mouse.move(5,5);await p.mouse.up();
    await p.locator('.task-board-options button.vxs-chip').click(); const cols=p.locator('.task-board-column'); await cols.nth(4).waitFor();
    y.columns=await cols.evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')));
    const valid=cols.first(), invalid=cols.last();
    const transfer=await p.evaluateHandle(()=>new DataTransfer());
    y.beforeDrop=await style(valid);
    await tile.dispatchEvent('dragstart',{dataTransfer:transfer});
    await valid.dispatchEvent('dragover',{dataTransfer:transfer});
    y.validDrop=await style(valid);
    await valid.dispatchEvent('dragleave',{dataTransfer:transfer});
    await invalid.dispatchEvent('dragover',{dataTransfer:transfer});
    y.invalidDrop=await style(invalid);
    await tile.dispatchEvent('dragend',{dataTransfer:transfer});await transfer.dispose();
    assert.notEqual(y.validDrop.outline,y.beforeDrop.outline);
    assert(y.validDrop.outline.endsWith('solid 1px'));assert(!y.invalidDrop.outline.endsWith('solid 1px'));
    const action=tile.locator('.task-card-action');
    await action.focus();await p.keyboard.press('Space');await p.waitForFunction(()=>!!document.querySelector('.vxs-tile-active'));
    y.selected=await style(tile);
    assert.notEqual(y.selected.bg,y.rest.bg);assert(await tile.evaluate(e=>e.classList.contains('vxs-tile-active')));
  }finally{await x.close('board');}
}
async function pipeline(browser){
  const x=await pipe.fixture(browser,{vp:{width:1440,height:960}}),p=x.page,y=o('pipeline',{});
  try{
    await mode(p,'no-preference');await p.goto(pipe.origin+pipe.originUrl);
    const handle=p.locator('.vue-flow__node[data-id=export] .vue-flow__handle').first();
    await handle.waitFor();
    const read=()=>handle.evaluate(el=>{
      const s=getComputedStyle(el),r=el.getBoundingClientRect(), c=el.closest('.vue-flow__node');
      return {scale:s.scale, transform:s.transform, translate:s.translate,bg:s.backgroundColor, border:s.borderColor,width:r.width,height:r.height,node:c.style.transform};
    });
    await p.mouse.move(4,4);await elapsed(280);y.rest=await read();
    await handle.hover();await elapsed(380);y.hover=await read();
    await mode(p,'reduce');y.reduceWhileHover=await read();
    assert.equal(y.hover.scale,'1.35');assert.equal(y.reduceWhileHover.scale,'none');
    assert.equal(y.hover.transform,y.reduceWhileHover.transform);assert.equal(y.hover.node,y.reduceWhileHover.node);
    assert.equal(y.hover.border,y.reduceWhileHover.border);assert.equal(y.hover.bg,y.reduceWhileHover.bg);
  }finally{await x.close('A-pipeline');}
}
const world=p=>p.locator('.doc-graph svg[role=group] > g');
const graphShot=p=>world(p).evaluate(el=>({cam:el.getAttribute('transform'),nodes:[...el.querySelectorAll('[data-doc-node]')].map(n=>n.getAttribute('transform'))}));
const unique=(rows,key)=>new Set(rows.map(s=>JSON.stringify(s[key]))).size;
const delayFrames=(p,n)=>p.evaluate(n=>new Promise(r=>{const f=()=>--n<=0?r():requestAnimationFrame(f);requestAnimationFrame(f);}),n);
const sample=(p,n)=>world(p).evaluate((el,n)=>new Promise(resolve=>{
  const out=[],start=performance.now();
  const next=()=>{
    out.push({ms:Math.round(performance.now()-start),cam:el.getAttribute('transform'),nodes:[...el.querySelectorAll('[data-doc-node]')].map(x=>x.getAttribute('transform'))});
    if(out.length<n)requestAnimationFrame(next);else resolve(out);
  };next();
}),n);
const zoom=async(p)=>{const svg=p.locator('.doc-graph svg[role=group]');await p.mouse.move(...await center(svg));await p.mouse.wheel(0,-550);await delayFrames(p,3);};
async function docsGraph(browser){
  const x=await load(browser,'/documents/graph'),p=x.page,y=o('graph',{});
  try{
    const svg=p.locator('.doc-graph svg[role=group]'), nodes=svg.locator('[data-doc-node]');
    await nodes.first().waitFor();assert.equal(await nodes.count(),22);
    await p.evaluate(()=>A.watching=true);
    const fit=p.locator('.doc-graph-actions button').last();
    await zoom(p);await fit.click();
    y.autoBefore=await sample(p,5);
    assert(unique(y.autoBefore,'cam')>=3,'Fit not auto-framing before reduce');
    await mode(p,'reduce');await delayFrames(p,2);
    y.autoAfter=await sample(p,27);
    assert.equal(unique(y.autoAfter,'cam'),1);assert.equal(unique(y.autoAfter,'nodes'),1);
    assert.notEqual(y.autoBefore.at(-1).cam,y.autoAfter[0].cam);
    y.immediateFit={};await zoom(p);y.immediateFit.zoomed=(await graphShot(p)).cam;
    await fit.click();y.immediateFit.samples=await sample(p,9);
    assert.notEqual(y.immediateFit.zoomed,y.immediateFit.samples[0].cam);assert.equal(unique(y.immediateFit.samples,'cam'),1);
    await mode(p,'no-preference');await zoom(p);await fit.click();
    y.resumed=await sample(p,6);assert(unique(y.resumed,'cam')>=3);
    // Toggle during a node drag once the pointer has actually moved.
    await mode(p,'reduce');await delayFrames(p,3);await mode(p,'no-preference');
    const node=nodes.nth(4);const pt=await node.evaluate(el=>{
      const xy=el.ownerSVGElement.createSVGPoint().matrixTransform(el.getScreenCTM());return [xy.x,xy.y];
    });
    await p.mouse.move(...pt);await p.mouse.down();await p.mouse.move(pt[0]+28,pt[1]+13,{steps:4});
    await delayFrames(p,2);
    const beforeDrag=await graphShot(p);
    await mode(p,'reduce');await delayFrames(p,2);const heldStable=await sample(p,8);
    await p.mouse.move(pt[0]+63,pt[1]+36,{steps:5});
    const moved=await graphShot(p);const stillHeld=await sample(p,10);
    await capture(p,'docs-graph-drag-reduce');
    await p.mouse.up();await delayFrames(p,2);const released=await sample(p,24);
    y.drag={pointer:[pt,[pt[0]+28,pt[1]+13],[pt[0]+63,pt[1]+36]],beforeDrag,heldStable,moved,stillHeld,released};
    assert.equal(unique([beforeDrag,...heldStable,moved,...stillHeld,...released],'cam'),1);
    assert.equal(unique(heldStable,'nodes'),1);assert.equal(unique(stillHeld,'nodes'),1);assert.equal(unique(released,'nodes'),1);
    assert.notEqual(heldStable.at(-1).nodes[4],moved.nodes[4]);assert.equal(heldStable.at(-1).nodes[5],moved.nodes[5]);
    // Deliberate camera pan in reduce remains live with no post-release auto-framing.
    const pbox=await svg.boundingBox(), pan=[pbox.x+12,pbox.y+13];
    const priorPan=await graphShot(p);
    await p.mouse.move(...pan);await p.mouse.down();await p.mouse.move(pan[0]+40,pan[1]+27,{steps:4});
    const panHeld=await graphShot(p);await p.mouse.up();const panAfter=await sample(p,12);
    y.pan={priorPan,panHeld,panAfter};
    assert.notEqual(priorPan.cam,panHeld.cam);assert.deepEqual(priorPan.nodes,panHeld.nodes);assert.equal(unique([panHeld,...panAfter],'cam'),1);
    // Leaving the graph must clean up its system preference listener.

    const seen=await p.evaluate(()=>A.media);
    const docsLink=p.locator('.nav-link[href="/documents"]').first();await docsLink.click();
    await p.locator('.docs-workspace,.docs-tree').first().waitFor({state:'attached'});
    y.media={beforeUnmount:seen,afterUnmount:await p.evaluate(()=>A.media),rafTrace:await p.evaluate(()=>A.raf)};
    const added=seen.find(e=>e.op==='add'&&e.stack?.includes('DocsGraphView'));
    assert(added,'No graph motion listener instrumented');
    assert(y.media.afterUnmount.some(e=>e.op==='remove'&&e.stack?.includes('DocsGraphView')));
    const cancels=y.media.rafTrace.filter(r=>r.op==='cancel'&&r.stack?.includes('DocsGraphView'));
    assert(cancels.length>=2,JSON.stringify(cancels));
  }finally{await x.close('graph');}
}
async function compactGraph(browser){
  const x=await load(browser,'/documents/graph',{locale:'ru',theme:'light',width:360,height:740,reducedMotion:'reduce',hasTouch:true}),p=x.page,y=o('compactGraph',{});
  try{
    await p.emulateMedia({reducedMotion:'reduce',forcedColors:'active'});
    await p.locator('.doc-graph svg [data-doc-node]').first().waitFor();
    await p.locator('.doc-graph-compact').waitFor();
    const toggle=p.locator('.doc-graph-actions button[aria-expanded]');
    y.env=await p.evaluate(()=>({language:document.documentElement.lang, viewport:innerWidth, scrollWidth:document.documentElement.scrollWidth,
      reduce:matchMedia('(prefers-reduced-motion: reduce)').matches,coarse:matchMedia('(pointer: coarse)').matches,forced:matchMedia('(forced-colors: active)').matches}));
    await toggle.tap();y.expanded=await toggle.getAttribute('aria-expanded');
    y.fit=await style(p.locator('.doc-graph-actions button').last());
    y.fit.keyboard=await p.locator('.doc-graph-actions button').last().getAttribute('aria-label');
    y.samples=await sample(p,12);
    assert.deepEqual(y.env,{language:'ru',viewport:360,scrollWidth:360,reduce:true,coarse:true,forced:true});
    assert.equal(y.expanded,'true');assert.equal(unique(y.samples,'cam'),1);assert.equal(unique(y.samples,'nodes'),1);
    assert(y.fit.rect[2]>=48&&y.fit.rect[3]>=48);
    await capture(p,'docs-graph-ru-coarse-forced');
  }finally{await x.close('compactGraph');}
}
async function zoomDocs(){
  const y=o('zoomDocs',{}),profile=fs.mkdtempSync(path.join(temp,'zoom-profile-'));
  const persistentContext=await chromium.launchPersistentContext(profile,{executablePath:chrome,headless:true,viewport:null,
    args:['--lang=en-US','--window-size=1440,860','--no-first-run','--disable-background-networking','--force-device-scale-factor=1']});
  let x;
  try{
    const prefs=persistentContext.pages()[0];await prefs.goto('chrome://settings/appearance');
    await prefs.locator('#zoomLevel').selectOption({label:'150%'});
    x=await load(null,'/documents',{locale:'ru',theme:'light',persistentContext});
    const p=x.page;
    await p.locator('aside.vxs-pane [role=button]').filter({hasText:'Synthetic operations handbook'}).first().click();
    await p.locator('.tiptap h2').filter({hasText:'Review checklist'}).waitFor();
    const panel=p.locator('.doc-side-panel');
    if(!await panel.isVisible())await p.locator('header.docs-header [aria-expanded]').click();
    const dest=panel.getByRole('button',{name:'Review checklist',exact:true});
    y.env=await p.evaluate(()=>({lang:document.documentElement.lang,width:innerWidth,height:innerHeight,outerWidth,
      dpr:devicePixelRatio,visualScale:visualViewport.scale,scrollWidth:document.documentElement.scrollWidth}));
    assert.equal(y.env.lang,'ru');assert.equal(y.env.dpr,1.5);assert.equal(y.env.visualScale,1);
    assert.equal(y.env.scrollWidth,y.env.width);
    y.samples=[];
    for(const preference of ['no-preference','reduce']){
      await mode(p,preference);
      await p.locator('.block-editor-scroller').evaluate(e=>e.scrollTop=0);await elapsed(80);
      await p.keyboard.press('Tab');await dest.focus();await p.keyboard.press('Enter');
      await elapsed(400);
      const a=await style(dest);
      y.samples.push({preference,call:await p.evaluate(()=>A.scroll.at(-1)),focus:a.focus,outline:a.outline,
        scrollTop:await p.locator('.block-editor-scroller').evaluate(e=>e.scrollTop), hit:await dest.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})});
    }
    assert.deepEqual(y.samples.map(x=>x.call.behavior),['smooth','instant']);
    assert(y.samples.every(x=>x.focus&&x.outline.endsWith('solid 2px')&&x.scrollTop>0&&x.hit));
    await capture(p,'docs-outline-ru-zoom150');
  }finally{if(x)await x.close('zoomDocs');else await persistentContext.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--no-pings']});
  try{
    report.chrome=browser.version();report.playwright=require(path.join(path.dirname(require.resolve(pw)),'package.json')).version;
    for(const [k,f] of Object.entries({docs,project,board,pipeline,graph:docsGraph,compactGraph,zoomDocs}))await run(k,()=>f(browser));
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(temp,'A-observed.json'),JSON.stringify(report,null,2)+'\n');
  }
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
