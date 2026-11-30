import { describe, expect, it } from 'vitest'
import { createGenUiStream, GENUI_LIMITS, splitGenUiMarkdown, validateGenUi } from './index'

const marker = String.fromCharCode(96).repeat(3)
const opener = marker + 'genui'
const raw = '{"version":1,"root":{"type":"badge","id":"badge","label":"🙂"}}'

describe('GenUI public integration', () => {
  it('commits only after the whole fence closes and preserves surrounding Markdown exactly', () => {
    const prefix = '# Before\r\n\r\n'
    const parser = createGenUiStream(validateGenUi)
    const offset = prefix.length
    expect(parser.push(prefix + opener.slice(0, 2))).toEqual([
      { kind: 'markdown', offset: 0, text: prefix },
    ])
    expect(parser.push(opener.slice(2) + '\r')).toEqual([])
    expect(parser.push('\n' + raw + '\r\n')).toEqual([{ kind: 'pending', offset }])
    expect(parser.push(marker)).toEqual([])
    expect(parser.push('\r')).toEqual([])
    const [ui, text] = parser.push('\n# After')
    expect(ui).toEqual({ kind: 'ui', offset, value: JSON.parse(raw) })
    const end = (prefix + opener + '\r\n' + raw + '\r\n' + marker + '\r\n').length
    expect(text).toEqual({ kind: 'markdown', offset: end, text: '# After' })
    expect(parser.finish()).toEqual([])
  })

  it('returns inert fallbacks for complete invalid input and unfinished JSON, never raw text', () => {
    const unsupported = raw.replace('"version":1', '"version":2')
    const first = opener + '\n' + unsupported + '\n' + marker + '\n'
    const second = opener + '\n' + '{"version":1,\n' + marker
    expect(splitGenUiMarkdown(first + second, validateGenUi)).toEqual([
      { kind: 'fallback', offset: 0, reason: 'unsupported-version' },
      { kind: 'fallback', offset: first.length, reason: 'invalid-json' },
    ])
  })

  it('applies aggregate and component budgets during unfinished streams, then re-synchronizes', () => {
    const parser = createGenUiStream(validateGenUi)
    expect(parser.push(opener + '\n')).toEqual([{ kind: 'pending', offset: 0 }])
    expect(parser.push('{"version":1,"root":{"children":[' + '{},'.repeat(GENUI_LIMITS.maxNodes)))
      .toEqual([{ kind: 'fallback', offset: 0, reason: 'limit-nodes' }])
    const patches = parser.push('\n' + marker + '\n' + opener + '\n' + raw + '\n' + marker + '\n')
    expect(patches.map(patch => patch.kind)).toEqual(['pending', 'ui'])
    expect(parser.finish()).toEqual([])
  })
})
