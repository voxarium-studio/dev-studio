// VS-245. Node 24+ and installed Chromium; no server, npm packages, or network.
// Run from the repository root: node check.mjs [build-before] [build-after] [output-directory]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const repo = process.cwd()
const scratch = join(repo, '.voxarium_studio/temp/TASK-245/chromium')
mkdirSync(scratch, { recursive: true })
const [beforeArg, afterArg, outputArg] = process.argv.slice(2)
const phases = {
  before: resolve(beforeArg ?? join(scratch, '../build-before')),
  after: resolve(afterArg ?? join(scratch, '../build-after')),
}
const output = resolve(outputArg ?? scratch)
mkdirSync(output, { recursive: true })

const chrome = process.env.CHROME ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync)
assert(chrome, 'Set CHROME to the path of a Chromium browser')
const profile = mkdtempSync(join(scratch, 'profile-'))
const child = spawn(chrome, [
  '--headless', '--disable-gpu', '--remote-debugging-port=0', '--no-first-run',
  '--disable-background-networking', '--disable-component-update', '--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost', '--user-data-dir=' + profile,
  '--unsafely-treat-insecure-origin-as-secure=http://vs245.invalid',
  'about:blank',
], { windowsHide: true, stdio: 'ignore',
  env: { ...process.env, TMP: scratch, TEMP: scratch, TMPDIR: scratch } })

