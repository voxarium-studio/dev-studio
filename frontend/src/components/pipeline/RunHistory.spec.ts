// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

import RunHistory from './RunHistory.vue'

vi.mock('@/i18n', () => ({ t: (key: string) => key }))

let app: ReturnType<typeof createApp> | undefined
afterEach(() => {
  app?.unmount()
  document.body.replaceChildren()
})

it('closes empty history on Escape from its message or trigger and restores trigger focus', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  app = createApp(RunHistory, { runs: [] })
  app.mount(host)

  const trigger = host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!
  const onEscape = (element: HTMLElement) =>
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))

  trigger.focus()
  trigger.click()
  await nextTick()
  const emptyMessage = host.querySelector<HTMLElement>('[role="menuitem"]')!
  expect(emptyMessage.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(emptyMessage)
  onEscape(emptyMessage)
  await nextTick()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(host.querySelector('[role="menu"]')).toBeNull()
  expect(document.activeElement).toBe(trigger)

  trigger.click()
  await nextTick()
  trigger.focus()
  onEscape(trigger)
  await nextTick()
  expect(host.querySelector('[role="menu"]')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
