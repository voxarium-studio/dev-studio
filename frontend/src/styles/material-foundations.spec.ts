// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ACCENTS } from '@/lib/appearance'

const tokens = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'tokens.css'), 'utf8')
const base = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'base.css'), 'utf8')
let paint: HTMLElement
const root = document.documentElement

beforeEach(() => {
  const sheet = document.createElement('style')
  sheet.textContent = tokens
  document.head.append(sheet)
  paint = document.createElement('span')
  document.body.append(paint)
})

afterEach(() => {
  document.head.replaceChildren()
  document.body.replaceChildren()
  root.removeAttribute('style')
  delete root.dataset.theme
  delete root.dataset.statusPalette
})

// Ask the CSS engine to resolve aliases, relative colours and the project seed.
// Convert to sRGB before computing WCAG relative luminance (not HSL lightness).
function srgb(token: string): number[] {
  paint.style.color = `color-mix(in srgb, var(--${token}) 100%, black)`
  const css = getComputedStyle(paint).color
  const channels = css.match(/^color\(srgb ([^ )]+) ([^ )]+) ([^ )]+)\)$/)
  if (!channels) throw new Error(`Unresolved ${token}: ${css}`)
  return channels.slice(1).map(Number)
}

function luminance(token: string): number {
  const [r, g, b] = srgb(token).map(channel => {
    const n = Math.max(0, Math.min(1, channel))
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const surfaces = [
  'vxs-bg-shell', 'vxs-bg-canvas', 'vxs-bg-inset', 'vxs-bg-surface',
  'vxs-bg-elevated', 'vxs-bg-hover', 'vxs-bg-active',
]

function expectContrast(ink: string, fill: string, minimum: number): void {
  expect(contrast(luminance(ink), luminance(fill)), `${ink} on ${fill}`).toBeGreaterThanOrEqual(minimum)
}

describe.each(['dark', 'light'] as const)('Material foundations: %s', mode => {
  beforeEach(() => { root.dataset.theme = mode })

  it('exposes the same tonal hierarchy to the host and plugin CSS', () => {
    const canvas = luminance('vxs-bg-canvas')
    const panels = ['low', '', 'high', 'highest'].map(step =>
      luminance('md-sys-color-surface-container' + (step && '-' + step)))
    const tones = [canvas, ...panels]
    expect(tones).toEqual([...tones].sort((a, b) => mode === 'light' ? b - a : a - b))
    expect(new Set(tones).size).toBe(tones.length)

    const roles = {
      'bg-canvas': 'surface',
      'bg-inset': 'surface-container-low',
      'bg-surface': 'surface-container',
      'bg-elevated': 'surface-container-high',
      'bg-hover': 'surface-container-highest',
      'bg-active': 'secondary-container',
      'card-fill': 'surface-container',
      'sheet-fill': 'surface-container-high',
      'text-primary': 'on-surface',
      'text-secondary': 'on-surface-variant',
      'accent-container': 'secondary-container',
      'text-on-accent-container': 'on-secondary-container',
      'border': 'outline-variant',
      'control-outline': 'outline',
      'control-primary': 'primary',
      'control-on-primary': 'on-primary',
      'control-error': 'error',
      'control-on-error': 'on-error',
    }
    for (const [alias, role] of Object.entries(roles)) {
      expect(srgb(`vxs-${alias}`), alias).toEqual(srgb(`md-sys-color-${role}`))
    }
  })

  it('keeps text and paired container ink legible on the workspace surfaces', () => {
    for (const fill of surfaces) {
      for (const ink of ['vxs-text-primary', 'vxs-text-secondary', 'vxs-text-muted', 'vxs-text-faint']) {
        expectContrast(ink, fill, 4.5)
      }
    }
    expectContrast('vxs-text-on-accent-container', 'vxs-accent-container', 4.5)
    expectContrast('md-sys-color-inverse-on-surface', 'md-sys-color-inverse-surface', 4.5)
    expectContrast('vxs-control-on-error', 'vxs-control-error', 4.5)
  })

  it.each(['#000000', '#ffffff', ...ACCENTS])('keeps actions, focus and text selection legible with seed %s', seed => {
    root.style.setProperty('--vxs-accent-seed', seed)
    for (const fill of surfaces) {
      // The same primary token serves as both a focus ring and the ink of text buttons.
      expectContrast('vxs-control-primary', fill, 4.5)
    }
    for (const role of ['primary', 'primary-container']) {
      expectContrast('vxs-control-on-' + role, 'vxs-control-' + role, 4.5)
    }
  })

  it('uses the project seed and lets a custom accent override take precedence', () => {
    const accentRoles = ['vxs-control-primary', 'vxs-control-primary-container']
    if (mode === 'light') accentRoles.push('vxs-accent-container')
    root.style.setProperty('--vxs-accent-seed', '#146c43')
    const green = accentRoles.map(srgb)
    root.style.setProperty('--vxs-accent-seed', '#8c236a')
    const purple = accentRoles.map(srgb)
    purple.forEach((color, index) => expect(color, accentRoles[index]).not.toEqual(green[index]))
    root.style.setProperty('--vxs-accent', '#146c43')
    expect(accentRoles.map(srgb)).toEqual(green)
    root.style.removeProperty('--vxs-accent')
    expect(accentRoles.map(srgb)).toEqual(purple)
  })

  it.each(['default', 'accessible'])('keeps %s status text readable on elevated and selected fills', palette => {
    root.dataset.statusPalette = palette
    for (const role of ['warning', 'info', 'danger', 'success']) {
      for (const fill of ['vxs-bg-elevated', 'vxs-bg-active']) {
        expectContrast('vxs-text-' + role, fill, 4.5)
      }
    }
  })

  it('keeps the progress fill distinct from the track', () => {
    expectContrast('vxs-control-primary', 'vxs-accent-container', 3)
  })

  it('respects existing theme overrides and scales labels and headings with body text', () => {
    root.style.setProperty('--vxs-bg-surface', 'red')
    expect(luminance('vxs-card-fill')).toBe(luminance('vxs-bg-surface'))
    const sizes = (size: number) => {
      root.style.setProperty('--vxs-text-size', size + 'px')
      return [
        'vxs-text-small',
        'md-sys-typescale-body-medium-size',
        'md-sys-typescale-title-large-size',
        'md-sys-typescale-title-medium-size',
      ].map(token => {
        paint.style.fontSize = `var(--${token})`
        return parseFloat(getComputedStyle(paint).fontSize)
      })
    }
    const normal = sizes(14)
    const large = sizes(18)
    expect(normal).toEqual([12, 14, 22, 16])
    large.forEach((value, index) => expect(value / normal[index]!).toBeCloseTo(18 / 14, 3))
  })
})

it('layers the light workspace, navigation and outer shell without recoloring them from the seed', () => {
  root.dataset.theme = 'light'
  const chrome = ['vxs-bg-canvas', 'vxs-rail-fill', 'vxs-bg-shell']
  const light = chrome.map(srgb)
  expect(srgb('vxs-rail-fill')).toEqual(srgb('md-sys-color-surface-container'))
  expect(srgb('vxs-bg-shell')).toEqual(srgb('md-sys-color-surface-dim'))
  expect(luminance('vxs-bg-canvas')).toBeGreaterThan(luminance('vxs-rail-fill'))
  expect(luminance('vxs-rail-fill')).toBeGreaterThan(luminance('vxs-bg-shell'))
  expect(getComputedStyle(root).colorScheme).toBe('light')
  root.style.setProperty('--vxs-accent-seed', '#d29922')
  expect(chrome.map(srgb)).toEqual(light)
})

it('keeps important light outlines distinct from their adjacent surfaces', () => {
  root.dataset.theme = 'light'
  for (const fill of surfaces) expectContrast('vxs-control-outline', fill, 3)
  expect(luminance('vxs-control-outline')).toBeLessThan(luminance('vxs-border'))
})

it.each(['default', 'accessible'])('shows light %s status markers on cards and selected rows', palette => {
  root.dataset.theme = 'light'
  root.dataset.statusPalette = palette
  const markers = ['todo', 'pending', 'running', 'success', 'error', 'review', 'cached', 'blocked']
  for (const fill of ['vxs-card-fill', 'vxs-sheet-fill', 'vxs-bg-active']) {
    for (const marker of markers) expectContrast('vxs-status-' + marker, fill, 3)
  }
  const board = luminance('vxs-card-fill')
  expect(contrast(luminance('vxs-status-todo'), board)).toBeLessThan(contrast(luminance('vxs-status-pending'), board))
})

it('leaves dark Graphite neutral and uses it before a theme has been applied', () => {
  root.dataset.theme = 'dark'
  const graphite = surfaces.map(srgb)
  for (const [r, g, b] of graphite) {
    expect(r).toBe(g)
    expect(g).toBe(b)
  }
  delete root.dataset.theme
  expect(surfaces.map(srgb)).toEqual(graphite)
  expect(getComputedStyle(root).colorScheme).toBe('dark')
})

it('keeps the semibold title font stack separate from body, label and mono roles', () => {
  const style = getComputedStyle(root)
  const token = (name: string) => style.getPropertyValue('--' + name).trim()
  const sans = token('vxs-font-sans')
  for (const size of ['large', 'medium']) {
    const role = 'md-sys-typescale-title-' + size
    expect(token(role + '-font')).toBe("'Studio Allo Title', 'Studio Inter Title', " + sans)
    expect(token(role + '-weight')).toBe('600')
  }
  expect(token('md-sys-typescale-body-medium-font')).toBe(sans)
  expect(token('md-sys-typescale-body-medium-weight')).toBe('400')
  expect(token('md-sys-typescale-label-large-font')).toBe(sans)
  expect(token('md-sys-typescale-label-large-weight')).toBe('500')
  expect(token('vxs-font-mono')).not.toContain('Title')
})

it('applies Large and Extra Large at viewport widths without capping the common surface', () => {
  // jsdom does not perform responsive layout. Use CSSOM to check the rules;
  // the route/zoom replay in docs/verification verifies their actual geometry.
  const sheet = document.createElement('style')
  sheet.textContent = base
  document.head.append(sheet)
  const rules = Array.from(sheet.sheet!.cssRules)
  const atWidth = (width: number) => {
    const rule = rules.find(rule => rule instanceof CSSMediaRule &&
      rule.conditionText === `(width >= ${width}px)`) as CSSMediaRule
    expect(rule).toBeDefined()
    const workspace = Array.from(rule.cssRules).find(rule =>
      rule instanceof CSSStyleRule && rule.selectorText === '.studio-workspace') as CSSStyleRule
    expect(workspace).toBeDefined()
    return workspace.style
  }
  const large = atWidth(1200)
  const extraLarge = atWidth(1600)
  const surface = rules.find(rule => rule instanceof CSSStyleRule &&
    rule.selectorText === '.vxs-page-surface') as CSSStyleRule
  expect(surface.style.getPropertyValue('padding')).toBe('var(--vxs-page-gutter, var(--vxs-space-2))')
  expect(surface.style.getPropertyValue('max-inline-size')).toBe('')
  expect(large.getPropertyValue('--vxs-page-gutter')).toBe('var(--vxs-space-4)')
  expect(extraLarge.getPropertyValue('--vxs-page-gutter')).toBe('var(--vxs-space-5)')
  for (const name of ['--vxs-page-catalog-max', '--vxs-page-list-max']) {
    expect(parseFloat(extraLarge.getPropertyValue(name))).toBeGreaterThan(parseFloat(large.getPropertyValue(name)))
  }
  expect(large.getPropertyValue('--vxs-page-prose-max')).toBe('75ch')
})

it('narrows only the labelled rail at the Large breakpoint and keeps it narrow at Extra Large', () => {
  // jsdom does not evaluate viewport media queries. Inspect the actual CSSOM
  // declarations and replay their cascade at both edges of each breakpoint.
  const sheet = document.head.querySelector('style')!.sheet!
  const declarations: { selector: string, media: string | null, value: string }[] = []
  const collect = (rules: CSSRuleList, media: string | null = null): void => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSMediaRule) collect(rule.cssRules, rule.conditionText)
      else if (rule instanceof CSSStyleRule) {
        const value = rule.style.getPropertyValue('--vxs-rail-width').trim()
        if (value) declarations.push({ selector: rule.selectorText, media, value })
      }
    }
  }
  collect(sheet.cssRules)
  expect(declarations).toEqual([
    { selector: ':root', media: null, value: '192px' },
    { selector: ':root', media: '(width >= 1200px)', value: '168px' },
    { selector: '[data-sidebar="icons"]', media: null, value: '48px' },
  ])
  const tokenAt = (width: number, icons: boolean) => declarations
    .filter(rule => (!rule.media || width >= 1200) && (rule.selector === ':root' || icons))
    .at(-1)!.value
  for (const [width, expected] of [[599, '192px'], [1199, '192px'], [1200, '168px'],
    [1440, '168px'], [1599, '168px'], [1600, '168px'], [1920, '168px']] as const) {
    expect(tokenAt(width, false), `labels at ${width}px`).toBe(expected)
    expect(tokenAt(width, true), `icons at ${width}px`).toBe('48px')
  }
})
