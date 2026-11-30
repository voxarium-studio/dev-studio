// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

import { useRunsStore } from '@/stores/runs'
import LogPanel from './LogPanel.vue'

vi.mock('@/i18n', () => ({ t: (key: string) => key }))

let app: ReturnType<typeof createApp> | undefined
afterEach(() => {
  app?.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

it('keeps tab order, selection and focus when the selected node first gets log lines', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const pinia = createPinia()
  const runs = useRunsStore(pinia)
  runs.trackedRunId = 'history-run'
  runs.nodeStatus = { collect: 'success', pack: 'success', verify: 'success' }

  let resolveRead!: () => void
  const deferred = new Promise<void>((resolve) => { resolveRead = resolve })
  const fetchNodeLog = vi.spyOn(runs, 'fetchNodeLog').mockImplementation(async (id) => {
    await deferred
    runs.logs = { ...runs.logs, [id]: [{ stream: 'stdout', line: `output from ${id}` }] }
  })

  app = createApp(LogPanel, { nodeLabels: {} }).use(pinia)
  app.mount(host)
  await nextTick()

  const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const [collect, pack, verify] = tabs()
  const key = (target: HTMLElement, name: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

  collect.focus()
  key(collect, 'ArrowRight')
  await nextTick()
  expect(fetchNodeLog).toHaveBeenCalledWith('pack')
  expect(document.activeElement).toBe(pack)
  expect(pack.getAttribute('aria-selected')).toBe('true')
  expect(collect.tabIndex).toBe(-1)

  resolveRead()
  await deferred
  await nextTick()
  expect(tabs()).toEqual([collect, pack, verify])
  expect(document.activeElement).toBe(pack)
  expect(host.querySelector('[role="tabpanel"]')?.textContent).toContain('output from pack')

  key(pack, 'ArrowRight')
  await nextTick()
  expect(document.activeElement).toBe(verify)
  expect(verify.getAttribute('aria-selected')).toBe('true')
  key(verify, 'Home')
  await nextTick()
  expect(document.activeElement).toBe(collect)
  expect(collect.tabIndex).toBe(0)
})
