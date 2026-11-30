import { describe, expect, it } from 'vitest'

import { createGenUiStream, GENUI_TYPES, splitGenUiMarkdown, validateGenUi, walkGenUi } from '@/lib/genui'

import { fallbackFixtures, galleryText, replayChunks, replaySnapshots } from './fixtures'

describe('GenUI showcase fixtures', () => {
  it('covers the entire catalog in a mixed assistant response', () => {
    const segments = splitGenUiMarkdown(galleryText, validateGenUi)
    expect(segments.map(segment => segment.kind)).toEqual(['markdown', 'ui', 'markdown', 'ui', 'markdown', 'ui', 'markdown'])
    const types = new Set(segments.flatMap(segment => segment.kind === 'ui'
      ? [...walkGenUi(segment.value.root)].map(node => node.type)
      : []))
    expect(types).toEqual(new Set(GENUI_TYPES))
    expect(segments.reduce((prose, segment) => segment.kind === 'markdown' ? prose + segment.text : prose, '')).toContain('```text\nHarbor.rc07: cache hit\n```')
  })

  it('keeps the nested controls pending until the replay receives a complete closing line', () => {
    const stream = createGenUiStream(validateGenUi)
    const patches = replayChunks.map(chunk => stream.push(chunk).filter(patch => patch.kind !== 'markdown'))
    expect(patches.map(stage => stage.map(patch => patch.kind))).toEqual([
      [], [], ['pending'], [], ['ui'], [], ['pending', 'fallback'],
    ])
    expect(patches[2][0].offset).toBe(patches[4][0].offset)
    expect(replaySnapshots.at(-1)).toBe(replayChunks.join(''))
    expect(stream.finish()).toEqual([])
  })

  it.each(fallbackFixtures)('produces the $id fallback', ({ reason, text }) => {
    if (reason === 'cancelled') {
      const stream = createGenUiStream(validateGenUi)
      expect(stream.push(text)).toEqual([{ kind: 'pending', offset: 0 }])
      expect(stream.finish('cancel')).toEqual([{ kind: 'fallback', offset: 0, reason }])
      return
    }
    expect(splitGenUiMarkdown(text, validateGenUi)).toEqual([{ kind: 'fallback', offset: 0, reason }])
  })
})
