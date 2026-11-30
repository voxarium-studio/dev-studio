import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import schema from '../../../../backend/voxarium_studio/teams/genui/schema.json'
import { splitGenUiMarkdown, validateGenUi } from './index'

it('uses the provider package schema directly and keeps generated types in sync', () => {
  const provider = new URL('../../../../backend/voxarium_studio/teams/genui/schema.json', import.meta.url)
  expect(schema).toEqual(JSON.parse(readFileSync(provider, 'utf8')))
  execFileSync(process.execPath, [fileURLToPath(new URL('./generate-types.mjs', import.meta.url)), '--check'])
})

it('keeps the published chart and calculator example executable', () => {
  const path = new URL('../../../../docs/genui.md', import.meta.url)
  const example = /^\x60{4}markdown\r?\n([\s\S]+?)^\x60{4}\r?$/m.exec(readFileSync(path, 'utf8'))?.[1]
  expect(example).toBeDefined()
  const blocks = splitGenUiMarkdown(example!, validateGenUi)
  expect(blocks.map(block => block.kind)).toEqual(['markdown', 'ui', 'markdown'])
  expect(blocks[1]).toMatchObject({ value: { version: 1, root: { type: 'card', id: 'estimate' } } })
})
