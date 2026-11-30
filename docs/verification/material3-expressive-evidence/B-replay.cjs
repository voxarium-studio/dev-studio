'use strict'
// VS-244 B. Offline, real Vue composition against intercepted synthetic REST/WS.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const [rootArg, staticArg, outArg] = process.argv.slice(2)
if (!rootArg || !staticArg || !outArg || !process.env.PLAYWRIGHT_MODULE || !process.env.CHROME_BIN)
  throw new Error('Usage: with PLAYWRIGHT_MODULE and CHROME_BIN set, node B-replay.cjs <repo> <static> <output>')
const repo = path.resolve(rootArg), staticRoot = path.resolve(staticArg), out = path.resolve(outArg)
if (out === staticRoot || out.startsWith(staticRoot + path.sep)) throw new Error('Use a separate output directory')
fs.mkdirSync(out,{recursive:true})
const old = path.join(repo,'docs/verification/material3-revision-evidence/replay.cjs')
const mod = new Module(old,module)
mod.filename = old
// Import the previous independently established route fixture without invoking its scenarios.
const replay = fs.readFileSync(old,'utf8').split('async function evidence(')[0]
const args = process.argv.slice()
process.argv[2] = staticRoot
process.argv[3] = out
mod._compile(replay + '\nmodule.exports={mock,origin,ROOT,stamp};',old)
process.argv.splice(0,process.argv.length,...args)
const {mock,origin,ROOT,stamp} = mod.exports
const {chromium} = require(process.env.PLAYWRIGHT_MODULE)
const mark = (time) => new Date(Date.parse(stamp)+time*1000).toISOString()
const messages = Array.from({length:44},(_,i)=>({
  id:'m-'+i,chat_id:'chat-b',member_id:'writer',role:i%2?'assistant':'user',kind:'message',
  text:'Fixture message '+String(i+1).padStart(2,'0')+' — Synthetic field note, no external data.',data:{},created_at:mark(i)
}))
const chat = {id:'chat-b',member_id:'writer',title:'Offline acceptance',agent_session_id:null,error:null,
  num_turns:0,total_cost_usd:0,total_tokens:0,created_at:stamp,last_message_at:mark(44),updated_at:stamp,is_running:false}
const member = {id:'writer',team_id:'qa',name:'Fixture Agent',role_title:'QA',kind:'agent',manager_id:null,
  responsibility:'Synthetic',can_assign_to:[],tags:[],agent_backend:'codex',model:'auto',allowed_tools:[],skills:[],effort:null}