await using cleanup = { async [Symbol.asyncDispose]() { child.kill() } }
async function until(fn, message, ms = 8000) {
  const end = Date.now() + ms
  do {
    const value = await fn()
    if (value) return value
    await pause(40)
  } while (Date.now() < end)
  throw new Error(message)
}
const port = await until(() => {
  if (child.exitCode !== null) throw new Error('Browser exited: ' + child.exitCode)
  const file = join(profile, 'DevToolsActivePort')
  return existsSync(file) && Number(readFileSync(file, 'utf8').split('\n')[0])
}, 'DevToolsActivePort missing')
const list = await fetch('http://127.0.0.1:' + port + '/json/list').then(r => r.json())
const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
await using closeWs = { async [Symbol.asyncDispose]() { ws.close() } }
const subscriptions = new Map()
const pending = new Map()
let command = 0
ws.addEventListener('message', ({ data }) => {
  const msg = JSON.parse(data)
  if (msg.id) {
    const [resolve, reject] = pending.get(msg.id)
    pending.delete(msg.id)
    if (msg.error) reject(Error(msg.error.message + ': ' + (msg.error.data ?? '')))
    else resolve(msg.result)
  } else subscriptions.get(msg.method)?.(msg.params)
})
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++command
  pending.set(id, [resolve, reject])
  ws.send(JSON.stringify({ id, method, params }))
})
async function evaluate(expression) {
  const { result, exceptionDetails } = await cdp('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  })
  if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}
const call = (fn, ...args) => evaluate('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
const origin = 'http://vs245.invalid'
const binding = { project_id: 'fixture', epoch: 'vs245-epoch' }
const projectName = 'Voxarium Fixture'
const root = 'C:/fixture/project'
const mixedTitle = 'Allo — Форма'
const doc = {
  path: 'evidence.md', title: mixedTitle,
  content: '# ' + mixedTitle + '\n\nBody office — Русский.\n\n`const x = 1`\n',
  size: 91, updated_at: '2026-11-25T08:00:00Z',
}
let phase = 'before', locale = 'en', name = '', fixtureErrors = [], requests = [], runtimeErrors = []
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon' }
const graphifySource = readFileSync(join(repo, 'backend/plugins_builtin/graphify/frontend/SettingsPage.js'))
const sha = data => createHash('sha256').update(data).digest('hex')
let plate = ''
function fixture(url, method) {
  const path = url.pathname
  const scoped = path.startsWith('/api/projects/fixture/')
  const prefix = scoped ? '/api/projects/fixture' : '/api'
  if (!path.startsWith(prefix + '/')) return undefined
  const api = path.slice(prefix.length)
  const graphifyRoute = '/plugins/graphify/settings'
  const version = JSON.parse(readFileSync(join(phases[phase], 'studio-version.json'), 'utf8'))
  const payload = {
    '/project': { root, name: projectName, version, config: {
      language: locale, theme: { mode: 'dark', mono: 'system' }, docs: { font_size: 15, line_height: 1.5 },
    }, ...(scoped ? binding : {}) },
    '/settings': { language: locale, theme: { mode: 'dark', mono: 'system' }, docs: {} },
    '/sync': { state: 'disabled', peers: [] },
    '/remote': { state: 'unbound', backend_epoch: binding.epoch, binding_generation: 0 },
    '/status': { database: true, event_seq: 0, ws_clients: 0, jobs: [], agent_backends: {}, vcs_backends: {} },
    '/settings/api-backends': [],
    '/updates': {},
    '/project/task-counts': null,
    '/project/recent': [],
    '/plugins/pages': [{ id: 'graphify-settings', title: 'Graphify', icon: 'waypoints',
      plugin_id: 'graphify', route: graphifyRoute,
      component_url: prefix + '/plugins/graphify/assets/SettingsPage.js' }],
    '/plugins': [{ id: 'graphify', enabled: true, status: 'loaded' }],
    '/plugins/grammars': [],
    [graphifyRoute]: { id: 'graphify', settings: { documents: false } },
    '/chats': [],
    '/search/providers': [],
    '/teams/member-options': { backends: [], models: [], permissions: [] },
    '/teams': [],
    '/pipelines': [],
    '/automations': { path: '.voxarium_studio/automations.yaml', exists: true, error: null,
      automations: [], invalid: [], runs: [], actions: [] },
    '/docs': [{ path: doc.path, name: doc.path, title: doc.title, size: doc.size, updated_at: doc.updated_at }],
    '/docs/folders': [],
    '/docs/evidence.md': doc,
    '/docs/graph': { nodes: [], edges: [] },
    '/vcs/status': { backend: null, root, branch: null, revision: null, clean: true, changes: [] },
  }
  if (api === '/plugins/graphify/assets/SettingsPage.js' && method === 'GET') {
    return [200, mime['.js'], graphifySource]
  }
  if (api === '/plugins/graphify/actions/status' && method === 'POST') {
    return [200, 'application/json', JSON.stringify({ resolved: 'graphify', graph: null,
      launch_root: root, command: ['graphify', 'update', '.'], documents: false, indexer: { running: false } })]
  }
  if (method === 'GET' && Object.hasOwn(payload, api)) return [200, 'application/json', JSON.stringify(payload[api])]
  fixtureErrors.push(method + ' ' + path)
  return [404, 'application/json', '{"detail":"Unmocked fixture route"}']
}
subscriptions.set('Fetch.requestPaused', async ({ requestId, request, resourceType }) => {
  try {
    const url = new URL(request.url)
    if (url.origin !== origin) {
      requests.push({ blocked: true, type: resourceType, url: url.origin + url.pathname })
      await cdp('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
      return
    }
    const path = url.pathname
    let response = fixture(url, request.method)
    if (path === '/__evidence') response = [200, mime['.html'], plate]
    if (!response) {
      const file = resolve(phases[phase], path.slice(1))
      if (path === '/favicon.ico' && !existsSync(file)) response = [204, mime['.ico'], '']
      else if (/^\/(?:assets|fonts)\//.test(path) || mime[extname(path)] && existsSync(file)) {
        assert(file.startsWith(phases[phase] + (process.platform === 'win32' ? '\\' : '/')))
        response = existsSync(file)
          ? [200, mime[extname(path)] ?? 'application/octet-stream', readFileSync(file)]
          : [404, 'text/plain', 'Missing static asset']
      } else response = [200, mime['.html'], readFileSync(join(phases[phase], 'index.html'))]
    }
    const [responseCode, type, body] = response
    if (resourceType === 'Font' || path.startsWith('/api/')) requests.push({
      method: request.method, url: path, type: resourceType, status: responseCode,
      ...(resourceType === 'Font' ? { sha256: sha(body) } : {}),
    })
    await cdp('Fetch.fulfillRequest', {
      requestId, responseCode, responseHeaders: [
        { name: 'Content-Type', value: type }, { name: 'Cache-Control', value: 'no-store' },
      ], body: Buffer.from(body).toString('base64'),
    })
  } catch (error) {
    fixtureErrors.push(String(error))
    await cdp('Fetch.failRequest', { requestId, errorReason: 'Failed' }).catch(() => {})
  }
})
subscriptions.set('Runtime.exceptionThrown', ({ exceptionDetails }) => {
  runtimeErrors.push(exceptionDetails.exception?.description ?? exceptionDetails.text)
})
subscriptions.set('Runtime.consoleAPICalled', ({ type, args }) => {
  if (type === 'error') runtimeErrors.push(args.map(arg => arg.value ?? arg.description).join(' '))
})
await cdp('Page.enable')
await cdp('Runtime.enable')
await cdp('DOM.enable')
await cdp('CSS.enable')
await cdp('Network.enable')
await cdp('Network.setCacheDisabled', { cacheDisabled: true })
await cdp('Network.setBypassServiceWorker', { bypass: true })
await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
await cdp('Emulation.setDeviceMetricsOverride', {
  width: 1100, height: 850, deviceScaleFactor: 1, mobile: false,
})
await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })

function installFixtures(kind, language, identity, root, name) {
  try { localStorage.setItem('voxarium_studio.locale', language) } catch {}
  // Socket stays inert; fixtures exercise startup reads and rendering, not events.
  window.WebSocket = class extends EventTarget {
    static OPEN = 1
    readyState = 1
    constructor() { super(); queueMicrotask(() => this.onopen?.(new Event('open'))) }
    send() {}
    close() {}
  }
  if (kind === 'shell') {
    const state = { role: 'shell', tabs: [], window: { windowId: 'fixture', revision: 1, activeTabId: null } }
    window.voxariumTabs = {
      bootstrap: async () => state, getState: async () => state, onStateChange: () => () => {},
      recentProjects: async () => [{ name, root, exists: true }], pickerStatus: async () => ({ available: true }),
      setMenuOpen: async () => {}, setDragGeometry: async () => {},
    }
  } else if (kind === 'project' || kind === 'plugin') {
    window.voxariumTabs = { bootstrap: async () => ({
      role: 'project', binding: identity, tab: { project: { ...identity, name, root } },
    }) }
  }
}
const runs = [
  { name: 'project-en', kind: 'project', locale: 'en', path: '/p/fixture/automations',
    samples: { headline: 'h1.vxs-type-headline', title: 'h2.vxs-type-title',
      body: '.vxs-enter.text-muted', label: 'h2.vxs-type-title + button' } },
  { name: 'project-ru', kind: 'project', locale: 'ru', path: '/p/fixture/automations',
    samples: { headline: 'h1.vxs-type-headline', title: 'h2.vxs-type-title',
      body: '.vxs-enter.text-muted', label: 'h2.vxs-type-title + button' } },
  { name: 'shell-en', kind: 'shell', locale: 'en', path: '/',
    samples: { headline: '[role=dialog] h1', title: '[role=dialog] h2', label: '[role=dialog] header button' } },
  { name: 'shell-ru', kind: 'shell', locale: 'ru', path: '/',
    samples: { headline: '[role=dialog] h1', title: '[role=dialog] h2', label: '[role=dialog] header button' } },
  { name: 'plugin-en', kind: 'plugin', locale: 'en', path: '/p/fixture/plugins/graphify/settings',
    samples: { headline: 'h1.vxs-type-headline', title: 'h2.vxs-type-title',
      body: 'h1.vxs-type-headline + p', label: 'label.vxs-type-label' } },
  { name: 'plugin-ru', kind: 'plugin', locale: 'ru', path: '/p/fixture/plugins/graphify/settings',
    samples: { headline: 'h1.vxs-type-headline', title: 'h2.vxs-type-title',
      body: 'h1.vxs-type-headline + p', label: 'label.vxs-type-label' } },
  { name: 'documents-mixed', kind: 'editor', locale: 'ru', path: '/documents?path=evidence.md',
    samples: { title: 'h2.vxs-type-title.truncate', editorHeading: '.ProseMirror h1',
      editorBody: '.ProseMirror p:first-of-type', mono: '.ProseMirror code' } },
]
const round = n => Math.round(n * 1000) / 1000
async function sample(selector) {
  const { root } = await cdp('DOM.getDocument')
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector })
  assert(nodeId, 'Missing CDP selector: ' + selector)
  const { fonts } = await cdp('CSS.getPlatformFontsForNode', { nodeId })
  const info = await call(selector => {
    const node = document.querySelector(selector)
    const s = getComputedStyle(node)
    const range = document.createRange()
    range.selectNodeContents(node)
    const r = range.getBoundingClientRect()
    return { text: node.textContent.trim(), className: node.className, tag: node.tagName,
      family: s.fontFamily, weight: s.fontWeight, size: s.fontSize, lineHeight: s.lineHeight,
      tracking: s.letterSpacing, variation: s.fontVariationSettings, features: s.fontFeatureSettings,
      synthesis: s.fontSynthesis, width: r.width, height: r.height }
  }, selector)
  return { selector, ...info, width: round(info.width), height: round(info.height), fonts }
}
async function screenshot(clip) {
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true,
    captureBeyondViewport: true, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) })
  return Buffer.from(data, 'base64')
}
async function ready() {
  await evaluate('document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))')
}

