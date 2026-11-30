import { describe, expect, it, vi } from 'vitest'

import { GENUI_LIMITS } from './limits'
import {
  createGenUiStream,
  GENUI_OPENER_LIMIT,
  splitGenUiMarkdown,
  type GenUiPatch,
} from './stream'

const tick = String.fromCharCode(96)
const ticks = '```'
const fence = (body: string, info = 'genui') => `${ticks}${info}\n${body}\n${ticks}`
const validator = () => vi.fn((body: string) => {
  try {
    const value: unknown = JSON.parse(body)
    if (value && typeof value === 'object' && 'version' in value && value.version !== 1) {
      return { ok: false, reason: 'unsupported-version' } as const
    }
    return { ok: true, value } as const
  } catch {
    return { ok: false, reason: 'invalid-json' } as const
  }
})

/** Coalesce only adjacent Markdown patches; never discard UI status transitions. */
function combine(patches: GenUiPatch<unknown>[]) {
  const result: GenUiPatch<unknown>[] = []
  for (const patch of patches) {
    const previous = result.at(-1)
    if (patch.kind === 'markdown' && previous?.kind === 'markdown') {
      if (previous.offset + previous.text.length !== patch.offset) throw new Error('Noncontiguous Markdown patches')
      result[result.length - 1] = { ...previous, text: previous.text + patch.text }
    } else result.push(patch)
  }
  return result
}

