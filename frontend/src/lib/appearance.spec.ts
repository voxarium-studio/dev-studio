/**
 * Pin the supported fields of a portable appearance file and the handling of legacy imports.
 */
import { describe, expect, it } from 'vitest'

import {
  ACCENTS, DEFAULT_THEME, exportApplicationTheme, exportTheme, fontStylesheet,
  parseImportedApplicationTheme, parseImportedTheme,
} from '@/lib/appearance'

describe('application appearance import/export', () => {
  it('exports shared appearance without the project accent', () => {
    const shared = {
      mode: 'dark', text_size: null, mono_font: 'jetbrains', sidebar: 'icons', status_palette: 'default',
    }
    const legacy = {
      ...DEFAULT_THEME,
      accent: '#ff0000',
      canvas_grid: 'lines',
      node_tint: 42,
      custom_tokens: { '--vxs-node-tint': '60%' },
    }
    expect(JSON.parse(exportApplicationTheme(legacy))).toEqual(shared)
    expect(JSON.parse(exportTheme(legacy))).toEqual({ ...shared, accent: legacy.accent })
    expect(parseImportedApplicationTheme(exportApplicationTheme(legacy))).toEqual(shared)
  })

  it('imports legacy exports without changing the project accent', () => {
    expect(parseImportedApplicationTheme('{"mode":"light","accent":"#ff0000"}'))
      .toEqual({ mode: 'light' })
    expect(() => parseImportedApplicationTheme('{"accent":"#ff0000"}')).toThrow(/no theme fields/)
    expect(() => parseImportedApplicationTheme('{"mode":"invalid","accent":"#ff0000"}'))
      .toThrow(/"mode" must be one of/)
  })

  it.each([
    ['labels', 'labels'],
    ['icons', 'icons'],
    ['auto', 'labels'],
  ])('imports legacy rail mode %s as %s and ignores the retired grid', (sidebar, expected) => {
    const imported = parseImportedApplicationTheme(JSON.stringify({ sidebar, canvas_grid: 'lines' }))
    expect(imported).toEqual({ sidebar: expected })
  })

  it.each([
    { node_tint: 42, custom_tokens: { '--vxs-node-tint': '60%', '--vxs-bg-surface': '#101114' } },
    { node_tint: -1, custom_tokens: { '--vxs-bg-surface': 'red; } body { display: none' } },
    { node_tint: null, custom_tokens: ['invalid legacy format'] },
  ])('ignores retired appearance fields without validating them (%j)', (legacy) => {
    expect(parseImportedApplicationTheme(JSON.stringify({ ...legacy, mode: 'light', text_size: 15 })))
      .toEqual({ mode: 'light', text_size: 15 })
    expect(() => parseImportedApplicationTheme(JSON.stringify(legacy))).toThrow(/no theme fields/)
  })
})

describe('exportTheme / parseImportedTheme', () => {
  it('round-trips the whole theme', () => {
    const theme = {
      ...DEFAULT_THEME,
      mode: 'light' as const,
      accent: '#3FB950',
      text_size: 15,
      status_palette: 'accessible' as const,
    }
    expect(parseImportedTheme(exportTheme(theme))).toEqual({ ...theme, accent: '#3fb950' })
  })

  it('refuses what the backend would refuse, naming the field', () => {
    expect(() => parseImportedTheme('{"sidebar": "hidden"}')).toThrow(/"sidebar" must be one of/)
    expect(() => parseImportedTheme('{"accent": "purple"}')).toThrow(/"accent"/)
    expect(() => parseImportedTheme('{"text_size": 40}')).toThrow(/"text_size"/)
    expect(() => parseImportedTheme('{"text_size": 12.5}')).toThrow(/"text_size"/)
  })

  it('ignores keys it does not know and refuses a file with nothing in it', () => {
    expect(parseImportedTheme('{"mode": "dark", "future_knob": 3}')).toEqual({ mode: 'dark' })
    expect(() => parseImportedTheme('{"future_knob": 3}')).toThrow(/no theme fields/)
    expect(() => parseImportedTheme('[1, 2]')).toThrow(/theme object/)
    expect(() => parseImportedTheme('not json')).toThrow(/not JSON/)
  })

  it('applies null to text_size rather than reading it as omitted', () => {
    expect(parseImportedTheme('{"text_size": null}')).toEqual({ text_size: null })
  })

  it('ignores the knobs that no longer exist rather than refusing the file', () => {
    // A theme exported before 2026-09-11 names four knobs folded into the look, and one exported
    // before 2026-09-16 names the look itself — gone with every look but Graphite. Both are
    // ignored like any other unknown key: the file can still carry a mode or a font worth importing.
    expect(
      parseImportedTheme('{"palette": "warm", "surfaces": "tonal", "radius": "sharp", "mode": "light"}'),
    ).toEqual({ mode: 'light' })
    // The interface font has been Allo alone since 2026-11-17, so an old `font` goes the same way.
    expect(
      parseImportedTheme('{"look": "material", "font": "roboto", "mono_font": "fira"}'),
    ).toEqual({ mono_font: 'fira' })
  })

  it('starts a project on the Graphite design’s own accent and monospace face', () => {
    expect(DEFAULT_THEME).toMatchObject({ accent: '#a394e8', mono_font: 'jetbrains' })
    expect(DEFAULT_THEME).not.toHaveProperty('look')
    // The default is the first swatch, so a new project's accent reads as picked on the page.
    expect(ACCENTS[0]).toBe(DEFAULT_THEME.accent)
  })
})

describe('fontStylesheet', () => {
  it('names a stylesheet only for faces the page has to fetch', () => {
    expect(fontStylesheet('cascadia')).toBeNull()
    expect(fontStylesheet('system')).toBeNull()
    expect(fontStylesheet('fira')).toMatch(/fonts\.googleapis\.com/)
    expect(fontStylesheet('jetbrains')).toMatch(/JetBrains\+Mono/)
    // The interface face is bundled, never a choice the page fetches.
    expect(fontStylesheet('inter')).toBeNull()
    expect(fontStylesheet('nope')).toBeNull()
  })
})
