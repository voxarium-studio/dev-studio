'use strict'
// VS-244 C1 only. Real current DesktopShell, synthetic IPC, no backend.
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const {createHash} = require('node:crypto')
const assert = require('node:assert/strict')
const { setTimeout: sleep } = require('node:timers/promises')
if (process.argv.length !== 4) throw Error('From repo root: node C1-recheck.cjs <static> <scratch-output>')
const root=process.cwd(), assets=path.resolve(process.argv[2]), out=path.resolve(process.argv[3])
if(out===assets||out.startsWith(assets+path.sep)) throw Error('Use a separate output directory')
const legacy=path.resolve(__dirname,'C-D-replay.cjs')
const predecessor=fs.existsSync(legacy)?legacy:path.join(root,'docs/verification/material3-expressive-evidence/C-D-replay.cjs')
const fixture = new Module(predecessor,module)
fixture.filename=predecessor
const prefix=fs.readFileSync(predecessor,'utf8').split('function install(el)')[0]
fixture._compile(prefix+'\nmodule.exports={setup,chromium,args,chrome};',predecessor)
const {setup,chromium,args,chrome}=fixture.exports
const sha=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const selector='main .vxs-btn--shape-press'
async function state(page) {
 return page.evaluate(sel=>{
   const opener=document.querySelector(sel),dialog=document.querySelector('[role=dialog]')
   const active=document.activeElement
   return {pending:opener.getAttribute('aria-disabled')==='true',dialogs:+!!dialog,
     focus:active===opener?'opener':dialog?.contains(active)?'dialog:'+active.textContent.trim():active.tagName,
     alert:document.querySelector('main [role=alert]')?.textContent.trim()??null,
     calls:window.c1Calls.map(({open,t,released,result})=>({open,t,released,result})),
     inputs:window.c1Keys.slice()}
 },selector)
}
async function doPair(page, beforeCount) {
 await page.keyboard.press('Enter')
 await page.waitForFunction(n=>window.c1Calls.length===n+1,beforeCount)
 await sleep(45)
 // No programmatic refocus between presses; both come from the actual keyboard target.
 await page.keyboard.press('Enter')
 await page.waitForTimeout(30)
 return state(page)
}
async function run(browser, v) {
 const ctx=await browser.newContext({...v.context,locale:v.lang==='ru'?'ru-RU':'en-US',colorScheme:v.theme,serviceWorkers:'block'})
 try {
   const {page,io,errors}=await setup(ctx,v,'shell')
   page.setDefaultTimeout(5500)
   const btn=page.locator(selector)
   await btn.waitFor()
   // Existing fixture supplies bootstrap and intercepted assets. Only the two IPC results are gated here.
   await page.evaluate(sel=>{
     window.c1Calls=[];window.c1Keys=[]
     document.addEventListener('keydown',e=>{
       if (e.key==='Enter') window.c1Keys.push({t:+performance.now().toFixed(1),trusted:e.isTrusted,opener:e.target.matches(sel)})
     },true)
     window.voxariumTabs.setMenuOpen=opts=>{
       const record={open:opts.open,t:+performance.now().toFixed(1),released:null,result:null}
       window.c1Calls.push(record)
       return new Promise((resolve,reject)=>{
         record.finish=ok=>{
           record.released=+performance.now().toFixed(1)
           record.result=ok?'success':'rejected'
           if(ok) resolve(); else reject(Error('Fixture: first Open project rejected'))
         }
         if(!opts.open) record.finish(true)
       })
     }
   },selector)
   await btn.focus()
   const initial=await state(page)
   const beforeFault=await doPair(page,0)
   // Keep first request pending for at least 550 ms; finish explicitly, not by timing the assertions.
   await page.waitForFunction(()=>performance.now()-window.c1Calls[0].t>=550)
   await page.evaluate(()=>window.c1Calls[0].finish(false))
   await page.waitForFunction(sel=>document.querySelector(sel).getAttribute('aria-disabled')!=='true' &&
     document.querySelector('main [role=alert]')?.textContent.includes('Fixture: first Open project rejected'),selector)
   const failed=await state(page)
   // Retry straight from the post-failure focus, no locator.focus() here.
   const beforeSuccess=await doPair(page,failed.calls.length)
   await page.waitForFunction(n=>performance.now()-window.c1Calls[n].t>=550,failed.calls.length)
   await page.evaluate(n=>window.c1Calls[n].finish(true),failed.calls.length)
   const dialog=page.getByRole('dialog')
   await dialog.waitFor()
   await page.waitForFunction(()=>document.querySelector('[role=dialog]')?.contains(document.activeElement))
   const opened=await state(page)
   await page.keyboard.press(v.closeKey)
   await dialog.waitFor({state:'hidden'})
   await page.waitForFunction(sel=>document.activeElement===document.querySelector(sel),selector)
   const closed=await state(page)
   const delays=[beforeFault,beforeSuccess].map(({inputs})=>+(inputs.at(-1).t-inputs.at(-2).t).toFixed(1))
   const checks={
      twoTrustedEntersBothAttempts:beforeSuccess.inputs.length===4 && beforeSuccess.inputs.every(k=>k.trusted&&k.opener),
      firstPairOneCall:beforeFault.calls.length===1 && beforeFault.calls[0].open && beforeFault.pending && !beforeFault.dialogs,
      failureAndFocus:failed.calls.length===1 && !failed.pending && !failed.dialogs && failed.focus==='opener' && !!failed.alert,
      retryPairOneCall:beforeSuccess.calls.length===2 && beforeSuccess.calls[1].open && beforeSuccess.pending && !beforeSuccess.dialogs,
      dialogFocused:opened.calls.length===2 && opened.dialogs===1 && opened.focus.startsWith('dialog:'),
      closeRestoresOpener:closed.calls.map(x=>x.open).join(',')==='true,true,false' && !closed.dialogs && closed.focus==='opener',
      fixtureIsolation:errors.length===0 && io.unknown.length===0 && io.writes.length===0 && io.blocked.every(s=>s.startsWith('https://fonts.googleapis.com/'))
   }
   return {variant:v,delays,checks,initial,beforeFault,failed,beforeSuccess,opened,closed,errors,
     unmapped:io.unknown,blockedExternal:io.blocked,restWrites:io.writes}
 } finally {await ctx.close()}
}
;(async()=>{
 const data={build:{head:JSON.parse(fs.readFileSync(path.join(assets,'studio-version.json'),'utf8')).version,
   staticIndexSHA256:sha(path.join(assets,'index.html')),
   sourceSHA256:Object.fromEntries(['frontend/src/DesktopShell.vue','frontend/src/desktop/tabs.ts'].map(f=>[f,sha(f)]))},
   cases:[],harnessErrors:[]}
 const browser=await chromium.launch({executablePath:chrome,headless:true,args})
 try{
  data.build.chromium=browser.version()
  for(const v of [
   {lang:'en',theme:'dark',closeKey:'Escape', context:{viewport:{width:1440,height:900}}},
   {lang:'ru',theme:'light',closeKey:'Enter',context:{viewport:{width:599,height:760},hasTouch:true,reducedMotion:'reduce'}}
  ]){
   try { data.cases.push(await run(browser,v)); }
   catch(e) { data.harnessErrors.push({variant:v,error:String(e)}); }
  }
 } finally {
   await browser.close()
   fs.writeFileSync(path.join(out,'C1-recheck.json'),JSON.stringify(data,null,2)+'\n')
 }
 console.log(JSON.stringify({checks:data.cases.map(c=>({lang:c.variant.lang,delays:c.delays,checks:c.checks})),harnessErrors:data.harnessErrors}))
 assert.ok(!data.harnessErrors.length&&data.cases.length===2&&data.cases.every(c=>Object.values(c.checks).every(Boolean)),'C1 mismatch; see measurements')
})().catch(e=>{console.error(e);process.exitCode=1})