describe('GenUI Markdown streaming', () => {
  it('preserves Markdown and exact body, with stable UTF-16 offsets and no pending payload', () => {
    const validate = validator()
    const stream = createGenUiStream(validate)
    expect(stream.push('**before** 💡\r')).toEqual([
      { kind: 'markdown', offset: 0, text: '**before** 💡' },
    ])
    expect(stream.push('\n  ' + ticks + ' genu')).toEqual([
      { kind: 'markdown', offset: 13, text: '\r\n' },
    ])
    expect(stream.push('i\t\r\n{"secret"')).toEqual([{ kind: 'pending', offset: 15 }])
    expect(stream.push(': "🧪"}\r\n ' + ticks)).toEqual([])
    expect(validate).not.toHaveBeenCalled()
    expect(stream.push('`\t\r\nafter\r\n')).toEqual([
      { kind: 'ui', offset: 15, value: { secret: '🧪' } },
      { kind: 'markdown', offset: 55, text: 'after\r\n' },
    ])
    expect(validate).toHaveBeenCalledExactlyOnceWith('{"secret": "🧪"}\r\n')
    expect(stream.finish()).toEqual([])
  })

  it('has the same transitions at every two-chunk boundary and with one-code-unit chunks', () => {
    const before = '\nIntro 🧪\r\n'
    const first = `  ${ticks}${tick} \tgenui \r\n{"value": "💡"}\r\n ${ticks}${tick}${tick}\t\r\n`
    const between = '\n- Markdown list\n\n'
    const second = '~~~genui\n{"version": 2}\n~~~~\n'
    const after = '  Final text\r'
    const source = before + first + between + second + after
    const block1 = before.length
    const block2 = block1 + first.length + between.length
    const expected = [
      { kind: 'markdown', offset: 0, text: before },
      { kind: 'pending', offset: block1 },
      { kind: 'ui', offset: block1, value: { value: '💡' } },
      { kind: 'markdown', offset: block1 + first.length, text: between },
      { kind: 'pending', offset: block2 },
      { kind: 'fallback', offset: block2, reason: 'unsupported-version' },
      { kind: 'markdown', offset: block2 + second.length, text: after },
    ]
    const partitions = Array.from({ length: source.length + 1 }, (_, i) => [source.slice(0, i), source.slice(i)])
    partitions.push(source.split(''))
    for (const chunks of partitions) {
      const stream = createGenUiStream(validator())
      expect(combine([...chunks.flatMap(chunk => stream.push(chunk)), ...stream.finish()])).toEqual(expected)
    }
    expect(splitGenUiMarkdown(source, validator())).toEqual(expected.filter(patch => patch.kind !== 'pending'))
  })

  it.each([
    `${ticks}GenUI\n{}\n${ticks}\n`,
    `${ticks}genui added-info\n{}\n${ticks}\n`,
    `${ticks}genui \n{}\n${ticks}\n`, // NBSP is not Markdown horizontal whitespace.
    `Text ${ticks}genui\n    {}\n    ${ticks}\n`,
    `    ${ticks}genui\n    {}\n    ${ticks}\n`,
    `\t${ticks}genui\n\t{}\n\t${ticks}\n`,
    `${ticks}${tick}example\n${fence('{}')}\n${ticks}${tick}\n`,
    `~~~example\n${fence('{}')}\n~~~\n`,
    `> ${ticks}genui\n> {}\n> ${ticks}\n`,
    `> > ${ticks}genui\n> > {}\n> > ${ticks}\n`,
    `> Example\n2.\n   ${ticks}genui\n   {}\n   ${ticks}\n`,
    `- ${ticks}genui\n  {}\n  ${ticks}\n`,
    `- Example\n\n  ${ticks}genui\n  {}\n  ${ticks}\n`,
    `- Example\nlazy continuation\nlazy continuation\n  ${ticks}genui\n  {}\n  ${ticks}\n`,
    `- Example\n<https://example.test>\n  ${ticks}genui\n  {}\n  ${ticks}\n`,
    `-  Example\n+\n  ${ticks}genui\n  {}\n  ${ticks}\n`,
    `- > ${ticks}genui\n  > {}\n  > ${ticks}\n`,
    `1. Example\n   ${ticks}genui\n   {}\n   ${ticks}\n`,
    `## Heading\n2. Example\n   ${ticks}genui\n   {}\n   ${ticks}\n`,
    `- Nested list\n  - ${ticks}genui\n    {}\n    ${ticks}\n`,
    `- ${ticks}${tick}md\n  ${fence('{}').replaceAll('\n', '\n  ')}\n  ${ticks}${tick}\n`,
    `<!--\n${fence('{}')}\n-->\n`,
    `<div>\n${fence('{}')}\n</div>\n\n`,
    `<custom-tag data-name="value">\n${fence('{}')}\n</custom-tag>\n\n`,
    `Heading\n---\n<custom-tag>\n${fence('{}')}\n\n`,
    `    indented code\n<custom-tag>\n${fence('{}')}\n\n`,
    `foo | bar\n--- | ---\na | b\n<custom-tag>\n${fence('{}')}\n\n`,
    `Paragraph\nA single column\n| --- |\n<custom-tag>\n${fence('{}')}\n\n`,
    `Paragraph\n<custom-tag>\n| --- |\n${fence('{}')}\n\n`,
    `<script>\n\n${fence('{}')}\n</script>\n`,
    `\uFEFF${ticks}${tick}md\n${fence('{}')}\n${ticks}${tick}\n`,
  ])('keeps ordinary, nested and HTML fences inert before resuming at a root fence (%s)', (inert) => {
    const validate = validator()
    const source = inert + fence('{"root":true}')
    expect(splitGenUiMarkdown(source, validate)).toEqual([
      { kind: 'markdown', offset: 0, text: inert },
      { kind: 'ui', offset: inert.length, value: { root: true } },
    ])
    expect(validate).toHaveBeenCalledExactlyOnceWith('{"root":true}\n')
  })

  it('does not end an ordinary or reserved fence on a short, different, indented or decorated closer', () => {
    const inert = `${ticks}${tick}md\n${ticks}\n~~~~\n    ${ticks}${tick}\n${ticks}${tick} info\n${fence('{}')}\n${ticks}${tick}\n`
    const fakeBody = `{}\n${ticks}\n~~~~\n    ${ticks}${tick}\n${ticks}${tick} info\n`
    const validate = vi.fn((body: string) => ({ ok: true, value: body }) as const)
    expect(splitGenUiMarkdown(inert + `${ticks}${tick}genui\n${fakeBody}${ticks}${tick}${tick} \t`, validate)).toEqual([
      { kind: 'markdown', offset: 0, text: inert },
      { kind: 'ui', offset: inert.length, value: fakeBody },
    ])
    expect(validate).toHaveBeenCalledExactlyOnceWith(fakeBody)
  })

  it('lets a list, blockquote or nested fence end on outdent without suppressing root GenUI', () => {
    for (const inert of [`> ${ticks}md\n> example\n`, `- ${ticks}md\n  example\n`, '- item\n\nroot paragraph\n']) {
      const root = inert.endsWith('paragraph\n') ? '  ' + fence('{}') : fence('{}')
      expect(splitGenUiMarkdown(inert + root, validator())).toEqual([
        { kind: 'markdown', offset: 0, text: inert },
        { kind: 'ui', offset: inert.length, value: {} },
      ])
    }
  })

  it('handles EOF, cancel and malformed complete payloads without leaking source', () => {
    const validate = validator()
    const block = fence('{"private":"value"}')
    const stream = createGenUiStream(validate)
    expect(stream.push(block)).toEqual([{ kind: 'pending', offset: 0 }])
    expect(validate).not.toHaveBeenCalled()
    expect(stream.finish('cancel')).toEqual([{ kind: 'fallback', offset: 0, reason: 'cancelled' }])
    expect(stream.finish()).toEqual([])
    expect(stream.push('\nignored')).toEqual([])
    expect(validate).not.toHaveBeenCalled()
    expect(splitGenUiMarkdown(block, validate)).toEqual([{ kind: 'ui', offset: 0, value: { private: 'value' } }])
    expect(splitGenUiMarkdown(block.slice(0, -3), validate)).toEqual([{ kind: 'fallback', offset: 0, reason: 'unclosed' }])
    expect(splitGenUiMarkdown(fence('{"private":') + '\ntext', validate)).toEqual([
      { kind: 'fallback', offset: 0, reason: 'invalid-json' },
      { kind: 'markdown', offset: 25, text: 'text' },
    ])
    expect(splitGenUiMarkdown(ticks + 'genui', validate)).toEqual([{ kind: 'fallback', offset: 0, reason: 'unclosed' }])
    expect(splitGenUiMarkdown(ticks + 'genu', validate)).toEqual([{ kind: 'markdown', offset: 0, text: ticks + 'genu' }])
    expect(validate).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['limit-bytes', () => '🧪'.repeat(GENUI_LIMITS.maxBytes / 4 + 1)],
    ['limit-depth', () => '['.repeat(GENUI_LIMITS.maxDepth + 1)],
    ['limit-string', () => '"' + 'a'.repeat(GENUI_LIMITS.maxString + 1)],
    ['limit-data', () => '[' + '0,'.repeat(GENUI_LIMITS.maxData + 1)],
    ['limit-nodes', () => '{"root":{"children":[' + '{},'.repeat(GENUI_LIMITS.maxNodes)],
  ])('reports %s before close, discards through the true closer and resumes Markdown', (reason, excess) => {
    const validate = validator()
    const stream = createGenUiStream(validate)
    const start = ticks + '`genui\n'
    expect(stream.push(start)).toEqual([{ kind: 'pending', offset: 0 }])
    const body = excess()
    expect(stream.push(body)).toEqual([{ kind: 'fallback', offset: 0, reason }])
    const discarded = `\n${ticks}\n~~~\n${ticks}${tick} not a closer\n${ticks}${tick}\t\n`
    expect(stream.push(discarded + 'after')).toEqual([
      { kind: 'markdown', offset: start.length + body.length + discarded.length, text: 'after' },
    ])
    expect(stream.finish()).toEqual([])
    expect(validate).not.toHaveBeenCalled()
  })

  it('bounds an ambiguous overlong opener without activating anything inside its ordinary fence', () => {
    const validate = validator()
    const stream = createGenUiStream(validate)
    const boundary = ticks + 'genui' + ' '.repeat(GENUI_OPENER_LIMIT - 8)
    expect(stream.push(boundary)).toEqual([])
    const suffix = ` \n${ticks}genui\n{}\n${ticks}\n`
    expect(stream.push(suffix)).toEqual([{ kind: 'markdown', offset: 0, text: boundary + suffix }])
    expect(stream.finish()).toEqual([])
    expect(validate).not.toHaveBeenCalled()
    expect(splitGenUiMarkdown(boundary + '\n{}\n' + ticks, validate)).toEqual([{ kind: 'ui', offset: 0, value: {} }])

    const longRun = tick.repeat(GENUI_OPENER_LIMIT * 4)
    const inert = `${longRun}genui\n${fence('{}')}\n${longRun}\n`
    expect(splitGenUiMarkdown(inert + fence('{}'), validate)).toEqual([
      { kind: 'markdown', offset: 0, text: inert },
      { kind: 'ui', offset: inert.length, value: {} },
    ])
  })

  it('probes large closer suffixes incrementally, distinguishing a true closer from body', () => {
    const source = fence('{}')
    const validate = validator()
    const closerSpaces = ' '.repeat(GENUI_LIMITS.maxBytes * 3)
    const stream = createGenUiStream(validate)
    expect(stream.push(source)).toEqual([{ kind: 'pending', offset: 0 }])
    for (const c of closerSpaces) {
      if (stream.push(c).length) throw new Error('Premature result while a closer remains possible')
    }
    expect(stream.finish()).toEqual([{ kind: 'ui', offset: 0, value: {} }])
    expect(validate).toHaveBeenCalledExactlyOnceWith('{}\n')

    const consume = createGenUiStream(validate)
    expect(consume.push(source + closerSpaces)).toEqual([{ kind: 'pending', offset: 0 }])
    expect(consume.push('x')).toEqual([{ kind: 'fallback', offset: 0, reason: 'limit-bytes' }])
    expect(consume.push('\n' + ticks + '\nafter')).toEqual([
      { kind: 'markdown', offset: source.length + closerSpaces.length + 6, text: 'after' },
    ])
    expect(consume.finish()).toEqual([])
    expect(validate).toHaveBeenCalledTimes(1)
  })

  it('preserves the first body limit when a speculative closer is invalidated later', () => {
    const header = ticks + 'genui\n"partial string\n'
    const candidate = ticks + ' '.repeat(GENUI_LIMITS.maxBytes * 2)
    for (const chunks of [[header + candidate + 'x'], [header, candidate, 'x']]) {
      const validate = validator()
      const stream = createGenUiStream(validate)
      expect(chunks.flatMap(chunk => stream.push(chunk))).toEqual([
        { kind: 'pending', offset: 0 },
        { kind: 'fallback', offset: 0, reason: 'limit-string' },
      ])
      expect(stream.finish()).toEqual([])
      expect(validate).not.toHaveBeenCalled()
    }
  })

  it('keeps processing ordinary prose without revisiting a long transcript', () => {
    const validate = validator()
    const stream = createGenUiStream(validate)
    const prose = 'A fairly long line of ordinary Markdown '.repeat(10_000)
    expect(stream.push(prose)).toEqual([{ kind: 'markdown', offset: 0, text: prose }])
    for (let i = 0; i < 10_000; i++) {
      const patches = stream.push('a')
      if (patches[0]?.kind !== 'markdown' || patches[0].offset !== prose.length + i || patches[0].text !== 'a') {
        throw new Error('Markdown was not emitted as a single append')
      }
    }
    expect(stream.push('\n' + fence('{}') + '\n')).toEqual([
      { kind: 'markdown', offset: prose.length + 10_000, text: '\n' },
      { kind: 'pending', offset: prose.length + 10_001 },
      { kind: 'ui', offset: prose.length + 10_001, value: {} },
    ])
    expect(stream.finish()).toEqual([])
  })
})
