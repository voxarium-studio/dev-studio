'use strict';
// VS-241, spec ?6.1/?7. Open a built SPA in Chromium, never a live Studio.
// Usage: node replay.cjs <static-dir> <evidence-dir> [--baseline]
// PLAYWRIGHT_MODULE: playwright-core package or absolute path. CHROME_BIN: optional installed browser.
const path = require('node:path'), fs = require('node:fs'), assert = require('node:assert/strict');
if (!process.argv[2] || !process.argv[3]) throw new Error('Expected a built static directory and a distinct output directory');
const staticRoot = path.resolve(process.argv[2]), output = path.resolve(process.argv[3]);
if (staticRoot === output || output.startsWith(staticRoot + path.sep)) throw new Error('Write evidence outside the SPA build');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const version = JSON.parse(fs.readFileSync(path.join(staticRoot, 'studio-version.json'), 'utf8')).version;
const origin = 'https://studio-fixture.invalid', after = !process.argv.includes('--baseline');
const errors = [], samples = [], missing = new Set();
fs.mkdirSync(output, { recursive: true });

const stamp = '2026-11-24T10:34:00Z';
const ROOT = 'D:/Synthetic/Studio-QA';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.png': 'image/png' };
const files = {
  '': [['Assets', true], ['Reference', true], ['release-notes.txt', false], ['very-long-synthetic-filename-for-explorer-overflow.txt', false]],
  'Assets': [['Props', true], ['level-guide.txt', false], ['materials.txt', false]],
  'Assets/Props': [['lantern.txt', false]],
  'Reference': [['palettes.txt', false]],
};
const longFixture = '# Synthetic operations handbook with a deliberately long title\n\nAlpha Bravo Charlie Delta Echo.\n\nSelect a phrase to edit its formatting or insert a link.\n\n## Review checklist\n\n- [ ] Verify labels\n- [x] Review spacing\n\n## Next steps\n\nSee [[Planning]] for context.\n\n' + Array.from({length:18}, (_, i) => 'Section example ' + (i + 1) + ': synthetic filler to exercise editor scrolling.').join('\n\n') + '\n';
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));

