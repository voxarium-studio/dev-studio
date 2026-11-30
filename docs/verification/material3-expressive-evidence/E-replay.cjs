// VS-244/E: run through the repository's already available Electron executable.
const { app, BrowserWindow, protocol, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const root = path.resolve(process.env.VXS_E_REPO || process.cwd())
const output = path.resolve(process.env.VXS_E_OUT || path.join(root, '.voxarium_studio/temp/TASK-244/E'))
const staticDir = path.resolve(process.env.VXS_E_STATIC || path.join(output, 'static'))
const modPath = 'backend/plugins_builtin/graphify/frontend/SettingsPage.js'
const profile = fs.mkdtempSync(path.join(output, 'electron-profile-'))
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('no-proxy-server')
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
const hash = buf => createHash('sha256').update(buf).digest('hex')
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const origin = 'https://vs244-e-replay.invalid'
const pluginRoute = '/plugins/graphify/settings'
const pluginAsset = '/api/plugins/graphify/assets/SettingsPage.js'
const version = JSON.parse(fs.readFileSync(path.join(staticDir, 'studio-version.json'), 'utf8'))
const moduleData = fs.readFileSync(path.join(root, modPath))
const source = [
  'frontend/src/main.ts', 'frontend/src/DesktopShell.vue', 'frontend/src/desktop/tabs.ts',
  'frontend/src/components/layout/ProjectTabStrip.vue', 'frontend/src/styles/controls.css', modPath,
  'desktop/tab-drag.cjs', 'desktop/tabs.cjs', 'desktop/test/tab-drag.test.cjs', 'desktop/test/tab-drag-ipc.test.cjs',
]
const report = { runtime: process.versions, version, viewport: [900, 740], sources: Object.fromEntries(source.map(p => [p, hash(fs.readFileSync(path.join(root,p)))])), shell: {}, graphify: {}, requests: [], blocked: [], unmapped: [], console: [], checks: [] }
const check = (label, passed) => { report.checks.push({ label, passed: !!passed }) }
const reqJson = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.woff2':'font/woff2', '.woff':'font/woff', '.png':'image/png', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.json':'application/json' }
const pluginPages = [{ id:'graphify-settings', plugin_id:'graphify', title:'Graphify', route:pluginRoute, icon:'waypoints', component_url:pluginAsset+'?v=fixture' }]
let theme = 'dark'
const running = value => ({ running: true, started_at: 1700000000, reason: 'Synthetic progress', progress: { stage: 'Fixture indexing', ...(value === 'unknown' ? {} : { percent: value }) }, log: [] })
function responseFor(req) {
  const u = new URL(req.url)
  if (u.origin !== origin) return new Response('', { status: 403 })
  const p = u.pathname
  report.requests.push([theme, req.method, p])
  const config = { language:'en', theme:{ mode:theme, accent:'#8154c2' }, docs:{} }
  if (p === pluginAsset) return new Response(moduleData, { headers:{ 'Content-Type':mime['.js'] } })
  if (p === '/api/project') return reqJson({ name:'Fixture E', root:'C:/Fixture/E', data_dir:'C:/Fixture/E/.voxarium_studio', config, version, auth_required:false, vcs:null, is_git_repo:false, concurrency_limits:{}, counts:{plugins:1,node_types:0,pipelines:0} })
  if (p === '/api/settings') return reqJson(config)
  if (p === '/api/status') return reqJson({ database:true,event_seq:0,ws_clients:1,jobs:[],agent_backends:{},vcs_backends:{} })
  if (p === '/api/sync') return reqJson({ enabled:false,state:'disabled',peers:[] })
  if (p === '/api/updates') return reqJson({ supported:false,available:false,state:'idle',log:[] })
  if (p === '/api/project/task-counts') return reqJson({ in_progress:0,needs_review:0 })
  if (p === '/api/plugins/pages') return reqJson(pluginPages)
  if (p === '/api/plugins') return reqJson([{ id:'graphify',name:'Graphify',version:'0.1.0',scope:'builtin',enabled:true,status:'loaded',node_types:[],pages:pluginPages,previewers:[],search_providers:[] }])
  if (['/api/settings/api-backends','/api/project/recent','/api/chats','/api/search/providers','/api/plugins/grammars','/api/teams'].includes(p)) return reqJson([])
  if (p === '/api/teams/member-options') return reqJson({agent_backends:{},effort_levels:[],permission_modes:[],common_tools:[],suggested_models:[]})
  if (p === '/api/plugins/graphify/settings' && req.method === 'GET') return reqJson({ id:'graphify', settings:{ path:'Source', documents:false } })
  if (p === '/api/plugins/graphify/actions/status' && req.method === 'POST') return reqJson({ executable:'graphify', resolved:'C:/Fixture/bin/graphify', launch_root:'C:/Fixture/E', command:['graphify','update','Source'], documents:false, graph:{ exists:true, path:'C:/Fixture/E/graphify-out/merged-graph.json', nodes:17,edges:23,communities:3,modified_at:1700000000 }, indexer:running(0) })
  if (p === '/api/ai-access/consumer') return reqJson({ enabled:false })
  if (!p.startsWith('/api/')) {
    const fixed = path.resolve(staticDir, '.'+p)
    const file = p==='/'||p===pluginRoute ? path.join(staticDir,'index.html') : fixed
    if (file.startsWith(staticDir+path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return new Response(fs.readFileSync(file), { headers:{ 'Content-Type':mime[path.extname(file)] || 'application/octet-stream' } })
  }
  report.unmapped.push([req.method,p])
  return new Response('Unmapped fixture route', { status: 404 })
}
function shellBootstrap(mode) {
  localStorage.setItem('voxarium_studio.appearance.mode', mode)
  const tabs = Array.from({length:11}, (_,i) => ({
    tabId:'t'+i, ownerWindowId:'w1', revision:1, state:'ready', task_counts:{in_progress:i, needs_review:i%2},
    project:{root:'C:/Fixture/Synthetic Workspace '+String(i+1).padStart(2,'0'),project_id:'synthetic-'+i,epoch:'e1'},
  }))
  const state = { role:'shell', window:{windowId:'w1',revision:1,activeTabId:'t0'}, tabs }
  const listeners = new Set()
  window.trace = []
  window.geometry = null
  const snapshot = () => structuredClone(state)
  const relay = () => { state.window.revision++; for(const listener of listeners) listener(snapshot()) }
  function log(name, req) { window.trace.push({ name, req }) }
  window.voxariumTabs = {
    bootstrap: async () => snapshot(), getState: async () => snapshot(),
    onStateChange: f => { listeners.add(f); return () => listeners.delete(f) },
    recentProjects: async () => [], pickerStatus: async () => ({available:false,reason:'fixture'}),
    setDragGeometry: async req => { window.geometry = req; return {} },
    beginDrag: async req => { log('beginDrag',req); return {token:'mock-lease',expiresAt:Date.now()+1000} },
    cancelDrag: async req => log('cancelDrag',req),
    activateTab: async req => { log('activateTab',req); state.window.activeTabId=req.tabId; relay() },
    reorderTab: async req => { log('reorderTab',req); const i=tabs.findIndex(t=>t.tabId===req.tabId); tabs.splice(req.index,0,tabs.splice(i,1)[0]); relay() },
    detachTab: async req => { log('detachTab',req); return {} },
  }
  window.voxariumWindow = { getState: async () => ({focused:true,maximized:false}), onStateChange:()=>()=>{}, close(){}, minimize(){}, toggleMaximize(){} }
  window.eInput=[]
  for (const type of ['pointerdown','pointermove','gotpointercapture','pointerup','pointercancel','lostpointercapture','click']) {
    document.addEventListener(type,e=> {
      const tab=e.target.closest?.('[data-tab-id]')
      if (tab || e.target.closest?.('[data-detach-tab-id]') || e.pointerType==='mouse') window.eInput.push({type,tab:tab?.dataset.tabId,pointer:e.pointerType,id:e.pointerId,trusted:e.isTrusted,x:e.clientX,y:e.clientY,buttons:e.buttons,button:e.button,held:tab?.hasPointerCapture(e.pointerId)})
    },true)
  }
}
function socketBootstrap(version) {
  let current=null, seq=0
  class StubSocket extends EventTarget {
    constructor(url) {
      super()
      this.url=url; this.readyState=0; current=this
      setTimeout(()=>{if(this.readyState===0){this.readyState=1;this.fire(new Event('open')); this.message('system.hello',{version,project:'C:/Fixture/E',seq,resumed_from:null})}},10)
    }
    fire(event) { this.dispatchEvent(event); this['on'+event.type]?.(event) }
    send(msg) { if(JSON.parse(msg).action==='ping') this.message('system.pong',{}) }
    close() { this.readyState=3; this.fire(new CloseEvent('close')) }
    message(type,data) { this.fire(new MessageEvent('message',{data:JSON.stringify({type,data,seq:++seq,ts:'2026-11-25T12:00:00Z'})})) }
  }
  for (const [k,v] of Object.entries({CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})) StubSocket[k]=v
  window.WebSocket=StubSocket
  window.eProgress=run=>current?.message('plugin.event',{plugin_id:'graphify',name:'index',data:run})
}
async function page(name, setup, forced, reduce, mode, pathname) {
  const win = new BrowserWindow({frame:false,show:false,width:900,height:740,useContentSize:true,webPreferences:{sandbox:true,offscreen:true,backgroundThrottling:false}})
  const wc=win.webContents
  await win.loadURL('data:text/html,<title>Fixture warmup</title>')
  const dig=wc.debugger
  dig.attach('1.3')
  const cdp=(method,params={})=>dig.sendCommand(method,params)
  const ev=script=>wc.executeJavaScript(script)
  dig.on('message',(_e,m,p)=> { if(m==='Runtime.exceptionThrown')report.console.push({name,exception:p.exceptionDetails.text, details:p.exceptionDetails.exception?.description}) })
  await cdp('Runtime.enable')
  await cdp('Page.enable')
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:setup})
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:forced?'active':'none'},{name:'prefers-reduced-motion',value:reduce?'reduce':'no-preference'},{name:'prefers-color-scheme',value:mode}]})
  const shot=async file=>fs.writeFileSync(path.join(output,file),Buffer.from((await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'))
  await win.loadURL(origin+pathname)
  wc.focus()
  return {win,cdp,ev,shot}
}
async function until(ev,expr,label) {
  for(let i=0;i<125;i++){ const r=await ev(expr); if(r) return r; await pause(40) }
  throw Error('Timed out: '+label)
}
const shellState = `(()=>{
  const t=document.querySelector('.project-tab-strip__tabs'), b=t.querySelector('[aria-selected=true]');
  const r=t.getBoundingClientRect(), f=document.activeElement;
  return {theme:document.documentElement.dataset.theme, forced:matchMedia('(forced-colors:active)').matches, reduced:matchMedia('(prefers-reduced-motion:reduce)').matches,
    active:b?.dataset.tabId,focus:f?.dataset.tabId||f?.dataset.detachTabId||null,detachFocused:!!f?.dataset.detachTabId,order:[...t.querySelectorAll('[role=tab]')].map(e=>e.dataset.tabId),
    focusVisible:f?.matches(':focus-visible'), outline:f ? getComputedStyle(f).outline : null,
    scroll:t.scrollLeft,max:t.scrollWidth-t.clientWidth,viewport:t.clientWidth,
    zone:[r.left,r.right], visibleIds:window.geometry?.tabs?.map(t=>t.tabId),
    touchAction:getComputedStyle(b).touchAction,tabRegion:getComputedStyle(b).getPropertyValue('app-region'),stripRegion:getComputedStyle(t).getPropertyValue('app-region'),navRegion:getComputedStyle(t.parentElement).getPropertyValue('app-region'),
    trace:window.trace.slice(),events:window.eInput.slice() }
})()`
const point = id => `(() => { const e=document.querySelector('[data-tab-id="${id}"]'), r=e.getBoundingClientRect();
  const strip=e.closest('[role=tablist]').getBoundingClientRect();
  const x=(Math.max(r.left,strip.left)+Math.min(r.right,strip.right))/2, y=(r.top+r.bottom)/2;
  return { x:Math.round(x), y:Math.round(y), hit:document.elementFromPoint(x,y)?.closest('[data-tab-id]')?.dataset.tabId, width:r.width, height:r.height };
})()`
const keys={End:35,Home:36,ArrowLeft:37,ArrowRight:39,F10:121,Enter:13,Escape:27,Tab:9}
async function key(cdp,key,modifiers=0) {
  const args={key, code:key, modifiers, windowsVirtualKeyCode:keys[key], nativeVirtualKeyCode:keys[key]}
  await cdp('Input.dispatchKeyEvent',key==='Enter'?{type:'keyDown',text:'\r',unmodifiedText:'\r',...args}:{type:'rawKeyDown',...args})
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',...args})
}
async function shell() {
  const {win,cdp,ev,shot}=await page('shell',`(${shellBootstrap})('dark')`,true,true,'dark','/')
  const mouse=(type,x,y,button='none',buttons=0)=>cdp('Input.dispatchMouseEvent',{type,x,y,button,buttons,clickCount:1})
  const touch=(type,x,y)=>cdp('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y,id:1}]})
  const out=report.shell
  try {
    await until(ev,`document.querySelectorAll('[role=tab]').length===11 && window.geometry`,'shell ready')
    await ev('document.fonts.ready.then(()=>true)')
    out.initial=await ev(shellState)
    await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1})
    const start=out.swipeStart=await ev(point('t2'))
    await touch('touchStart',start.x,start.y)
    for(let dx=12;dx<=360;dx+=12) { await touch('touchMove',start.x-dx,start.y); await pause(20) }
    await pause(120)
    await touch('touchEnd')
    await pause(600)
    out.swipe=await ev(shellState)
    check('E1 swipe started on inactive tab itself', start.hit==='t2' && out.swipe.events.some(e=>e.type==='pointerdown' && e.tab==='t2' && e.pointer==='touch' && e.trusted))
    check('E1 swipe scrolls while preserving active tab / no beginDrag', out.swipe.scroll>out.initial.scroll && out.swipe.active==='t0' && out.swipe.trace.length===0 && !out.swipe.events.some(e=>e.type==='click'))
    check('E1 scrolling recomputes clipped drag geometry', !out.swipe.visibleIds.includes('t0') && out.swipe.visibleIds.includes('t3'))
    const tap=out.tapStart=await ev(point('t3'))
    await touch('touchStart',tap.x,tap.y); await pause(60); await touch('touchEnd')
    await until(ev,`document.querySelector('[aria-selected=true]').dataset.tabId==='t3'`,'touch tap activates t3')
    out.tap=await ev(shellState)
    check('E1 touch tap activates without mouse lease', tap.hit==='t3' && out.tap.trace.map(x=>x.name).join()==='activateTab' && out.tap.events.some(e=>e.type==='click' && e.pointer==='touch' && e.trusted))
    await cdp('Emulation.setTouchEmulationEnabled',{enabled:false})
    const click=out.mouseClickPoint=await ev(point('t4'))
    await mouse('mousePressed',click.x,click.y,'left',1)
    await mouse('mouseReleased',click.x,click.y,'left')
    await until(ev,`document.querySelector('[aria-selected=true]').dataset.tabId==='t4'`,'mouse click activates t4')
    out.mouseClick=await ev(shellState)
    check('E1 mouse click arms, disarms then activates', out.mouseClick.trace.slice(out.tap.trace.length).map(x=>x.name).join()==='beginDrag,cancelDrag,activateTab')
    const drag=out.mouseDragStart=await ev(point('t3'))
    await mouse('mouseMoved',drag.x,drag.y)
    await mouse('mousePressed',drag.x,drag.y,'left',1)
    out.mouseCaptureBeforeMove=await ev(`(()=>{const e=window.eInput.findLast(e=>e.type==='pointerdown');return {id:e.id,held:document.querySelector('[data-tab-id="t3"]').hasPointerCapture(e.id)}})()`)
    await pause(40)
    await mouse('mouseMoved',drag.x+20,drag.y,'left',1)
    await pause(40)
    await mouse('mouseMoved',drag.x+40,drag.y+75,'left',1)
    await pause(40)
    await mouse('mouseReleased',drag.x+40,drag.y+75,'left')
    await pause(100)
    out.mouseDrag=await ev(shellState)
    out.mouseCaptureAfterRelease=await ev(`document.querySelector('[data-tab-id="t3"]').hasPointerCapture(${out.mouseCaptureBeforeMove.id})`)
    const dragEvents=out.mouseDrag.events.slice(out.mouseClick.events.length)
    check('E1 >12px mouse drag captures and releases, never activates or commits in renderer', drag.hit==='t3' && out.mouseDrag.active==='t4' &&
      out.mouseDrag.trace.slice(out.mouseClick.trace.length).map(x=>x.name).join()==='beginDrag' &&
      out.mouseCaptureBeforeMove.held && !out.mouseCaptureAfterRelease &&
      dragEvents.some(x=>x.type==='gotpointercapture'&&x.tab==='t3') && dragEvents.some(x=>x.type==='lostpointercapture'&&x.tab==='t3'))
    check('E1 drag/no-drag regions preserved', out.initial.tabRegion==='no-drag' && out.initial.stripRegion==='no-drag' && out.initial.navRegion==='drag')
    await key(cdp,'Escape')
    await key(cdp,'End')
    await until(ev,`document.querySelector('[aria-selected=true]').dataset.tabId==='t10'`,'End selects t10')
    out.keyEnd=await ev(shellState)
    await shot('E-shell-end-forced-reduce.png')
    await key(cdp,'ArrowRight')
    await until(ev,`document.querySelector('[aria-selected=true]').dataset.tabId==='t0'`,'ArrowRight wraps to t0')
    out.keyWrap=await ev(shellState)
    await key(cdp,'ArrowLeft')
    await until(ev,`document.querySelector('[aria-selected=true]').dataset.tabId==='t10'`,'ArrowLeft wraps to t10')
    out.keyWrapLeft=await ev(shellState)
    await key(cdp,'Home')
    await until(ev,`document.querySelector('[aria-selected=true]').dataset.tabId==='t0'`,'Home selects t0')
    out.keyHome=await ev(shellState)
    check('E1 keyboard reaches both edges with active tab in view and focus visible', out.keyEnd.focus==='t10' && out.keyEnd.scroll===out.keyEnd.max && out.keyEnd.focusVisible &&
      out.keyWrap.focus==='t0' && out.keyWrapLeft.focus==='t10' && out.keyHome.focus==='t0' && out.keyHome.scroll===0 && out.keyHome.focusVisible)
    await key(cdp,'ArrowRight',10)
    await until(ev,`window.trace.some(x=>x.name==='reorderTab')`,'keyboard reorder bridge call')
    await key(cdp,'F10',8)
    out.keyContext=await ev(shellState)
    await key(cdp,'Enter')
    await until(ev,`window.trace.some(x=>x.name==='detachTab')`,'keyboard detach bridge call')
    out.keyDetach=await ev(shellState)
    check('E1 keyboard reorder and detach requests retain correct target/revisions', out.keyContext.detachFocused && out.keyContext.focus==='t0' &&
      out.keyDetach.order[1]==='t0' && out.keyDetach.trace.find(x=>x.name==='reorderTab')?.req?.index===1 &&
      out.keyDetach.trace.find(x=>x.name==='detachTab')?.req?.tabId==='t0')
    check('shell no project API or plugin boot', !report.requests.some(r=>r[2].startsWith('/api/')))
  } catch(e) { out.last=await ev(shellState); throw e }
  finally { win.destroy() }
}
const progressRead = `(()=>{
  const p=document.querySelector('[role=progressbar].vxs-progress'), f=p.querySelector('.vxs-progress-fill'), track=getComputedStyle(p), ind=getComputedStyle(p,'::before'), fill=f?getComputedStyle(f):null;
  const rect=p.getBoundingClientRect(), s=document.createElement('span');
  p.append(s); const roles={}; for(const k of ['Canvas','CanvasText','Highlight']) {s.style.color=k;roles[k]=getComputedStyle(s).color} s.remove()
  const hint=document.getElementById(p.getAttribute('aria-describedby')||'missing-hint');
  return { theme:document.documentElement.dataset.theme, reduced:matchMedia('(prefers-reduced-motion: reduce)').matches, forced:matchMedia('(forced-colors: active)').matches, roles,
    label:p.getAttribute('aria-label'), ariaNow:p.getAttribute('aria-valuenow'), hint:hint?{text:hint.textContent.trim(),visible:!!hint.checkVisibility()}:null,
    track:{width:rect.width,height:rect.height,bg:track.backgroundColor,outlineColor:track.outlineColor,outlineWidth:track.outlineWidth,outlineStyle:track.outlineStyle,forcedAdjust:track.forcedColorAdjust},
    fill:f?{width:f.getBoundingClientRect().width,inlineWidth:f.style.width,bg:fill.backgroundColor,transition:fill.transitionDuration,animation:fill.animationName}:null,
    mark:{width:ind.width,height:ind.height,bg:ind.backgroundColor,content:ind.content,transition:ind.transitionDuration,animation:ind.animationName},
    animations:p.getAnimations({subtree:true}).map(a=>a.transitionProperty??a.animationName??'WAAPI') }
})()`
function luminance(color) {
  const space=color.startsWith('color(srgb ') ? 1 : 255
  const numbers=color.replace(/^color\(srgb /,'').match(/[\d.]+/g)
  if(!numbers||numbers.length<3)throw Error('Unknown RGB serialization: '+color)
  const rgb=numbers.slice(0,3).map(x=>Number(x)/space).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4)
  return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722
}
function contrast(a,b) {
  const values=[luminance(a),luminance(b)].sort((x,y)=>y-x)
  return +( (values[0]+0.05)/(values[1]+0.05) ).toFixed(2)
}
async function graphify(mode, forced, reduce) {
  theme=mode
  const name=[mode,forced?'forced':'normal',reduce?'reduce':'full'].join('-')
  const {win,cdp,ev,shot}=await page(name,`(${socketBootstrap})(${JSON.stringify(version.version)})`,forced,reduce,mode,pluginRoute)
  const out=report.graphify[name]={}
  try {
    await until(ev,`document.querySelector('.vxs-progress[aria-valuenow="0"]') && document.documentElement.dataset.theme===${JSON.stringify(mode)}`,'initial module progress')
    for (const value of [0,42,100,'unknown']) {
      const data=running(value)
      await ev(`window.eProgress(${JSON.stringify(data)})`)
      const test=value==='unknown'?`.vxs-progress--unknown`:`.vxs-progress[aria-valuenow="${value}"]`
      await until(ev,`!!document.querySelector(${JSON.stringify(test)})`,'progress '+value)
      const m=out[value]=await ev(progressRead)
      const tree=await cdp('Accessibility.getFullAXTree')
      const ax=tree.nodes.find(n=>n.role?.value==='progressbar')
      m.ax={name:ax?.name?.value,value:ax?.value?.value,description:ax?.description?.value,range:ax?.properties?.filter(x=>x.name.startsWith('value'))}
      m.contrast=contrast(m.track.bg, m.fill?.bg??m.mark.bg)
      const label=name+' '+value
      check(label+' theme/media state', m.theme===mode && m.forced===forced && m.reduced===reduce)
      check(label+' accessible name and determinate value (or no unknown value)', m.label==='Indexing…' && m.ax.name===m.label && (value==='unknown' ? m.ariaNow===null && m.ax.value===undefined : m.ariaNow===String(value)&&m.ax.value===value))
      if (forced) check(label+' track Canvas, 1px CanvasText boundary, mark/fill Highlight',m.track.bg===m.roles.Canvas&&m.track.outlineColor===m.roles.CanvasText&&m.track.outlineWidth==='1px'&&m.track.outlineStyle==='solid'&&(m.fill?.bg??m.mark.bg)===m.roles.Highlight)
      check(label+' no transitions or animations on progress',m.animations.length===0 && (!m.fill||m.fill.transition==='0s'&&m.fill.animation==='none') && m.mark.animation==='none' && m.mark.transition==='0s')
      if (value === 'unknown') check(label+' static marker, no width pretending to be a percent, visible and AX text', !m.fill&&m.mark.width==='12px'&&m.mark.content==='""'&&m.hint?.visible&&m.hint.text==='Progress is unknown.'&&m.ax.description===m.hint.text)
      else check(label+' width follows current value without tween',m.fill?.inlineWidth===value+'%'&&Math.abs(m.fill.width-m.track.width*value/100)<1)
      if (value===42||value==='unknown') {
        check(label+' colored cue visibly distinct', m.contrast>=3)
        if (forced && reduce) {
          await ev(`document.querySelector('[role=progressbar].vxs-progress').scrollIntoView({block:'center'})`)
          await shot('E-graphify-'+name+'-'+value+'.png')
        }
      }
    }
  } catch(e) { out.last=await ev('({theme:document.documentElement.dataset.theme,url:location.pathname,html:document.body.innerText.slice(0,3500), progress:[...document.querySelectorAll("[role=progressbar]")].map(x=>x.outerHTML)})'); throw e }
  finally { win.destroy() }
}
async function run() {
  await app.whenReady()
  app.on('window-all-closed',()=>{})
  session.defaultSession.webRequest.onBeforeRequest((d,cb)=>{
    const allow=d.url.startsWith(origin+'/')||d.url.startsWith('data:')||d.url.startsWith('blob:')
    if(!allow)report.blocked.push(d.url)
    cb({cancel:!allow})
  })
  await protocol.handle('https',responseFor)
  for (const [name,fn] of [['shell',shell], ...['light','dark'].flatMap(mode=>[[mode+' normal',()=>graphify(mode,false,false)],[mode+' forced reduce',()=>graphify(mode,true,true)]])]) {
    console.log('Running '+name)
    try { await fn() } catch(e) {console.log(String(e.stack));report.console.push({name,error:String(e.stack)});check(name+' completed',false)}
  }
  check('real plugin module served in every Graphify run', report.requests.filter(r=>r[2]===pluginAsset).length===4)
  check('zero unmapped fixture routes; only known optional external font requests were blocked', report.unmapped.length===0&&report.blocked.every(url=>url.startsWith('https://fonts.googleapis.com/css2?')))
  check('no runtime exceptions',report.console.length===0)
}
run().catch(e=>{ report.console.push({fatal:String(e.stack)});check('replay completed',false) }).finally(()=>{
  const failed=report.checks.filter(c=>!c.passed)
  fs.writeFileSync(path.join(output,'E-results.json'),JSON.stringify(report,null,2)+'\n')
  console.log(`VS-244/E ${report.checks.length-failed.length}/${report.checks.length} passed; ${failed.map(x=>x.label).join('; ')}`)
  app.exit(failed.length?1:0)
})