const team = {id:'qa',name:'Synthetic QA',description:'',autostart_tasks:false,created_at:stamp,members:[member],tasks:[]}
const input = '[data-chat-widget] textarea'
const draft = 'Synthetic unsent draft / Черновик (VS-244)'
const wait = (n) => new Promise(r=>setTimeout(r,n))
function fixture(lang,theme,text) {
  const base=mock(lang,theme,text), traffic=[]
  async function route(r) {
    const req=r.request(),u=new URL(req.url()), p=u.pathname
    if(u.origin===origin && p.startsWith('/api/')){
      traffic.push(req.method()+' '+p)
      const json=(data,status=200)=>r.fulfill({status,json:data})
      if (req.method()!=='GET') return json({detail:'Fixture rejects mutations'},405)
      switch(p){
        case '/api/chats': return json([chat])
        case '/api/chats/chat-b': return json({...chat,messages})
        case '/api/teams': return json([team])
        case '/api/teams/qa': return json(team)
      }
    }
    return base.route(r)
  }
  return {...base,route,traffic}
}
async function pointerAt(page,launcher) {
  const b = await launcher.boundingBox()
  return [b.x+b.width/2,b.y+b.height/2]
}
async function trace(page) {
  await page.evaluate(()=>{
    window.bCleanup?.()
    window.bRecords=[]
    const controller=new AbortController()
    function record(event) {
      const x=document.querySelector('.chat-popup'),l=document.querySelector('.chat-launcher')
      if(!x)return
      const c=getComputedStyle(x),b=x.getBoundingClientRect()
      const cx=b.left+b.width*.53,cy=b.top+b.height*.38
      const hit=document.elementFromPoint(cx,cy)
      const opacityAnimation=x.getAnimations().find(a=>a.transitionProperty==='opacity')
      const keyframes=opacityAnimation?.effect.getKeyframes()
      window.bRecords.push({t:+performance.now().toFixed(1),event,open:x.dataset.open,
        o:+Number(c.opacity).toFixed(4),s:c.scale,inert:x.inert,hidden:x.getAttribute('aria-hidden'),
        v:c.visibility,pe:c.pointerEvents,hit:x.contains(hit),
        opacityEndpoints:keyframes?.map(k=>+Number(k.opacity).toFixed(4))??null,
        f:document.activeElement===l?'launcher':document.activeElement===x.querySelector('textarea')?'composer':document.activeElement.tagName})
    }
    window.bSample=record
    for(const ev of ['click','keydown','keyup']) addEventListener(ev,e=>{
      if (e.target.closest?.('.chat-launcher') || e.key==='Escape') record(ev+(e.code?' '+e.code:''))
    },{capture:true,signal:controller.signal})
    let n=0,scheduled=requestAnimationFrame(tick)
    function tick(){record('frame');if(++n<120)scheduled=requestAnimationFrame(tick)}
    window.bCleanup=()=>{controller.abort();cancelAnimationFrame(scheduled)}
  })
}
const snapshot = (page) => page.evaluate(()=>{
  const panel=document.querySelector('[data-chat-widget] > section')
  const trans=panel.querySelector('[data-conversation-transcript]')
  const ta=panel.querySelector('textarea')
  const c=getComputedStyle(panel),r=panel.getBoundingClientRect()
  return {width:innerWidth,pointer:matchMedia('(pointer: coarse)').matches?'coarse':'fine',
    reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,theme:document.documentElement.dataset.theme,
    font:getComputedStyle(ta).fontSize, samePanel:panel===window.samePanel,
    sameTranscript:trans===window.sameTranscript, sameComposer:ta===window.sameComposer,
    focus:document.activeElement===ta?'composer':document.activeElement.closest?.('.chat-launcher')?'launcher':document.activeElement.tagName,
    draft:ta.value,scroll:trans.scrollTop,scrollMax:trans.scrollHeight-trans.clientHeight,dataOpen:panel.dataset.open??null,
    menus:document.querySelectorAll('[role=menu]').length,dialogCount:document.querySelectorAll('.chat-popup').length,
    sectionCount:document.querySelectorAll('[data-chat-widget] > section').length,
    docked:!!panel.closest('#chats-page'),transition:c.transitionProperty, duration:c.transitionDuration,animation:c.animationName,
    scale:c.scale,origin:c.transformOrigin,box:[r.x,r.y,r.width,r.height].map(Math.round)}
})
async function waitStable(page,open) {
  await page.waitForFunction(w=>{
    const el=document.querySelector('.chat-popup')
    return el?.dataset.open===String(w)&&getComputedStyle(el).opacity===String(+w)
      && (w||getComputedStyle(el).visibility==='hidden')
  },open)
}
async function reversal(page,launcher,kind,ms) {
  await waitStable(page,true)
  await trace(page)
  const [x,y]=await pointerAt(page,launcher)
  if(kind==='mouse'){
    await page.mouse.click(x,y);if(ms)await wait(ms);await page.mouse.click(x,y)
  } else {
    await page.keyboard.press('Escape')
    if(ms)await wait(ms)
    if (kind==='touch') await page.touchscreen.tap(x,y)
    else await page.keyboard.press('Space')
  }
  await waitStable(page,true)
  const records=await page.evaluate(()=>window.bRecords)
  const closed=records.findIndex(r=>r.open==='false'&&r.event==='frame')
  const start=records.find((r,i)=>i>=closed&&r.event==='click'&&r.open==='false')
  const lastEvent=records.findIndex(r=>r===start)
  const first=records.find((r,i)=>i>lastEvent&&r.open==='true'&&r.event==='frame')
  const closeStart=records.find(r=>r.open==='true'&&(r.event==='keydown Escape'||r.event==='click'))
  const t0=closeStart?.t??records[0].t
  const relevant=records.filter(r=>r.t>=t0 && r.t<=((start??first??records.at(-1)).t+90))
  return {kind,insertedDelay:ms,actualDelay:start?+(start.t-t0).toFixed(1):null,
    beforeReopen:start??null,firstOpen:first??null,closedFrame:records[closed]??null,
    frames:relevant.map(({t,...r})=>({ms:+(t-t0).toFixed(1),...r}))}
}
async function frame(page,name,closed,targetTime,clip) {
  const info=await page.evaluate(async ({closed,targetTime})=>{
    const e=document.querySelector('.chat-popup')
    if(targetTime) document.querySelector('.chat-launcher').click()
    let relevant=[]
    for(let i=0;i<8;i++){
      getComputedStyle(e).opacity
      relevant=e.getAnimations().filter(a=>['opacity','scale','visibility'].includes(a.transitionProperty))
      const effect=relevant.find(a=>a.transitionProperty==='opacity')?.effect
      if(!targetTime||(effect&&Number(effect.getKeyframes().at(-1).opacity)===Number(!closed))) break
      if(i===7)throw Error('Verification capture missed the target transition: '+JSON.stringify({state:e.dataset.open,opacity:getComputedStyle(e).opacity}))
      await new Promise(requestAnimationFrame)
    }
    for(const a of relevant) {
      a.pause()
      a.currentTime=targetTime
    }
    return {role:e.getAttribute('role'),closed,targetTime,opacity:+getComputedStyle(e).opacity,scale:getComputedStyle(e).scale,
      animations:relevant.map(a=>[a.transitionProperty,a.effect.getComputedTiming().duration])}
  },{closed,targetTime})
  await page.screenshot({path:path.join(out,name),clip,animations:'allow'})
  return info
}
async function main() {
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,
    downloadsPath:out,tracesDir:out,args:['--disable-background-networking','--no-first-run','--force-device-scale-factor=1']})
  const result={browser:browser.version(),origin,configurations:[]}
  try {
    for(const conf of [
      {width:1440,height:900,lang:'en',theme:'dark',font:14,hasTouch:false,reduce:false},
      {width:599,height:760,lang:'ru',theme:'light',font:21,hasTouch:true,reduce:true}
    ]){
      const f=fixture(conf.lang,conf.theme,conf.font),errors=[]
      const ctx=await browser.newContext({viewport:{width:conf.width,height:conf.height},hasTouch:conf.hasTouch,
         locale:conf.lang,colorScheme:conf.theme,reducedMotion:conf.reduce?'reduce':'no-preference',serviceWorkers:'block'})
      await ctx.addInitScript(({root,id})=>{
        localStorage.setItem('voxarium_studio.project.v1:'+JSON.stringify([root,'voxarium_studio.chat.state']),
          JSON.stringify({open:false,view:'chat',chatId:id,memberId:'writer'}))
      },{root:ROOT,id:chat.id})
      const page=await ctx.newPage()
      page.on('pageerror',e=>errors.push(e.message))
      await page.route('**/*',f.route)
      await page.routeWebSocket('**/*',()=>{})
      page.setDefaultTimeout(6500)
      await page.goto(origin+'/explorer')
      await page.waitForFunction(l=>document.documentElement.lang===l,conf.lang)
      const launcher=page.locator('.chat-launcher')
      const composer=page.locator(input)
      await launcher.click()
      await waitStable(page,true)
      await page.getByText('Fixture message 43',{exact:false}).first().waitFor()
      await composer.fill(draft)
      await page.evaluate(()=>{
        window.samePanel=document.querySelector('[data-chat-widget] > section')
        window.sameTranscript=samePanel.querySelector('[data-conversation-transcript]')
        window.sameComposer=samePanel.querySelector('textarea')
        sameTranscript.scrollTop=217
      })
      await wait(100)
      const info={conf,initial:await snapshot(page),reversals:[]}
      assert.ok(info.initial.scrollMax>1000)
      assert.equal(info.initial.scroll,217)
      // Input dispatch adds overhead: record the observed interval, not only the timer.
      for(const [kind,ms] of conf.hasTouch?[['touch',15],['keyboard',80],['keyboard',110]]:[['mouse',0],['keyboard',15],['mouse',80]]){
        const rev=await reversal(page,launcher,kind,ms)
        info.reversals.push(rev)
        rev.restored=await snapshot(page)
      }
      // Instrument state after Escape, before the next input; separately try native Tab while closed.
      await trace(page)
      await page.keyboard.press('Escape')
      const hidden=await page.evaluate(()=>{
        window.bSample('check')
        return bRecords.at(-1)
      })
      const dialogCount=await page.getByRole('dialog').count()
      await page.keyboard.press('Tab')
      const tabOutside=await page.evaluate(()=>!samePanel.contains(document.activeElement))
      await waitStable(page,false)
      const afterFade=await page.evaluate(()=>{
        window.bSample('check')
        return bRecords.at(-1)
      })
      info.hidden={hidden,afterFade,dialogCount,tabOutside}
      await launcher.click()
      await waitStable(page,true)
      // Verify that changing the preferred motion on the open panel uses the new state without remount.
      await page.emulateMedia({reducedMotion:conf.reduce?'no-preference':'reduce'})
      await wait(235)
      info.preferenceChanged=await reversal(page,launcher,conf.hasTouch?'touch':'keyboard',25)
      info.afterPreference=await snapshot(page)
      if(conf.hasTouch){
        await page.setViewportSize({width:600,height:conf.height})
        await page.waitForFunction(()=>innerWidth===600 && document.querySelector('.chat-popup [data-vxs-tooltip].cursor-ew-resize')!==null)
        info.width600=await snapshot(page)
        await page.setViewportSize({width:599,height:conf.height})
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
        info.back599=await snapshot(page)
        await page.emulateMedia({reducedMotion:'reduce'})
      } else {
        await page.emulateMedia({reducedMotion:'no-preference'})
        await wait(240)
      }
      info.beforeDock=await snapshot(page)
      const openPage=page.locator('.chat-popup a[href="/chats"]')
      await openPage.click()
      await page.waitForURL('**/chats')
      await page.locator('#chats-page [data-chat-widget] > section').waitFor()
      info.docked=await snapshot(page)
      // Test both directions independently, with room left to scroll.
      await page.evaluate(()=>{sameTranscript.scrollTop=271})
      await wait(60)
      info.beforeUndock=await snapshot(page)
      await page.goBack({waitUntil:'commit'})
      await page.waitForURL('**/explorer')
      await waitStable(page,true)
      info.undocked=await snapshot(page)
      if(!conf.hasTouch){
        await page.emulateMedia({reducedMotion:'no-preference'})
        await page.evaluate(()=>document.fonts.ready)
        await wait(240)
        const b=await page.locator('.chat-popup').boundingBox()
        const clip={x:Math.max(0,Math.floor(b.x)-10),y:Math.max(0,Math.floor(b.y)-10),
          width:Math.ceil(b.width)+20,height:Math.ceil(b.height)+20}
        info.images=[]
        info.images.push(await frame(page,'B-1-open.png',false,0,clip))
        // Separate staged crop: trigger the real transition and pause it just for the picture.
        info.images.push(await frame(page,'B-2-closing-40ms.png',true,40,clip))
        info.images.push(await frame(page,'B-3-reopened-28ms.png',false,28,clip))
      }
      info.traffic=f.traffic.filter(p=>p.includes('/api/chats'))
      info.nonGet=f.traffic.filter(p=>!p.startsWith('GET '))
      info.unexpected=f.unexpected;info.refused=f.refused;info.errors=errors
      result.configurations.push(info)
      fs.writeFileSync(path.join(out,'B-measurements.json'),JSON.stringify(result,null,2)+'\n')
      await ctx.close()
    }
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