function mock(locale, theme, textSize) {
  const requests = [], unexpected = [], refused = [];
  const config = {
    version:1, language:locale, project_name:'Synthetic Studio QA', project_code:'QA',
    explorer:{show_data_dir:false, show_hidden:false}, docs:{font_size:null,line_height:null}, sync:{enabled:false,url:'',space:''},
    theme:{ mode:theme, accent:theme==='dark'?'#a394e8':'#007d6b', text_size:textSize, mono_font:'system', sidebar:'labels', canvas_grid:'dots',node_tint:16,status_palette:'default',custom_tokens:{} },
    teams:{enabled:true}, vcs:{backend:'none',settings:{}}, plugins:{}, concurrency:{}, updates:{enabled:false,check_interval_minutes:60}
  };
  const documents = new Map([
    ['Notes/Handbook.md',{title:'Synthetic operations handbook with a deliberately long title',content:longFixture}],
    ['Notes/Planning.md',{title:'Planning',content:'# Planning\n\nSynthetic milestone and safety notes.\n'}],
    ['Reference.md',{title:'Reference',content:'# Reference\n\nPlaceholder for the QA fixture.\n'}]
  ].map(([name,doc])=>[name,{ path:name, updated_at:stamp, size_bytes:Buffer.byteLength(doc.content), links:[], backlinks:[], ...doc }]));
  const detail = documents.get('Notes/Handbook.md');
  detail.links.push({target:'Planning', path:'Notes/Planning.md', label:null, resolved:true});
  detail.backlinks.push({title:'Planning',path:'Notes/Planning.md',contexts:['See the synthetic handbook.']});
  const list = () => [...documents.values()].map(({path,title,size_bytes,updated_at})=>({path,title,size_bytes,updated_at}));
  const emptyGet = new Set(['/plugins','/plugins/pages','/plugins/grammars','/project/recent','/search/providers','/chats','/teams','/docs/folders','/settings/api-backends']);
  async function route(r) {
    const url = new URL(r.request().url()), uri = decodeURIComponent(url.pathname), m = r.request().method();
    if (url.origin !== origin) { refused.push(url.origin); return r.abort(); }
    const json = (data,status=200) => r.fulfill({status,json:data});
    if (uri.startsWith('/api/')) {
      const key=uri.slice(4), q=url.searchParams, body=r.request().postDataJSON();
      requests.push({method:m,path:key,query:Object.fromEntries(q),body});
      if (m==='GET' && emptyGet.has(key)) return json([]);
      if (m==='GET') switch(key) {
        case '/teams/member-options': return json({agent_backends:{},permission_modes:[],effort_levels:[],common_tools:[],suggested_models:[],studio_tool_prefix:'studio'});
        case '/remote/servers': return json({items:[]});
        case '/ai-access/registrations': return json({registrations:[]});
        case '/project':
          return json({root:ROOT, name:config.project_name, data_dir:ROOT+'/.voxarium_studio', is_git_repo:false,vcs:null,auth_required:false,version:{version,display:version,dirty:true},config,concurrency_limits:{},counts:{plugins:0,node_types:0,pipelines:0}});
        case '/project/task-counts': return json({in_progress:0,needs_review:0});
        case '/status': return json({database:true,event_seq:0,ws_clients:1,jobs:[],agent_backends:{},vcs_backends:{}});
        case '/updates': return json({enabled:false,status:'disabled',state:'disabled',current:null,latest:null,update_available:false});
        case '/sync': return json({...config.sync,has_token:false,insecure:false,state:'disabled',message:null,user:null,peers:[]});
        case '/vcs': return json({active:null,configured:'none',backends:[],branch:null,revision:null});
        case '/vcs/status': return json({backend:null,root:ROOT,branch:null,revision:null,clean:true,changes:[]});
        case '/explorer/tree': {
          const dir = q.get('path') || '';
          const node = d => ({path:d, name:d.split('/').at(-1),entries:(files[d] || []).map(([name,is_dir])=>({
            name,path:d?d+'/'+name:name,is_dir,size:is_dir?0:72,modified:stamp,kind:is_dir?'directory':'text',has_children:is_dir
          })),children:{}});
          const result = node(dir);
          for(const f of result.entries.filter(x=>x.is_dir)) result.children[f.path.slice((dir && dir.length+1)||0)] = node(f.path);
          return json(result);
        }
        case '/explorer/file': {
          const file = q.get('path');
          const data = 'Synthetic preview: '+file+'\n\nNo real project files or services are used.\n';
          if(file==='Assets/level-guide.txt') await delay(600);
          return json({kind:'text',path:file,size:Buffer.byteLength(data),modified:stamp,mime:'text/plain',text:data,data_url:null,truncated:false,message:null,encoding:'utf-8',hex:null,previewer:null});
        }
        case '/docs': return json(list());
        case '/docs/search': return json(list().filter(d=>d.title.toLowerCase().includes((q.get('q') || '').toLowerCase())).map(d=>({...d,title_match:true,matches:[{line:1,text:d.title}],match_count:1})));
        case '/docs/graph': return json({nodes:list().map(d=>({path:d.path,title:d.title,in_degree:0,out_degree:0})),edges:[]});
        default:
          if(key.startsWith('/docs/') && documents.has(key.slice(6))) return json(documents.get(key.slice(6)));
      }
      unexpected.push(m+' '+key);
      return json({detail:'Unmocked API route'},501);
    }
    if(uri==='/healthz') return json({service:'voxarium_studio',status:'ok',version});
    const asset = path.resolve(staticRoot, '.' + uri);
    if(asset.startsWith(staticRoot+path.sep) && fs.existsSync(asset) && fs.statSync(asset).isFile())
      return r.fulfill({path:asset,contentType:MIME[path.extname(asset)]||'application/octet-stream'});
    if(r.request().isNavigationRequest() && !uri.startsWith('/assets/'))
      return r.fulfill({path:path.join(staticRoot,'index.html'),contentType:MIME['.html']});
    unexpected.push('ASSET '+uri);
    return r.fulfill({status:404});
  }
  return {requests, unexpected, refused, route};
}