async function actualCrop(selector, width, height) {
  const clip = await call((selector, width, height) => {
    const r = document.querySelector(selector).getBoundingClientRect()
    return { x: Math.min(innerWidth - width, Math.max(0, Math.floor(r.x) - 12)),
      y: Math.min(innerHeight - height, Math.max(0, Math.floor(r.y) - 8)), width, height }
  }, selector, width, height)
  return screenshot(clip)
}

// Exercise the shipped CSS class and alias, then explicitly override one axis/feature at
// a time. Compare the same SVG rectangle (metrics and PNG hash) without caption pixels.
async function renderVariants() {
  const ns = 'http://www.w3.org/2000/svg'
  await call(ns => {
    const svg = document.createElementNS(ns, 'svg')
    svg.id = 'glyph-probe'
    svg.setAttribute('width', '340')
    svg.setAttribute('height', '92')
    Object.assign(svg.style, { position: 'fixed', inset: '0 auto auto 0', zIndex: '999999', background: '#131313' })
    document.body.append(svg)
  }, ns)
  const result = {}
  const images = {}
  async function variant(key, text, properties = {}) {
    await call((ns, text, properties) => {
      const el = document.createElementNS(ns, 'text')
      el.setAttribute('id', 'glyph-probe-text')
      el.setAttribute('class', 'vxs-type-headline')
      el.setAttribute('x', '12')
      el.setAttribute('y', '70')
      el.setAttribute('fill', '#e2e2e2')
      el.style.fontSize = '64px'
      Object.assign(el.style, properties)
      el.textContent = text
      document.querySelector('#glyph-probe').replaceChildren(el)
    }, ns, text, properties)
    await ready()
    const read = await sample('#glyph-probe-text')
    const metrics = await call(() => {
      const el = document.querySelector('#glyph-probe-text')
      const { x, y, width, height } = el.getBBox()
      return { x, y, width, height, advance: el.getComputedTextLength() }
    })
    const png = await screenshot({ x: 0, y: 0, width: 340, height: 92 })
    result[key] = { ...read, svg: metrics, pngSha256: sha(png) }
    images[key] = png
  }
  const fontVariationSettings = value => '"ROND" ' + value
  await variant('alloShipped', 'Allo oG')
  await variant('alloExplicit100', 'Allo oG', { fontVariationSettings: fontVariationSettings(100) })
  await variant('alloExplicit0', 'Allo oG', { fontVariationSettings: fontVariationSettings(0) })
  await variant('alloWeight400', 'Allo oG', { fontWeight: '400' })

  const explicit = (cv, ss) => '"cv11" ' + cv + ', "ss03" ' + ss
  await variant('interCyrillicShipped', 'ааа')
  await variant('interCyrillicExplicit', 'ааа', { fontFeatureSettings: explicit(1, 1) })
  await variant('interCyrillicDefaultA', 'ааа', { fontFeatureSettings: explicit(0, 1) })

  // Chrome's normal title stack picks Allo for common punctuation if covered;
  // force the title Inter alias only in this isolated, labelled font probe.
  const fontFamily = '"Studio Inter Title"'
  await variant('interPunctuationShipped', 'а “а”,а', { fontFamily })
  await variant('interPunctuationExplicit', 'а “а”,а', { fontFamily, fontFeatureSettings: explicit(1, 1) })
  await variant('interPunctuationDefault', 'а “а”,а', { fontFamily, fontFeatureSettings: explicit(1, 0) })
  await call(() => document.querySelector('#glyph-probe').remove())
  const same = (a, b) => assert.equal(result[a].pngSha256, result[b].pngSha256, a + ' = ' + b)
  const different = (a, b) => assert.notEqual(result[a].pngSha256, result[b].pngSha256, a + ' != ' + b)
  same('alloShipped', 'alloExplicit100')
  different('alloShipped', 'alloExplicit0')
  different('alloShipped', 'alloWeight400')
  same('interCyrillicShipped', 'interCyrillicExplicit')
  different('interCyrillicShipped', 'interCyrillicDefaultA')
  same('interPunctuationShipped', 'interPunctuationExplicit')
  different('interPunctuationShipped', 'interPunctuationDefault')
  return { result, images }
}

