import { describe, expect, it } from 'vitest'
import { createGenUiJsonGuard } from './json-guard'
import { GENUI_LIMITS } from './limits'

describe('GenUI bounded JSON preflight', () => {
  it('counts actual UTF-8 bytes across UTF-16 chunk splits', () => {
    const guard = createGenUiJsonGuard()
    expect(guard.push(' '.repeat(GENUI_LIMITS.maxBytes - 4))).toBeUndefined()
    expect(guard.push('\ud83d')).toBeUndefined()
    expect(guard.push('\ude42')).toBeUndefined()
    expect(guard.finish()).toBeUndefined()
    expect(guard.push(' ')).toBe('limit-bytes')
    expect(guard.push('next')).toBe('limit-bytes')

    const lone = createGenUiJsonGuard()
    expect(lone.push(' '.repeat(GENUI_LIMITS.maxBytes - 3) + '\ud83d')).toBeUndefined()
    expect(lone.push(' ')).toBe('limit-bytes')
  })

  it('bounds incomplete containers, values and decoded strings', () => {
    const depth = createGenUiJsonGuard()
    expect(depth.push('['.repeat(GENUI_LIMITS.maxDepth))).toBeUndefined()
    expect(depth.push('{')).toBe('limit-depth')

    const data = createGenUiJsonGuard()
    expect(data.push('[' + '0,'.repeat(GENUI_LIMITS.maxData - 1))).toBeUndefined()
    expect(data.push('0')).toBe('limit-data')

    const string = createGenUiJsonGuard()
    expect(string.push('"' + '\\u0031'.repeat(GENUI_LIMITS.maxString - 1))).toBeUndefined()
    expect(string.push('\\')).toBeUndefined()
    expect(string.push('u003')).toBeUndefined()
    expect(string.push('1x')).toBe('limit-string')

    const key = createGenUiJsonGuard()
    expect(key.push('{"' + 'a'.repeat(GENUI_LIMITS.maxString + 1))).toBe('limit-string')
  })

  it('counts root and child components before the last object has closed', () => {
    const guard = createGenUiJsonGuard()
    expect(guard.push('{"r\\u006fot":{"children":[' + '{},'.repeat(GENUI_LIMITS.maxNodes - 1)))
      .toBeUndefined()
    expect(guard.push('{')).toBe('limit-nodes')
  })

  it('detects duplicate and unsafe names after unescaping, independently of chunks', () => {
    const guard = createGenUiJsonGuard()
    for (const c of '{"type":"metric","\\u0074ype":"badge","nested":{"\\u005f_proto__":false}}') {
      expect(guard.push(c)).toBeUndefined()
    }
    expect(guard.duplicateKeys).toBe(true)
    expect(guard.unsafeKeys).toBe(true)
    const valid = createGenUiJsonGuard()
    valid.push('{"id":"root","children":[{"id":"a"},{"id":"b"}],"text":"\\\"[{}]"}')
    expect(valid.duplicateKeys).toBe(false)
    expect(valid.unsafeKeys).toBe(false)
  })
})