async function evidence(page, name) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({path: path.join(output, name + '.png'), animations:'disabled', timeout:7000})
}
async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || undefined, headless:true, args:['--disable-background-networking']})
  try {
    for (const [width,height,locale,mode,textSize,route] of [
      [1440,900,'en','dark',14,'/settings'],
      [1024,768,'en','light',14,'/documents/graph'],
      [360,740,'ru','light',18,'/explorer'],
      [320,500,'ru','dark',22,'/explorer'],
      [600,720,'ru','light',18,'/documents'],
      [760,720,'ru','light',18,'/documents/graph'],
    ]) {
      const ctx = await browser.newContext({locale:locale==='ru'?'ru-RU':'en-US', colorScheme:mode, viewport:{width,height}, serviceWorkers:'block', reducedMotion:'reduce'})
      const api = mock(locale,mode,textSize)
      try {
        const page = await ctx.newPage()
        page.setDefaultTimeout(4300)
        page.on('pageerror', e=>errors.push([width,e.message]))
        await page.route('**/*', api.route)
        await page.routeWebSocket('**/*', ()=>{})
        await page.goto(origin + route)
        await page.locator('.studio-shell .vxs-main').waitFor()
        await page.waitForFunction(lang=>document.documentElement.lang===lang,locale)
        const id = [width,mode,route.slice(1).replace('/','-')].join('-')
        if(route==='/settings') await page.locator('main h2').first().waitFor()
        if(route==='/explorer') await page.getByText('release-notes.txt',{exact:true}).first().waitFor()
        await evidence(page,id)
        const read = () => page.evaluate(()=>{
          const rect = el=>!el?null:Math.round(el.getBoundingClientRect().width)
          const span = document.body.appendChild(document.createElement('span'))
          const c = document.createElement('canvas').getContext('2d',{willReadFrequently:true})
          function rgba(css) {c.clearRect(0,0,1,1); c.fillStyle=css;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3)}
          function color(prop){span.style.color='var(--'+prop+')';return rgba(getComputedStyle(span).color)}
          function lum([r,g,b]){return [r,g,b].map(n=>n/255).map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0)}
          function ratio(f,b){const a=lum(f),c=lum(b);return +((Math.max(a,c)+.05)/(Math.min(a,c)+.05)).toFixed(3)}
          function alias(prop){return getComputedStyle(document.documentElement).getPropertyValue('--'+prop).trim()}
          const surface=color('vxs-bg-surface'),high=color('vxs-bg-elevated'),selected=color('vxs-bg-active')
          const fg=color('vxs-text-faint')
          const statuses=Object.fromEntries(['success','warning','danger','info'].map(k=>{span.style.removeProperty('color');span.className='text-'+k;return [k,ratio(rgba(getComputedStyle(span).color),selected)]}))
          const data={surface,high,md:color('md-sys-color-surface-container'),faintOnSelected:ratio(fg,selected),statusOnSelected:statuses,
            primary:color('vxs-control-primary'),drawerTrigger:document.querySelector('button[aria-haspopup=dialog][aria-controls]')?.textContent?.trim(),
            workspace:rect(document.querySelector('.vxs-main')),viewport:innerWidth,mainTitle:document.querySelector('.vxs-main h1')?.textContent?.trim(),
            body:getComputedStyle(document.body).fontSize,caption:alias('vxs-text-small'),
            overflow:[document.documentElement.scrollWidth,document.documentElement.clientWidth],
            routesReady:!!document.querySelector('.vxs-main .vxs-page-surface > *')}
          span.remove();return data
        })
        const observed=await read()
        assert.equal(observed.routesReady,true)
        samples.push(observed); observed.id=id
        if(after) {
          assert.notDeepEqual(observed.high,observed.surface)
          assert.deepEqual(observed.md,observed.surface)
          assert.ok(observed.faintOnSelected>=4.5,JSON.stringify(observed))
          assert.ok(Math.min(...Object.values(observed.statusOnSelected))>=4.5,JSON.stringify(observed))
          if(observed.overflow[0]!==observed.overflow[1]){
            const off=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&e.getBoundingClientRect().width>0).slice(0,18).map(e=>[e.tagName,e.className?.toString().slice(0,130),Math.round(e.getBoundingClientRect().right),e.textContent?.trim().slice(0,18)]))
            throw new Error('Overflow '+JSON.stringify({observed,off}))
          }
        }
        if(after && width<600){
          const launchers=page.locator('#studio-global-actions button')
          const launch=page.locator('#studio-global-actions .chat-launcher')
          const menu=page.locator('.drawer-trigger')
          const bounds=await Promise.all([menu,...await launchers.all(),page.locator('.vxs-main')].map(l=>l.boundingBox()))
          const [trigger,task,chat,workspace]=bounds
          assert.equal(bounds.length,4)
          for(const b of [trigger,task,chat]){assert.ok(b.height>=48&&b.width>=48&&b.y+b.height<=workspace.y+1,JSON.stringify(bounds));assert.ok(b.x>=0&&b.x+b.width<=width)}
          assert.ok(trigger.x+trigger.width<=task.x+1)
          await launch.focus();await page.keyboard.press('Enter')
          const popup=page.locator('[data-chat-widget] [role=dialog]')
          await popup.waitFor();const panel=await popup.boundingBox()
          assert.ok(panel.y>=workspace.y&&panel.y+panel.height<=workspace.y+workspace.height+1&&panel.width>width*0.8&&panel.height>height*0.5,JSON.stringify({bounds,panel}))
          assert.ok(await popup.evaluate(el=>el.contains(document.activeElement)))
          await page.keyboard.press('Escape')
          await popup.waitFor({state:'hidden'})
          assert.ok(await launch.evaluate(el=>document.activeElement===el))
          observed.globalActions={bounds,panel,escapeRestored:true}
        }
        if(after && width===360){
          const opener=page.locator('.drawer-trigger')
          await opener.focus();await page.keyboard.press('Enter')
          const drawer=page.locator('dialog:modal')
          await drawer.waitFor()
          const links=drawer.getByRole('link')
          assert.ok(await links.count()>=16)
          await evidence(page,'360-light-drawer')
          await page.keyboard.press('Escape');await drawer.waitFor({state:'hidden'});assert.equal(await opener.evaluate(e=>e===document.activeElement),true)
          await opener.click();await drawer.locator('a[href="/documents/graph"]').click()
          await page.waitForURL('**/documents/graph')
          assert.equal(await drawer.count(),0)
          const match=await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);assert.ok(match)
          await evidence(page,'360-light-destination')
        }
        if(after && width===1440){
          await page.emulateMedia({contrast:'more', reducedMotion:'reduce'})
          const highContrast=await read();assert.ok(highContrast.faintOnSelected>=7)
          const spinner=await page.evaluate(()=>{const el=document.body.appendChild(document.createElement('span'));el.className='animate-spin';const anim=getComputedStyle(el).animationName;el.remove();return anim})
          assert.equal(spinner,'none')
          await page.emulateMedia({forcedColors:'active', contrast:'no-preference',reducedMotion:'reduce'})
          const fc=await page.evaluate(()=>{const link=document.querySelector('a.nav-link-active');const mark=document.querySelector('.rail-mark');return {forced:matchMedia('(forced-colors: active)').matches,border:getComputedStyle(mark||link,mark?null:'::before').borderInlineStartStyle}})
          assert.ok(fc.forced&&fc.border==='solid',JSON.stringify(fc))
          observed.preferences={faintHigh:highContrast.faintOnSelected,spinner,forced:fc}
          await page.emulateMedia({forcedColors:'none',contrast:'no-preference',reducedMotion:'reduce'})
          await page.setViewportSize({width:599,height});await page.locator('.drawer-trigger').waitFor()
          await page.locator('.drawer-trigger').click();await page.locator('dialog:modal').waitFor()
          await page.setViewportSize({width:600,height});await page.locator('nav.vxs-rail:visible').waitFor();assert.equal(await page.locator('dialog:modal').count(),0)
          assert.ok(await page.locator('.studio-shell a[href="/explorer"]').isVisible())
        }
        if(after && width===760){
          const toggle=page.locator('.doc-graph-actions button[aria-expanded]')
          await toggle.waitFor()
          assert.ok(await page.locator('.doc-graph').evaluate(el=>el.clientWidth<600))
          await toggle.click()
          assert.ok(await page.locator('.doc-graph-options').isVisible())
          await page.setViewportSize({width:1000,height})
          await toggle.waitFor({state:'detached'})
          assert.ok(await page.locator('.doc-graph-options').isVisible())
        }
      } finally { for (const op of api.unexpected) missing.add(op);await ctx.close() }
    }
    assert.equal(errors.length,0,JSON.stringify(errors))
    assert.equal(missing.size,0,JSON.stringify([...missing]))
  } finally {
    fs.writeFileSync(path.join(output,'observed.json'),JSON.stringify({samples,errors,unmocked:[...missing]},null,2))
    console.log(JSON.stringify({samples,errors,unmocked:[...missing]}))
    await browser.close()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
