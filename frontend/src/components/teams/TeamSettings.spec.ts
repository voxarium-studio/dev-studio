// @vitest-environment jsdom
import { createApp, nextTick, reactive, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { SettingsUpdate } from '@/api/types'
import TeamSettings from './TeamSettings.vue'

const { updateSettings } = vi.hoisted(() => ({ updateSettings: vi.fn() }))
const session = reactive({ project: { config: { teams: {} as SettingsUpdate['teams'] } } })

vi.mock('@/api/client', () => ({ api: { updateSettings } }))
vi.mock('@/stores/session', () => ({ useSessionStore: () => session }))
vi.mock('@/stores/teams', () => ({ useTeamsStore: () => ({ options: null }) }))
vi.mock('@/components/settings/AgentPrompts.vue', () => ({ default: { render: () => null } }))
vi.mock('./RequiredContextEditor.vue', () => ({ default: { render: () => null } }))

let app: App
let root: HTMLDivElement

function mount(limit?: number | null) {
  session.project.config = { teams: limit === undefined ? {} : { context_window_limit: limit } }
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(TeamSettings)
  app.mount(root)
}

const toggle = () => root.querySelector<HTMLInputElement>('input[type="checkbox"]')!
const limitInput = () => root.querySelector<HTMLInputElement>('input[min="1024"]')

async function editLimit(value: string) {
  const input = limitInput()!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

beforeEach(() => {
  vi.useFakeTimers()
  updateSettings.mockReset()
  updateSettings.mockImplementation(async (patch: SettingsUpdate) => ({
    teams: { ...session.project.config.teams, ...patch.teams },
  }))
})

afterEach(async () => {
  app.unmount()
  root.remove()
  await vi.runAllTimersAsync()
  vi.useRealTimers()
})

it.each([undefined, null])('leaves the override off without writing for a saved value of %s', async (limit) => {
  mount(limit)
  expect(toggle().checked).toBe(false)
  expect(limitInput()).toBeNull()
  await vi.runAllTimersAsync()
  expect(updateSettings).not.toHaveBeenCalled()
})

it('enables the override, debounces a numeric edit, and disables it with explicit null', async () => {
  mount(null)
  toggle().click()
  await vi.advanceTimersByTimeAsync(0)
  expect(updateSettings).toHaveBeenNthCalledWith(1, { teams: { context_window_limit: 100_000 } })

  await editLimit('4080')
  await vi.advanceTimersByTimeAsync(300)
  await editLimit('4096')
  await vi.advanceTimersByTimeAsync(599)
  expect(updateSettings).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(updateSettings).toHaveBeenNthCalledWith(2, { teams: { context_window_limit: 4096 } })

  await editLimit('8192')
  toggle().click()
  await vi.runAllTimersAsync()
  expect(updateSettings).toHaveBeenCalledTimes(3)
  expect(updateSettings).toHaveBeenNthCalledWith(3, { teams: { context_window_limit: null } })
  expect(limitInput()).toBeNull()
})

it('shows a saved limit and cancels a queued edit when the draft becomes invalid', async () => {
  mount(2048)
  expect(toggle().checked).toBe(true)
  expect(limitInput()?.value).toBe('2048')
  await editLimit('4096')
  for (const value of ['', '1023', '1024.5', '100000001']) {
    await editLimit(value)
    expect(limitInput()?.getAttribute('aria-invalid')).toBe('true')
    await vi.runAllTimersAsync()
    expect(updateSettings).not.toHaveBeenCalled()
  }
  await editLimit('1024')
  expect(limitInput()?.getAttribute('aria-invalid')).toBe('false')
  await vi.runAllTimersAsync()
  expect(updateSettings).toHaveBeenNthCalledWith(1, { teams: { context_window_limit: 1024 } })
  await editLimit('100000000')
  await vi.runAllTimersAsync()
  expect(updateSettings).toHaveBeenNthCalledWith(2, { teams: { context_window_limit: 100_000_000 } })
})

it('retries writing null when disabling fails', async () => {
  mount(4096)
  updateSettings.mockRejectedValueOnce(new Error('Save failed'))
  toggle().click()
  await vi.runAllTimersAsync()
  expect(session.project.config.teams?.context_window_limit).toBe(4096)
  expect(root.querySelector('[role="alert"]')?.textContent).toBe('Save failed')

  root.querySelector<HTMLButtonElement>('button')!.click()
  await vi.runAllTimersAsync()
  expect(updateSettings).toHaveBeenCalledTimes(2)
  expect(session.project.config.teams?.context_window_limit).toBeNull()
  expect(root.querySelector('[role="alert"]')).toBeNull()
})