// Styles and selected fonts for real routed UI.
const report = { browser: await cdp('Browser.getVersion'), builtinPluginSha256: sha(graphifySource), phases: {} }
const captures = {}
let glyphs
for (phase of Object.keys(phases)) {
  report.phases[phase] = {}
  captures[phase] = {}
  for (const run of runs) {
    ({ name, locale } = run)
    requests = []; fixtureErrors = []; runtimeErrors = []
    const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: '(' + installFixtures.toString() + ')(...' + JSON.stringify([run.kind, locale, binding, root, projectName]) + ')',
    })
    console.log(phase, name)
    await cdp('Page.navigate', { url: origin + run.path })
    try {
      if (run.kind === 'shell') {
        const open = '.desktop-shell__body button[aria-haspopup=dialog]'
        await until(() => call(s => !!document.querySelector(s), open), 'Shell did not mount')
        await call(s => document.querySelector(s).click(), open)
      }
      await until(() => call(selectors => selectors.every(s => {
        const node = document.querySelector(s)
        return !!node?.textContent.trim() && node.getBoundingClientRect().height > 0
      }), Object.values(run.samples)), 'Samples did not mount: ' + name)
      await ready()
      const samples = {}
      for (const [role, selector] of Object.entries(run.samples)) samples[role] = await sample(selector)
      if (name === 'project-ru') {
        // The task-board column renders StatusBadge inside its title role. This
        // isolated copy of that class structure guards against font inheritance.
        await call(() => {
          const heading = document.createElement('h2')
          heading.className = 'vxs-type-title'
          heading.style.cssText = 'position:absolute;left:-5000px;top:0'
          heading.innerHTML = '<span id="title-badge-probe" class="vxs-badge inline-flex text-small font-medium text-muted">Готово</span>'
          document.body.append(heading)
        })
        await ready()
        samples.nestedBadge = await sample('#title-badge-probe')
        await call(() => document.querySelector('#title-badge-probe').parentElement.remove())
      }
      const observed = await call(() => ({
        lang: document.documentElement.lang, path: location.pathname,
        fontFaces: [...document.fonts].map(f => ({
          family: f.family, status: f.status, weight: f.weight, unicodeRange: f.unicodeRange,
          variation: f.variationSettings, features: f.featureSettings,
        })).filter(f => f.status === 'loaded'),
      }))
      assert.equal(observed.lang, locale)
      assert.equal(observed.path, run.path.split('?')[0])
      assert.deepEqual(fixtureErrors, [], 'fixture errors')
      assert.deepEqual(runtimeErrors, [], 'runtime errors')
      if (run.kind === 'editor') {
        captures[phase][name] = [await actualCrop(run.samples.title, 515, 195)]
      } else if (phase === 'after') {
        captures[phase][name] = [
          await actualCrop(run.samples.headline, 340, 49),
          await actualCrop(run.samples.title, 340, 40),
        ]
      }
      report.phases[phase][name] = { ...observed, samples, requests: [...requests], fixtureErrors, runtimeErrors }
      if (phase === 'after' && name === 'project-ru') {
        const variants = await renderVariants()
        report.glyphProbes = variants.result
        glyphs = variants.images
      }
    } catch (error) {
      console.error(await evaluate('document.body.innerText'), requests, fixtureErrors, runtimeErrors)
      throw error
    } finally {
      await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier })
    }
  }
}

