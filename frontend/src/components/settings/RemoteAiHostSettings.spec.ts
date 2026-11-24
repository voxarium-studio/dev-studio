// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import RemoteAiAccessSettings from './RemoteAiAccessSettings.vue'

vi.mock('@/api/client', () => ({ api: { projectRemote: vi.fn(async () => null) } }))
vi.mock('@/api/remote', () => ({ createRemoteApiClient: () => ({ listServers: vi.fn() }) }))
vi.mock('@/session/project-session', async (importOriginal) => {
  const module = await importOriginal<typeof import('@/session/project-session')>()
  const rendererSession = new module.ProjectSession('project-test')
  rendererSession.bind({ project_id: 'project-test', epoch: 'runtime-epoch' })
  return { ...module, rendererSession }
})

const path = '/api/projects/project-test/ai-access/host'
const off = { enabled: false, confirmed: true, pending: false, name: null }
const on = { enabled: true, confirmed: true, pending: false, name: 'PC One' }
const shares = {
  export_id: 'exact-export', export_revision: 7,
  sessions: [{ id: 'session-one', name: 'Same name' }, { id: 'session-two', name: 'Same name' }],
  devices: [{ id: 'device-one', name: 'Same Android' }, { id: 'device-two', name: 'Same Android' }],
}
let app: App | undefined
let root: HTMLDivElement

afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.unstubAllGlobals()
})

async function flush() {
  for (let index = 0; index < 28; index++) { await Promise.resolve(); await nextTick() }
}
async function mount() {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(RemoteAiAccessSettings, { project: true }) })
  app.mount(root)
  await flush()
}
async function click(id: string) {
  const button = root.querySelector<HTMLButtonElement>(`[data-testid="ai-owner-${id}"]`)
  expect(button, id).not.toBeNull()
  expect(button!.disabled).toBe(false)
  button!.click()
  await flush()
}
async function select(id: string, value: string) {
  const element = root.querySelector<HTMLSelectElement>(`[data-testid="ai-owner-${id}"]`)!
  element.value = value
  element.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}
function mockHost(lost = false) {
  let status: typeof off | typeof on = off
  let currentShares: Record<string, unknown>[] = []
  const hostCalls: [string, string, unknown][] = []
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const payload = init?.body ? JSON.parse(String(init.body)) : undefined
    if (url === '/api/ai-access/registrations') return Response.json({ registrations: [] })
    if (url === '/api/ai-access/exports') return Response.json({ exports: [] })
    hostCalls.push([url, method, payload])
    if (url === path) {
      if (method === 'GET') return Response.json(status)
      status = payload.enabled ? on : off
      if (lost) throw new Error('connection closed after upload')
      return Response.json(status)
    }
    if (url !== `${path}/producer`) throw new Error('unscoped route')
    if (method === 'PUT') currentShares = [{
      session_id: payload.session_id, registration_id: payload.registration_id, state: payload.enabled ? 'active' : 'inactive',
    }]
    return Response.json({ ...shares, shares: currentShares })
  })
  vi.stubGlobal('fetch', fetch)
  return hostCalls
}

it('opens hosting with one explicit click and requires a separate exact Producer consent', async () => {
  const calls = mockHost()
  await mount()
  expect(calls).toEqual([[path, 'GET', undefined]])
  expect(root.querySelectorAll('[role="switch"]')).toHaveLength(1)
  await click('host-toggle')
  expect(calls.at(-1)).toEqual([path, 'PUT', { enabled: true }])
  expect(root.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true')
  await click('producer-load')
  await select('producer-session', 'session-two')
  await select('producer-device', 'device-one')
  expect(calls.filter(([, method]) => method === 'PUT')).toHaveLength(1)
  await click('producer-allow')
  await click('producer-revoke')
  const exact = { export_id: shares.export_id, expected_revision: 7, session_id: 'session-two', registration_id: 'device-one' }
  expect(calls.filter(([, method]) => method === 'PUT')).toEqual([
    [path, 'PUT', { enabled: true }],
    [`${path}/producer`, 'PUT', { ...exact, enabled: true, include_plan: true }],
    [`${path}/producer`, 'PUT', { ...exact, enabled: false }],
  ])
  await click('host-toggle')
  expect(calls.at(-1)).toEqual([path, 'PUT', { enabled: false }])
  expect(root.querySelector('[data-testid="ai-owner-producer-load"]')).toBeNull()
})

it('reads back an ambiguous host write once without replaying it or opening Producer', async () => {
  const calls = mockHost(true)
  await mount()
  await click('host-toggle')
  expect(calls).toEqual([[path, 'GET', undefined], [path, 'PUT', { enabled: true }], [path, 'GET', undefined]])
  expect(root.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true')
})
