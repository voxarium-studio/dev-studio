// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'

import type { PortSchema } from '@/api/types'
import PortField from './PortField.vue'

vi.mock('@/api/client', () => ({
  api: { tree: (path: string) => Promise.resolve({ path, entries: [] }) },
}))

let app: App | undefined
afterEach(() => {
  app?.unmount()
  app = undefined
  document.body.replaceChildren()
})

function mountField(type: PortSchema['type'], modelValue: unknown) {
  const host = document.createElement('div')
  document.body.append(host)
  const commit = vi.fn()
  const pin = vi.fn()
  const port: PortSchema = {
    id: 'node_input', label: 'Node input', type,
    required: false, default: null, description: 'Configuration value.',
    options: [], accept: [], minimum: null, maximum: null, step: null, connectable: true,
  }
  app = createApp({
    render: () => h(PortField, { port, modelValue, 'onUpdate:modelValue': commit }, {
      actions: () => h('button', { type: 'button', onClick: pin }, 'Pin'),
    }),
  })
  app.mount(host)
  return { host, commit, pin }
}

it('labels a boolean without making its pin action toggle the checkbox', () => {
  const { host, commit, pin } = mountField('boolean', false)
  const checkbox = host.querySelector('input')!
  const label = host.querySelector('label[for]') as HTMLLabelElement
  expect(label.control).toBe(checkbox)
  host.querySelector('button')!.click()
  expect(pin).toHaveBeenCalledOnce()
  expect(commit).not.toHaveBeenCalled()
  label.click()
  expect(commit).toHaveBeenCalledWith(true)
})

it('exposes JSON errors while never committing an invalid draft', async () => {
  const { host, commit } = mountField('json', { sample: true })
  const field = host.querySelector('textarea')!
  const type = (text: string) => {
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  type('{')
  await nextTick()
  expect(field.getAttribute('aria-invalid')).toBe('true')
  expect(field.getAttribute('aria-describedby')?.split(' ')).toHaveLength(2)
  expect(commit).not.toHaveBeenCalled()
  type('{"sample":false}')
  await nextTick()
  expect(field.getAttribute('aria-invalid')).toBe('false')
  expect(commit).toHaveBeenCalledWith({ sample: false })
})

it('dismisses the path dialog on Escape and restores the actual browse trigger', async () => {
  const { host, commit } = mountField('file', '')
  const browse = host.querySelector<HTMLButtonElement>('button[aria-label]')!
  browse.focus()
  browse.click()
  await nextTick()
  await nextTick()
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
  expect(dialog.contains(document.activeElement)).toBe(true)
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
  await nextTick()
  await nextTick()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(document.activeElement).toBe(browse)
  expect(commit).not.toHaveBeenCalled()
})