const before = report.phases.before
const after = report.phases.after
const alloRound = 'Allo-Variable-SemiBold-Round'
const inter = 'Inter-SemiBold'
function checkType(name, role, expected) {
  const b = before[name].samples[role]
  const a = after[name].samples[role]
  assert.equal(a.weight, '600', name + ' ' + role)
  for (const key of ['size', 'lineHeight', 'tracking']) assert.equal(a[key], b[key], name + ' ' + role + ' ' + key)
  assert.deepEqual(a.fonts.map(f => f.postScriptName).sort(), [...expected].sort(), name + ' ' + role)
  assert(a.fonts.every(f => f.isCustomFont), name + ' ' + role + ' custom faces')
}
for (const name of ['project-en', 'shell-en', 'plugin-en']) {
  checkType(name, 'headline', [alloRound])
  checkType(name, 'title', [alloRound])
}
checkType('project-ru', 'headline', [inter])
checkType('project-ru', 'title', [inter])
checkType('shell-ru', 'headline', [inter, alloRound]) // Allo: the single space.
checkType('shell-ru', 'title', [inter])
checkType('plugin-ru', 'headline', [alloRound]) // Graphify is a brand, not translated.
checkType('plugin-ru', 'title', [inter])
checkType('documents-mixed', 'title', [inter, alloRound])
assert.equal(after['documents-mixed'].samples.title.text, mixedTitle)
assert.equal(after['project-ru'].samples.nestedBadge.weight, '500')
assert.equal(after['project-ru'].samples.nestedBadge.size, '12px')
report.unchangedControls = []
for (const [name, run] of Object.entries(after)) for (const [role, measured] of Object.entries(run.samples)) {
  if (role === 'headline' || role === 'title') continue
  assert.deepEqual(measured, before[name].samples[role], name + ' ' + role + ' unchanged')
  report.unchangedControls.push(name + '/' + role)
}
assert.equal(before['project-en'].requests.find(r => r.type === 'Font').sha256,
  after['project-en'].requests.find(r => r.type === 'Font').sha256, 'same packaged Allo binary')
