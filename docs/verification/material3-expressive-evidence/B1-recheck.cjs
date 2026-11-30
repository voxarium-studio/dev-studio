'use strict'
// VS-244: repeat B1 only, reusing the synthetic REST/assets fixture from B-replay.cjs.
// With PLAYWRIGHT_MODULE, CHROME_BIN and TEMP/TMP set:
// node B1-recheck.cjs <repo-root> <vite-static-dir> <task-scratch-output-dir>
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const [root, build, output] = process.argv.slice(2).map(p => path.resolve(p))
const baseline = path.join(root, 'docs/verification/material3-expressive-evidence/B-replay.cjs')
const source = fs.readFileSync(baseline, 'utf8')
const cut = source.indexOf('async function pointerAt(')
assert.ok(cut > 0, 'B-replay fixture not found')
const m = new Module(baseline, module)
m._compile(source.slice(0, cut) +
  '\nmodule.exports={chromium,origin,ROOT,chat,fixture,messages,draft,input};', baseline)
const { chromium, origin, ROOT, chat, fixture, messages, draft, input } = m.exports
const original = messages.map(message => message.text)

const settle = page => page.evaluate(async () => {
  await document.fonts.ready
  for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
})
const popupStable = page => page.waitForFunction(() => {
  const popup = document.querySelector('.chat-popup[data-open=true]')
  if (!popup) return false
  const css = getComputedStyle(popup)
  return css.opacity === '1' && (css.scale === '1' || css.scale === 'none')
})
const observe = page => page.evaluate(() => {
  const panels = document.querySelectorAll('[data-chat-widget] > section')
  const panel = panels[0]
  const transcript = panel.querySelector('[data-conversation-transcript]')
  const composer = panel.querySelector('textarea')
  const rect = transcript.getBoundingClientRect()
  const top = rect.top + transcript.clientTop
  const visibleRow = Array.from(transcript.children).find(row => {
    const box = row.getBoundingClientRect()
    return box.height > 0 && box.bottom > top
  })
  const box = visibleRow?.getBoundingClientRect()
  const px = n => Math.round(n * 100) / 100
  const ids = window.b1Nodes
  const scrollMax = transcript.scrollHeight - transcript.clientHeight
  const offset = box ? px(box.top - top) : null
  return {
    location: panel.closest('#chats-page') ? 'dock' : 'popup',
    panelCount: panels.length,
    scrollTop: transcript.scrollTop, scrollMax, tailDistance: scrollMax - transcript.scrollTop,
    viewport: [transcript.clientWidth, transcript.clientHeight],
    row: visibleRow?.textContent.match(/Fixture message \d+/)?.[0] ?? null,
    sameVisibleRow: visibleRow === ids.anchor,
    offset, rowHeight: box ? px(box.height) : null,
    samePanel: panel === ids.panel, sameTranscript: transcript === ids.transcript, sameComposer: composer === ids.composer,
    draft: composer.value, composerFocused: document.activeElement === composer,
  }
})
async function setReadingPosition(page, y) {
  await page.evaluate(y => {
    const { transcript } = window.b1Nodes
    transcript.scrollTop = y
    const top = transcript.getBoundingClientRect().top + transcript.clientTop
    window.b1Nodes.anchor = Array.from(transcript.children).find(row => {
      const box = row.getBoundingClientRect()
      return box.height > 0 && box.bottom > top
    })
  }, y)
  await settle(page)
  return observe(page)
}
function compare(before, after, scrollTop, from, to) {
  const expectedOffset = before.offset < 0
    ? before.offset * after.rowHeight / before.rowHeight
    : before.offset
  const offsetErrorPx = Math.round(Math.abs(after.offset - expectedOffset) * 100) / 100
  return {
    before, after, offsetErrorPx,
    checks: {
      route: before.location === from && after.location === to,
      originalPosition: before.scrollTop === scrollTop && before.tailDistance > 1000 && after.tailDistance > 1000,
      anchor: !!before.row && before.row === after.row && before.sameVisibleRow && after.sameVisibleRow && offsetErrorPx <= 2,
      dom: [before, after].every(x => x.panelCount === 1 && x.samePanel && x.sameTranscript && x.sameComposer),
      draft: [before, after].every(x => x.draft === draft),
      focus: before.composerFocused && after.composerFocused,
    }
  }
}
async function run(browser, conf) {
  messages.forEach((message, i) => {
    message.text = original[i] + (conf.reflow ?
      ' The observation describes a long synthetic note that wraps across several lines in a narrow popup. It needs to preserve its place when the layout gets wider. This paragraph is repeated only to change the rendered height of transcript rows.' : '')
  })
  const f = fixture(conf.lang, conf.theme, conf.font)
  const ctx = await browser.newContext({
    viewport: { width: conf.width, height: conf.height }, hasTouch: conf.touch,
    locale: conf.lang, colorScheme: conf.theme, reducedMotion: conf.reduce ? 'reduce' : 'no-preference',
    serviceWorkers: 'block',
  })
  try {
    await ctx.addInitScript(({ root, id }) => {
      localStorage.setItem('voxarium_studio.project.v1:' + JSON.stringify([root, 'voxarium_studio.chat.state']),
        JSON.stringify({ open: false, view: 'chat', chatId: id, memberId: 'writer' }))
    }, { root: ROOT, id: chat.id })
    const page = await ctx.newPage()
    page.setDefaultTimeout(10000)
    const errors = [], ws = []
    page.on('pageerror', err => errors.push(err.message))
    await page.route('**/*', f.route)
    await page.routeWebSocket('**/*', route => ws.push(new URL(route.url()).pathname))
    await page.goto(origin + '/explorer')
    await page.waitForFunction(lang => document.documentElement.lang === lang, conf.lang)
    const actuate = loc => conf.touch ? loc.tap() : loc.click()
    await actuate(page.locator('.chat-launcher'))
    await popupStable(page)
    await page.getByText('Fixture message 43', { exact: false }).first().waitFor()
    await page.locator(input).fill(draft)
    await page.evaluate(() => {
      const panel = document.querySelector('[data-chat-widget] > section')
      window.b1Nodes = { panel, transcript: panel.querySelector('[data-conversation-transcript]'),
        composer: panel.querySelector('textarea') }
    })
    await settle(page)
    const beforeDock = await setReadingPosition(page, 217)
    await actuate(page.locator('.chat-popup a[href="/chats"]'))
    await page.waitForURL('**/chats')
    await page.locator('#chats-page [data-chat-widget] > section').waitFor()
    await settle(page)
    const docked = await observe(page)

    const beforeUndock = await setReadingPosition(page, 271)
    await page.goBack({ waitUntil: 'commit' })
    await page.waitForURL('**/explorer')
    await popupStable(page)
    await settle(page)
    const undocked = await observe(page)
    return {
      conf, popupToDock: compare(beforeDock, docked, 217, 'popup', 'dock'),
      dockToPopup: compare(beforeUndock, undocked, 271, 'dock', 'popup'),
      traffic: { chatReads: f.traffic.filter(p => p.startsWith('GET /api/chats')), ws,
        nonGet: f.traffic.filter(p => !p.startsWith('GET ')), unexpected: f.unexpected,
        externalBlocked: [...new Set(f.refused)], pageErrors: errors },
    }
  } finally { await ctx.close() }
}
async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN, headless: true,
    downloadsPath: output, tracesDir: output,
    args: ['--disable-background-networking', '--no-first-run', '--force-device-scale-factor=1'],
  })
  const entry = fs.readFileSync(path.join(build, 'index.html'), 'utf8').match(/src="\/(assets\/[^"]+\.js)"/)[1]
  const result = { browser: browser.version(), origin,
    vite: require(path.join(root, 'frontend/node_modules/vite/package.json')).version,
    studio: require(path.join(build, 'studio-version.json')).version,
    asset: entry,
    assetSha256: createHash('sha256').update(fs.readFileSync(path.join(build, entry))).digest('hex'),
    cases: [],
  }
  try {
    for (const conf of [
      { width: 1440, height: 900, lang: 'en', theme: 'dark', font: 14, touch: false, reduce: false },
      { width: 599, height: 760, lang: 'ru', theme: 'light', font: 21, touch: true, reduce: true },
      { width: 1440, height: 900, lang: 'en', theme: 'dark', font: 14, touch: false, reduce: false, reflow: true },
    ]) {
      const measure = await run(browser, conf)
      result.cases.push(measure)
      fs.writeFileSync(path.join(output, 'B1-recheck-results.json'), JSON.stringify(result, null, 2) + '\n')
      for (const direction of ['popupToDock', 'dockToPopup']) {
        const { before, after, offsetErrorPx, checks } = measure[direction]
        console.log(conf.width, conf.lang, conf.reflow ? 'reflow' : 'original',
          direction, before.scrollTop + ' -> ' + after.scrollTop, before.row + ' -> ' + after.row,
          'offset error', offsetErrorPx, checks)
        if (!Object.values(checks).every(Boolean)) process.exitCode = 1
      }
      const { nonGet, unexpected, pageErrors, chatReads, ws } = measure.traffic
      if (nonGet.length || unexpected.length || pageErrors.length || !chatReads.includes('GET /api/chats/chat-b') || !ws.length)
        process.exitCode = 1
    }
  } finally { await browser.close() }
}
main().catch(err => { console.error(err); process.exitCode = 1 })
