// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { statusColor } from '@/lib/status'

const tokens = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'tokens.css'), 'utf8')
const root = document.documentElement
let sheet: HTMLStyleElement
let paint: HTMLSpanElement

beforeEach(() => {
  sheet = document.createElement('style')
  sheet.textContent = tokens
  document.head.append(sheet)
  paint = document.createElement('span')
  document.body.append(paint)
})

afterEach(() => {
  paint.remove()
  sheet.remove()
  delete root.dataset.theme
  delete root.dataset.statusPalette
  root.removeAttribute('style')
})

function color(value: string): string {
  paint.style.color = `color-mix(in srgb, ${value} 100%, black)`
  const css = getComputedStyle(paint).color
  if (!css.startsWith('color(srgb ')) throw new Error(`Unresolved ${value}: ${css}`)
  return css
}

const roles = {
  warning: ['running', 'in_progress'],
  success: ['success', 'done'],
  danger: ['error', 'failed'],
  info: ['needs_review'],
}

describe.each(['dark', 'light'])('semantic status palette: %s', mode => {
  beforeEach(() => { root.dataset.theme = mode })

  it.each(['default', 'accessible'])('keeps run and task markers semantic in the %s palette', palette => {
    root.dataset.statusPalette = palette
    const semanticColors: string[] = []
    for (const [role, statuses] of Object.entries(roles)) {
      const semantic = color(`var(--vxs-${role})`)
      semanticColors.push(semantic)
      for (const status of statuses) expect(color(statusColor(status)), status).toBe(semantic)
    }
    expect(new Set(semanticColors).size).toBe(semanticColors.length)
    expect(color(statusColor('blocked'))).toBe(color(statusColor('paused')))
    expect(color(statusColor('todo'))).not.toBe(color(statusColor('pending')))
  })

  it('switches status colors independently of the project accent', () => {
    const statuses = ['running', 'done', 'failed', 'needs_review', 'cached', 'blocked']
    const markers = () => statuses.map(status => color(statusColor(status)))
    const primary = () => color('var(--vxs-control-primary)')
    root.dataset.statusPalette = 'default'
    const standard = markers()
    const basePrimary = primary()
    root.dataset.statusPalette = 'accessible'
    const accessible = markers()
    accessible.forEach((value, index) => expect(value, statuses[index]).not.toBe(standard[index]))
    expect(primary()).toBe(basePrimary)

    root.style.setProperty('--vxs-accent-seed', '#146c43')
    expect(primary()).not.toBe(basePrimary)
    expect(markers()).toEqual(accessible)
    root.dataset.statusPalette = 'default'
    expect(markers()).toEqual(standard)
  })
})