writeFileSync(join(output, 'chromium.json'), JSON.stringify(report, null, 2) + '\n')
const tile = (caption, ...pngs) => '<figure><figcaption>' + caption + '</figcaption>'
  + pngs.map(png => '<img alt="" src="data:image/png;base64,' + png.toString('base64') + '">').join('') + '</figure>'
const modules = ['project', 'shell', 'plugin']
const foot = ['alloExplicit0', 'interCyrillicDefaultA', 'interPunctuationDefault',
  'alloShipped', 'interCyrillicShipped', 'interPunctuationShipped']
const footLabels = ['Allo · ROND 0', 'Inter · default Cyrillic а', 'Inter only · default quotes/comma',
  'Allo · shipped ROND 100', 'Inter · shipped cv11', 'Inter only · shipped ss03']
plate = '<!doctype html><meta charset=utf-8><style>'
  + 'body{background:#171717;color:#eee;font:14px system-ui;margin:14px}h1{font-size:20px;margin:0 0 8px}'
  + 'h2{font-size:15px;margin:8px 0 5px}section{display:flex;gap:8px}figure{margin:0}figcaption{background:#242424;'
  + 'padding:3px 6px}img{display:block}</style><h1>VS-245 · Chromium title fonts · offline fixtures</h1>'
  + ['en', 'ru'].map(lang => '<section>' + modules.map(mod => {
    const name = mod + '-' + lang
    return tile(mod + ' · ' + lang.toUpperCase() + ' · after', ...captures.after[name])
  }).join('') + '</section>').join('')
  + '<h2>Documents: Title Medium (chrome) and authored heading (editor)</h2><section>'
  + tile('Mixed · before', ...captures.before['documents-mixed'])
  + tile('Mixed · after', ...captures.after['documents-mixed']) + '</section>'
  + '<h2>Controlled SVG glyph comparisons · rendered separately from the routed UI</h2>'
  + [0, 3].map(i => '<section>' + foot.slice(i, i + 3).map((key, j) => tile(footLabels[i + j], glyphs[key])).join('') + '</section>').join('')
await cdp('Page.navigate', { url: origin + '/__evidence' })
await until(() => evaluate('document.images.length === 20 && [...document.images].every(i => i.complete && i.naturalWidth)'), 'Proof sheet images not ready')
const plateHeight = await evaluate('Math.ceil(document.querySelector("section:last-child").getBoundingClientRect().bottom) + 14')
writeFileSync(join(output, 'chromium.png'), await screenshot({ x: 0, y: 0, width: 1068, height: plateHeight }))
