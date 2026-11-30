'use strict'
// VS-246: Real native window, two SPA roles, production desktop controller,
// preload and IPC. Only data/network and the native mouse-up oracle are mocked.
const e = require('electron')
const {app, BrowserWindow, WebContentsView, ipcMain, screen, session, nativeImage, Menu} = e
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const {createRequire} = require('node:module')
const {createHash} = require('node:crypto')
const repo = path.resolve(process.env.VXS_REPO || process.cwd())
const tmp = path.join(repo, '.voxarium_studio/temp/TASK-246/electron-seam')
const output = path.resolve(process.env.VXS_SEAM_OUT || path.join(tmp, 'after'))
const staticDir = path.resolve(process.env.VXS_SEAM_STATIC || path.join(tmp, 'static-after'))
const sourceRoot = path.resolve(process.env.VXS_SEAM_SOURCE || repo)
fs.mkdirSync(output, {recursive:true})
const profile = fs.mkdtempSync(path.join(output, 'profile-'))
app.setName('VS-246 isolated seam replay')
for (const name of ['appData', 'userData', 'sessionData', 'crashDumps']) {
  const dir = path.join(profile, name)
  fs.mkdirSync(dir)
  app.setPath(name, dir)
}
app.setAppLogsPath(path.join(profile, 'logs'))
for (const arg of ['disable-background-networking','disable-component-update','no-proxy-server']) app.commandLine.appendSwitch(arg)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
const desktop = file => path.join(repo, 'desktop', file)
const mainPath = desktop('main.cjs')
const repoRequire = createRequire(mainPath)
const {ORIGIN} = repoRequire('./policy.cjs')
const {registerWindowControls} = repoRequire('./window-controls.cjs')
const {SHELL_HEADER_HEIGHT} = repoRequire('./tabs.cjs')
const version = JSON.parse(fs.readFileSync(path.join(staticDir,'studio-version.json'),'utf8'))
let theme = {mode:'dark', sidebar:'labels', accent:'#a394e8', mono_font:'system'}
const projectRefs = Array.from({length:8}, (_,i) => ({root:'C:/Fixture/Workspace '+(i+1),project_id:'fixture'+i,epoch:'fixture-epoch-'+i}))
const refByRoot = root => projectRefs.find(ref => ref.root === root) || null
const refs = new Map(projectRefs.map(p=>[p.project_id,p]))
const syntheticMember = {id:'producer',name:'Producer',builtin:'producer',role:'Producer',kind:'agent',agent_backend:'codex',model:'auto'}
const syntheticTeam = {id:'fixture-team',name:'Fixture engineering',members:[syntheticMember],tasks:[],task_statuses:[]}
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.ico':'image/x-icon'}
const report = {
  runtime:{electron:process.versions.electron, chromium:process.versions.chrome, platform:process.platform},
  version, nativeHeaderDip:SHELL_HEADER_HEIGHT, screenshots:{}, scenarios:{}, interaction:{},
  blocked:[], unmapped:[], errors:[], drag:[], checks:[],
  sourceHashes:Object.fromEntries(['frontend/src/DesktopShell.vue','frontend/src/components/layout/DesktopTitleBar.vue','frontend/src/components/layout/ProjectTabStrip.vue','frontend/src/components/layout/SideNav.vue','frontend/src/styles/base.css','frontend/src/styles/tokens.css','desktop/main.cjs'].map(file=>[file,createHash('sha256').update(fs.readFileSync(path.join(file.startsWith('desktop/')?repo:sourceRoot,file))).digest('hex')]))
}
const save = () => fs.writeFileSync(path.join(output,'measurements.json'),JSON.stringify(report,null,2)+'\n')
const json = data => new Response(JSON.stringify(data), {headers:{'content-type':'application/json'}})
const config = () => ({language:'en',theme:{...theme},docs:{},explorer:{show_data_dir:false,show_hidden:false}})
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms))
const record = (name,pass,actual) => report.checks.push({name,pass:Boolean(pass),actual})
function socketStub(v) {
  let seq=0
  class OfflineSocket extends EventTarget {
    constructor(url) { super(); this.url=url; this.readyState=0; setTimeout(()=> {
      if(this.readyState!==0) return
      this.readyState=1;this.fire(new Event('open'));this.message('system.hello',{version:v,project:'C:/Fixture',seq})
    },5) }
    fire(event) { this.dispatchEvent(event);this['on'+event.type]?.(event) }
    send(message) { if(JSON.parse(message).action==='ping') this.message('system.pong',{}) }
    close() { this.readyState=3;this.fire(new CloseEvent('close')) }
    message(type,data) {
      const id=location.pathname.split('/')[2]
      const scope=id?{project_id:id,epoch:'fixture-epoch-'+id.slice(7)}:{}
      this.fire(new MessageEvent('message',{data:JSON.stringify({type,data,seq:++seq,ts:'2026-11-25T12:00:00Z',...scope})}))
    }
  }
  for(const [k,v] of Object.entries({CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3})) OfflineSocket[k]=v
  window.WebSocket=OfflineSocket
}
async function fixture(input, init) {
  const req = input instanceof Request ? input : new Request(input,init)
  const url = new URL(req.url), m = req.method, p = url.pathname
  if (url.origin!==ORIGIN) {
    if (!report.blocked.includes(url.origin)) report.blocked.push(url.origin)
    return new Response('',{status:403})
  }
  const [,id,scopePath] = /^\/api\/projects\/([^/]+)(\/.*)$/.exec(p)||[]
  const route = scopePath || (p.startsWith('/api/')?p.slice(4):'')
  if (route) {
    const binding = refs.get(id)
    if (route==='/project' && binding) return json({...binding,name:path.basename(binding.root),data_dir:binding.root+'/.voxarium_studio',config:config(),version,auth_required:false,vcs:null,is_git_repo:false,concurrency_limits:{},counts:{plugins:0,node_types:0,pipelines:0}})
    if (route==='/application/settings' || route==='/settings/application') {
      if (m !== 'GET') Object.assign(theme,(await req.json()).theme)
      return json(config())
    }
    if (route==='/settings') return json(config())
    if (route==='/status') return json({database:true,event_seq:0,ws_clients:1,jobs:[],agent_backends:{},vcs_backends:{}})
    if (route==='/sync') return json({enabled:false,state:'disabled',peers:[]})
    if (route==='/updates') return json({supported:false,available:false,state:'idle',log:[]})
    if (route==='/project/task-counts') return json({in_progress:1,needs_review:0})
    if (route==='/explorer/tree') return json([])
    if (route==='/vcs/status') return json({entries:[],branch:null,status:'unavailable'})
    if (route==='/teams') return json([syntheticTeam])
    if (route==='/teams/fixture-team') return json(syntheticTeam)
    if (route==='/teams/member-options') return json({agent_backends:{},effort_levels:[],permission_modes:[],common_tools:[],suggested_models:[]})
    if (route==='/ai-access/consumer') return json({enabled:false})
    if (['/settings/api-backends','/project/recent','/chats','/search/providers','/plugins/grammars','/plugins','/plugins/pages','/projects/recent','/tree/status'].includes(route)) return json([])
    if (route==='/fs/picker'||route==='/project/picker' || route==='/project/picker/status') return json({available:false,reason:'fixture'})
  } else {
    const isDoc = p==='/'|| /^\/p\/fixture\d+(\/[-a-z]*)?$/.test(p)
    const file = isDoc ? path.join(staticDir,'index.html') : path.resolve(staticDir,'.'+p)
    if (file.startsWith(staticDir+path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      const body = fs.readFileSync(file)
      return new Response(isDoc ? body.toString().replace('<head>', '<head><script>('+socketStub+')('+JSON.stringify(version)+')</script>') : body,{headers:{'content-type':mime[path.extname(file)]||'application/octet-stream'}})
    }
  }
  const missing = m+' '+p
  if (!report.unmapped.includes(missing)) report.unmapped.push(missing)
  return new Response('Unmapped fixture: '+missing,{status:404})
}
const nativeTerminal = {async request(op,payload) {
  report.drag.push({op,token:payload.token,...(op==='prepare'?{hwnd:payload.hwnd}:{})})
  if (op==='arm') this.lease=payload.token
  if (op==='cancel' || op==='finish') this.lease=null
  return {valid:true,consumed:true}
}, async stop(){}}
function controller(controls) {
  // Opt out of boot (instance lock/backend launch/update) while keeping the exact
  // production window + registry + overlay + drag creation path in one place.
  const text = fs.readFileSync(mainPath,'utf8')
  const start = text.indexOf('function registerRendererShortcuts(')
  const end = text.indexOf('async function boot()', start)
  if (start<0||end<0) throw Error('Cannot locate desktop-controller boundaries')
  const make = vm.runInNewContext(text.slice(start,end)+'\ncreateDesktopController',{__dirname:path.dirname(mainPath),require:repoRequire,path,WebContentsView,BrowserWindow,ipcMain,screen,ORIGIN,process,fetch:fixture,productName:app.name,appIcon:desktop('assets/icon.ico'),quitting:false,logStartup:(event,detail)=>report.drag.push({event,...detail}),currentMessages:()=>({sessionFailed:'Failed mock session'}),dialog:{showErrorBox:(_title,error)=>report.errors.push(error)},openExternal:()=>{},setTimeout,clearTimeout,Promise},{filename:mainPath})
  return make({backend:{ensureProject:async ({path:root})=>{
    const binding = refByRoot(root); if(!binding) throw Error('Unexpected project root: '+root)
    return binding
  }},canonicalizeRoot:async root=>root, nativeTerminal,
  sessionState:{load:async()=>{throw Object.assign(Error('Fixture seed'),{code:'desktop_session_missing'})},save:async()=>{}},
  configureWindow(win){win.setMenu(null);controls().registerWindow(win,{tray:{hide:()=>win.hide(),setLocale:()=>{}}})},
  configureContents(contents){
    contents.on('console-message',(details)=>{
      if(details.level==='error'&&!details.message.startsWith('Failed to load resource')) report.errors.push({role:new URL(contents.getURL() || ORIGIN).pathname==='/'?'shell':'project',message:details.message})
    })
  }})
}
const doc = wc => script=>wc.executeJavaScript(script)
async function until(fn,label) {
  for(let attempt=0;attempt<120;attempt++){
    let r
    try { r=await fn() }catch{}
    if(r) return r
    await delay(35)
  }
  throw Error('Timeout: '+label)
}
const nativeView = win => win.contentView.children.find(view=>view.webContents && view.webContents!==win.webContents)
const digest = img => createHash('sha256').update(img.toPNG()).digest('hex')
const cssRects = `(()=>{
 const rect=e=>{if(!e)return null; const r=e.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}}
 const q=s=>document.querySelector(s), shape=q('.project-tab-strip__item.is-active'), list=q('.project-tab-strip__tabs'), rail=q('.nav-rail-slot'), panel=q('.nav-rail-slot>.vxs-rail')||q('.nav-rail-slot .vxs-rail'), focus=document.activeElement
 const before=shape?getComputedStyle(shape,'::before'):null
 const rs=getComputedStyle(document.documentElement), attr=document.documentElement.dataset
 const color=e=>e?getComputedStyle(e).backgroundColor:null
 return {viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,compact:matchMedia('(width < 600px)').matches,theme:attr.theme,side:attr.sidebar,zoomCSS:rs.zoom,
 title:rect(q('.desktop-titlebar')),strip:rect(q('.project-tab-strip')),list:rect(list),controls:rect(q('.desktop-titlebar__controls')),
 first:rect(list?.querySelector('[role=tab]')),active:rect(shape),selected:shape?.querySelector('[role=tab]')?.dataset.tabId,
 shoulder:before?{width:before.width,left:before.left,content:before.content,insetInlineStart:before.insetInlineStart}:null,
 rail:rect(rail),railPanel:rect(panel),main:rect(q('.vxs-main')),page:rect(q('.vxs-page-surface')),producer:rect(q('.producer-page')),drawer:q('dialog.nav-drawer')?.open??false,
 tabs:list?{left:list.scrollLeft,max:list.scrollWidth-list.clientWidth,n:list.querySelectorAll('[role=tab]').length}:null,
 focus:{tab:focus?.dataset.tabId,detach:focus?.dataset.detachTabId,open:focus?.classList.contains('project-tab-strip__open'),visible:focus?.matches(':focus-visible'),outline:focus?getComputedStyle(focus).outline:null},
 colors:{head:color(q('.desktop-titlebar')),rail:color(panel),tab:color(shape),main:color(q('.vxs-main')),page:color(q('.vxs-page-surface'))},
 region:Object.fromEntries(['.desktop-titlebar','.project-tab-strip','.project-tab-strip__tabs','[role=tab]','.project-tab-strip__open','.desktop-titlebar__controls'].map(s=>[s,q(s)?getComputedStyle(q(s)).getPropertyValue('app-region'):null])),
 modeKey:localStorage.getItem('voxarium_studio.appearance.mode'), route:location.pathname,
 identity:window.fixtureIdentity??=String(performance.timeOrigin)+':'+Math.random()
 }
})()`
function rgb(buffer,width,x,y) {
  const o=(y*width+x)*4, color=[buffer[o+2],buffer[o+1],buffer[o]]
  return color.map(n=>n.toString(16).padStart(2,'0')).join('')
}
async function screenshot(win,view,label,whole=false) {
  const {width,height}=win.getContentBounds()
  let out, join=null, method
  const bitmap = async (webContents,label) => {
    const problems=[]
    for(const fromSurface of [true,false]){
      try{
        const r=await cdp(webContents,'Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface});
        const img=nativeImage.createFromBuffer(Buffer.from(r.data,'base64'))
        if(!img.isEmpty()) return img
      }catch(error){problems.push(String(error))}
    }
    try{return await webContents.capturePage()}catch(e){throw Error('Cannot capture '+label+': '+problems.join('; ')+'; '+e)}
  }

  if(!out) {

    // The fallback uses the existing renderer surfaces at their true native
    // window bounds, not an approximation of either layout.
    const shell = await bitmap(win.webContents,'shell')
    out=shell; method='renderer-captures'
    if(view) {
      const b=view.getBounds(), project=await bitmap(view.webContents,'project')
      const base=shell.getSize(), bottom=project.getSize()
      const canvas=shell.toBitmap()
      const y=Math.round(b.y*base.height/height), x=Math.round(b.x*base.width/width)
      const rows=Math.min(bottom.height,base.height-y), line=Math.min(bottom.width,base.width-x)*4
      const fill=project.toBitmap()
      for(let r=0;r<rows;r++) fill.copy(canvas,((r+y)*base.width+x)*4,r*bottom.width*4,r*bottom.width*4+line)
      out=nativeImage.createFromBitmap(canvas,base); join={shell:base,project:bottom,offset:[x,y],overlaid:[line/4,rows]}
    }
  }
  const d=out.getSize(), png=whole?out:out.crop({x:0,y:0,width:d.width,height:Math.min(d.height,243)})
  fs.writeFileSync(path.join(output,label+'.png'),png.toPNG())
  const buf=out.toBitmap(), at=join?.offset[1]
  report.screenshots[label]={size:png.getSize(),method,nativeJoin:join,sha256:digest(png),
    seam:at===undefined?null:[2,24,46,48,52,64,90,145,200,222,224,230,250,270,300,350].filter(x=>x<d.width).map(x=>({x,rgb:[at-3,at-2,at-1,at,at+1,at+2].map(y=>rgb(buf,d.width,x,y))}))}
}
async function cdp(wc,method,params={}) {
  if(!wc.debugger.isAttached()) wc.debugger.attach('1.3')
  return wc.debugger.sendCommand(method,params)
}
const keyCode={Home:36,End:35,ArrowLeft:37,ArrowRight:39,F10:121,Enter:13,Escape:27,Tab:9}
async function key(wc,key,modifiers=0) {
  const args={key,code:key,modifiers,windowsVirtualKeyCode:keyCode[key],nativeVirtualKeyCode:keyCode[key]}
  await cdp(wc,'Input.dispatchKeyEvent',key==='Enter'?{type:'keyDown',text:'\r',unmodifiedText:'\r',...args}:{type:'rawKeyDown',...args})
  await cdp(wc,'Input.dispatchKeyEvent',{type:'keyUp',...args})
}
async function point(wc,sel) {
  return doc(wc)(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null; const r=e.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2; return {x,y,hit:document.elementFromPoint(x,y)?.closest(${JSON.stringify(sel)})===e, appRegion:getComputedStyle(e).getPropertyValue('app-region')}})()`)
}
const mouse = (wc,type,{x,y},button='none',buttons=0,clickCount=0)=>cdp(wc,'Input.dispatchMouseEvent',{type,x,y,button,buttons,clickCount})
async function click(wc,sel) {
  const p = await point(wc,sel)
  if(!p?.hit) throw Error('Hit failed: '+sel+' '+JSON.stringify(p))
  await mouse(wc,'mouseMoved',p)
  await mouse(wc,'mousePressed',p,'left',1,1)
  await mouse(wc,'mouseReleased',p,'left',0,1)
  return p
}
const ready = wc => doc(wc)("!!document.querySelector('[data-producer-workspace]') && !!document.querySelector('.vxs-page-surface')")
async function producer(view) {
  const wc=view.webContents
  await until(()=>doc(wc)("!!document.querySelector('a[href$=\"/producer\"]')"),'producer navigation')
  await doc(wc)("document.querySelector('a[href$=\"/producer\"]').click()")
  await until(()=>ready(wc),'Producer page')
  await doc(wc)('document.fonts.ready.then(()=>true)')
}
async function themeChange(view,patch) {
  const ev=doc(view.webContents)
  await ev(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('theme').update(${JSON.stringify(patch)})`)
}
function hwnd(win) {return win.getNativeWindowHandle().readBigUInt64LE().toString()}
let activeController, controls
async function run() {
  Menu.setApplicationMenu(null)
  for(const scheme of ['http','https']) session.defaultSession.protocol.handle(scheme,fixture)
  activeController = controller(()=>controls)
  const c=activeController
  ipcMain.handle('studio:update',()=>({supported:false,available:false,state:'idle',log:[]}))
  ipcMain.handle('studio:notifications',()=>({supported:false,enabled:false}))
  controls = registerWindowControls(ipcMain,c.bridge,{hide(){c.getActiveWindow()?.hide()},setLocale(){}})
  await c.initializeSession()
  const win=c.getActiveWindow(), wc=win.webContents, id=String(win.id)
  win.setPosition(100,100)
  const setWidth = async (width,height=760) => {
    // Production min width is 900 DIP; override only this fixture so 599/600 CSS
    // can also be exercised at 100% without altering the repo or normal windows.
    win.setMinimumSize(200,300)
    win.setContentSize(width,height)
    const view=nativeView(win), expected=Math.round(width/wc.getZoomFactor())
    if (view) {
      const vc=view.webContents
      if (view.__fixtureMetrics) {await cdp(vc,'Emulation.clearDeviceMetricsOverride'); view.__fixtureMetrics=false}
      await delay(180)
      if ((await doc(vc)('innerWidth'))!==expected) {
        // On this host the child viewport occasionally lags a one-DIP step.
        // Re-run the native resize before using CDP only as a labelled fallback.
        win.setContentSize(width-5,height)
        await delay(125)
        win.setContentSize(width,height)
        await delay(180)
      }
      if ((await doc(vc)('innerWidth'))!==expected) {
        const dpr=await doc(vc)('devicePixelRatio'), h=await doc(vc)('innerHeight')
        await cdp(vc,'Emulation.setDeviceMetricsOverride',{width:expected,height:h,deviceScaleFactor:dpr,mobile:false})
        view.__fixtureMetrics=true
        ;(report.metricsFallback??=[]).push({requestedDip:width,viewport:expected})
        await delay(125)
      }
    }
    await until(async()=>Math.abs((await doc(wc)('innerWidth'))-expected)<1.1,'native shell width '+width)
  }
  const first = await c.openProject(projectRefs[0].root,id)
  const project = nativeView(win), pwc=project.webContents
  await producer(project)
  await delay(280)
  const scenario = async (name,{owner=win,view=project,whole=false,picture=true}={}) => {
    const a=await doc(owner.webContents)(cssRects), b=await doc(view.webContents)(cssRects)
    const base=owner.getContentBounds(), native=view.getBounds()
    const left = a.active && a.list ? Math.max(a.list.left, a.active.left+(parseFloat(a.shoulder?.left)||0)) : null
    report.scenarios[name]={shell:a,project:b,shellNative:base,projectNative:native,
      shellZoom:owner.webContents.getZoomFactor(),projectZoom:view.webContents.getZoomFactor(),
      leftVisiblePaintCSS:left,railToListCSS:b.rail ? a.list.left-b.rail.right : null,
      nativeTitleBottomDip:a.title.bottom*owner.webContents.getZoomFactor(),
      projectContents:view.webContents.id}
    if(picture) try {await screenshot(owner,view,name,whole)} catch(error) {report.screenshots[name]={error:String(error)}}
    save()
    return report.scenarios[name]
  }
  const snapTheme = async (mode,sidebar) => {
    await themeChange(project,{mode,sidebar})
    await until(()=>doc(wc)(`document.documentElement.dataset.theme===${JSON.stringify(mode)}`),'shell '+mode)
    await delay(90)
  }
  await scenario('labels-dark-wide',{whole:true})
  await snapTheme('light','labels')
  await scenario('labels-light-wide')
  await snapTheme('dark','icons')
  await scenario('icons-dark-wide')
  await snapTheme('light','auto')
  const collapsed=await scenario('auto-light-wide')
  const railPoint=await point(pwc,'.nav-rail-slot .nav-link-active')
  await mouse(pwc,'mouseMoved',railPoint)
  await doc(pwc)("document.querySelector('.nav-rail-slot .nav-link-active').focus()")
  await delay(400)
  const hovered=await scenario('auto-light-hover')
  record('Auto hover overlays, without moving the page',hovered.project.main.left===collapsed.project.main.left && hovered.shell.list.left===collapsed.shell.list.left && hovered.project.railPanel?.width>collapsed.project.railPanel?.width,
    {before:[collapsed.project.main.left,collapsed.project.railPanel?.width],after:[hovered.project.main.left,hovered.project.railPanel?.width]})
  await mouse(pwc,'mouseMoved',{x:700,y:200})
  await snapTheme('dark','labels')
  await setWidth(600)
  await scenario('labels-dark-600')
  await setWidth(599)
  await scenario('labels-dark-599')
  const selector='.nav-compact-slot button'
  await click(pwc,selector)
  await until(()=>doc(pwc)('!!document.querySelector("dialog[open].nav-drawer")'),'compact drawer')
  const drawer=await scenario('labels-dark-599-drawer')
  record('Compact navigation drawer does not shift page',drawer.project.main.left===report.scenarios['labels-dark-599'].project.main.left && drawer.shell.list.left===report.scenarios['labels-dark-599'].shell.list.left)
  await key(pwc,'Escape')
  await until(()=>doc(pwc)('!document.querySelector("dialog[open].nav-drawer")'),'drawer close')
  await setWidth(900)
  const setZoom=async factor=>{
    wc.setZoomFactor(factor)
    pwc.setZoomFactor(factor)
    await delay(250)
  }
  await setZoom(1.25)
  await scenario('labels-dark-zoom125')
  await setWidth(750)
  await scenario('labels-dark-600-zoom125')
  await setWidth(749)
  await scenario('labels-dark-599-zoom125')
  await setZoom(1)
  await setWidth(1100)
  const returned=await scenario('labels-dark-restored',{picture:false})
  if (process.env.VXS_SEAM_MODE==='before') return
  const near=(a,b)=>Math.abs(a-b)<0.02
  for(const [label,s] of Object.entries(report.scenarios)){
    if(s.project.rail) record(label+' rail/main/strip and shoulder align', near(s.project.rail.right,s.project.main.left)&&near(s.shell.list.left,s.project.main.left)&&near(s.leftVisiblePaintCSS,s.shell.list.left))
    else record(label+' compact starts at zero, no permanent rail', s.project.compact&&s.project.main.left===0&&s.shell.list.left===0&&s.leftVisiblePaintCSS===0)
    record(label+' native project starts at shell bottom',near(s.nativeTitleBottomDip,s.projectNative.y))
  }
  record('Same project renderer and document through width, zoom and theme changes',
    returned.projectContents===report.scenarios['labels-dark-wide'].projectContents && returned.project.identity===report.scenarios['labels-dark-wide'].project.identity)
  await click(wc,'.project-tab-strip__open')
  await until(()=>doc(wc)('!!document.querySelector(".desktop-shell__menu[role=dialog]")'),'shell project picker')
  report.interaction.menu={nativeBounds:project.getBounds(),visible:project.getVisible(),shell:await doc(wc)(cssRects)}
  await screenshot(win,null,'shell-picker',false)
  record('Open-project picker removes native project hit area',report.interaction.menu.nativeBounds.height===0 || report.interaction.menu.visible===false,report.interaction.menu.nativeBounds)
  await key(wc,'Escape')
  await until(()=>doc(wc)('!document.querySelector(".desktop-shell__menu[role=dialog]")'),'shell picker close')
  const exposed=await scenario('labels-dark-menu-restored',{picture:false})
  record('Picker closes to same live project view and page position',exposed.project.identity===returned.project.identity && exposed.projectNative.y===returned.projectNative.y && exposed.project.main.left===returned.project.main.left)
  let last
  for(const p of projectRefs.slice(1)) last=await c.openProject(p.root,id)
  const lastView=nativeView(win)
  await producer(lastView)
  c.activateTab(first.tabId)
  wc.focus()
  await delay(220)
  const alive = await scenario('many-start',{picture:false})
  const tabSel = tid=>'[data-tab-id='+JSON.stringify(tid)+']'
  await doc(wc)(`document.querySelector(${JSON.stringify(tabSel(first.tabId))}).focus()`)
  await key(wc,'End')
  await until(()=>c.registry.getWindow(id).activeTabId===last.tabId,'keyboard End activation')
  const end=await scenario('many-keyboard-end',{view:lastView})
  record('End activates and reveals last tab; keyboard focus ring exists',end.shell.selected===last.tabId&&end.shell.tabs.left>0&&end.shell.focus.tab===last.tabId&&end.shell.focus.visible,
    {selected:end.shell.selected,scroll:end.shell.tabs.left,focus:end.shell.focus})
  wc.focus()
  await key(wc,'Home')
  await until(()=>c.registry.getWindow(id).activeTabId===first.tabId,'keyboard Home activation')
  await delay(150)
  const home=await scenario('many-keyboard-home',{picture:false})
  record('Home restores first tab and scroll start with same project renderer',home.shell.selected===first.tabId&&home.shell.tabs.left===0&&home.project.identity===alive.project.identity)
  const second=c.registry.getWindow(id).tabIds[1]
  const hot=await point(wc,tabSel(second))
  if(!hot?.hit) throw Error('Second tab has no actual center hit: '+JSON.stringify(hot))
  wc.focus()
  await click(wc,tabSel(second))
  await until(()=>c.registry.getWindow(id).activeTabId===second,'pointer activation of second tab')
  record('Pointer hit arms/disarms production coordinator and activates the right tab',report.drag.some(x=>x.op==='arm')&&report.drag.some(x=>x.op==='cancel'),hot)
  c.activateTab(first.tabId)
  wc.focus()
  await delay(180)
  const anchor=await point(wc,tabSel(first.tabId))
  const landing=await point(wc,tabSel(second))
  await mouse(wc,'mouseMoved',anchor)
  await mouse(wc,'mousePressed',anchor,'left',1,1)
  const token=await until(()=>nativeTerminal.lease,'native drag arm')
  const q=win.getContentBounds(), z=wc.getZoomFactor()
  const target={x:q.x+Math.round((landing.x+16)*z),y:q.y+Math.round(landing.y*z)}
  await mouse(wc,'mouseMoved',{x:landing.x+16,y:landing.y},'left',1)
  await mouse(wc,'mouseReleased',{x:landing.x+16,y:landing.y},'left',0,1)
  const applied=await nativeTerminal.onTerminal({token,kind:'up',provenance:'native-hook',point:screen.dipToScreenPoint(target),target:{hwnd:hwnd(win),pid:process.pid,className:'Chrome_WidgetWin_1'}})
  await delay(170)
  record('Native drag coordinator accepts reorder on visible tab, not decoration',applied && c.registry.getWindow(id).tabIds[1]===first.tabId,{applied,anchor,landing})
  wc.focus()
  await doc(wc)(`document.querySelector(${JSON.stringify(tabSel(first.tabId))}).focus()`)
  await key(wc,'F10',8)
  const detachFocus=(await doc(wc)(cssRects)).focus
  await key(wc,'Enter')
  const detached=await until(()=>{const t=c.registry.getTab(first.tabId);return t.ownerWindowId!==id && c.getWindow(t.ownerWindowId)},'keyboard detach via real IPC')
  await until(()=>ready(pwc),'same Producer after detach')
  await delay(160)
  const det=await scenario('detached-producer',{owner:detached})
  record('Shift+F10/Enter detached with same native WebContentsView and Producer document',
    detachFocus.detach===first.tabId&&nativeView(detached)===project&&det.projectContents===returned.projectContents&&det.project.identity===returned.project.identity,
    {detachFocus,detachOwner:detached.id,firstOwner:win.id,contents:pwc.id})
  const nd=detached.webContents
  const control=i=>'.desktop-titlebar__controls button:nth-child('+i+')'
  await click(nd,control(3))
  await until(()=>detached.isMaximized(),'native maximize button')
  await click(nd,control(3))
  await until(()=>!detached.isMaximized(),'native restore button')
  await click(nd,control(2))
  await until(()=>detached.isMinimized(),'native minimize button')
  detached.restore()
  await until(()=>!detached.isMinimized(),'restore from minimize')
  await click(nd,control(1))
  await until(()=>!detached.isVisible(),'native hide via tray stub')
  detached.show()
  await until(()=>detached.isVisible(),'show detached window')
  await click(nd,control(4))
  await until(()=>detached.isDestroyed(),'native close + project barrier')
  record('Window control hit regions work through real IPC (minimize, restore/maximize, close; tray hide callback mocked)',true)
  report.displays=screen.getAllDisplays().map(({size,scaleFactor})=>({size,scaleFactor}))
}
let watchdog
app.whenReady().then(async()=>{
  watchdog=setTimeout(()=>{report.fatal='Replay watchdog timeout';save();app.exit(2)},90000)
  try { await run() } catch(error) {report.fatal=error.stack||String(error)}
  finally {
    try {await activeController?.dispose()}catch(error){report.errors.push(error.stack||String(error))}
    controls?.dispose()
    clearTimeout(watchdog)
    save()
    app.exit(report.fatal||report.checks.some(result=>!result.pass)||Object.values(report.screenshots).some(x=>x.error)?1:0)
  }
})
