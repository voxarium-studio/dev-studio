// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AiTaskDispatchError, createAiAssignmentTask, loadAiAssignments, type AiAssignment } from '@/api/ai-access'
import TaskComposerDialog from './TaskComposerDialog.vue'

const createLocal = vi.hoisted(() => vi.fn())
vi.mock('@/stores/teams', () => ({
  useTeamsStore: () => ({
    members: [], assignableFrom: () => [], isHuman: () => false, memberById: new Map(),
    busy: false, createTask: createLocal,
  }),
}))
vi.mock('@/api/ai-access', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/api/ai-access')>(),
  loadAiAssignments: vi.fn(), createAiAssignmentTask: vi.fn(),
}))
vi.mock('./MemberSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./DependencyPicker.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./RunOverrides.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./TaskWritePaths.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/ui/AttachmentPicker.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('@/components/ui/ModalDialog.vue', () => ({ default: { template: '<section><slot /></section>' } }))

const target = { server_instance_id: 'remote', executor_registration_id: 'first-pc', export_id: 'export',
  persistent_id: 'project', storage_epoch: 'storage', export_revision: 2 }
const remote: AiAssignment = {
  key: 'target-one', source: 'Shared Name', memberName: 'Dev', teamName: 'Team', teamId: 'team', memberId: 'dev',
  consumer: { registration_id: 'mine', project_id: 'project', storage_epoch: 'storage' },
  grantId: 'grant', grantRevision: 3, executorEpoch: 'lease', canStart: true, target,
}
const duplicate = { ...remote, key: 'target-two', grantId: 'second-grant',
  target: { ...target, executor_registration_id: 'second-pc' } }
let app: App | undefined
let root: HTMLDivElement
const close = vi.fn()
async function flush() {
  for (let index = 0; index < 8; index++) { await Promise.resolve(); await nextTick() }
}
async function mount() {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(TaskComposerDialog, { assigneeId: 'dev', onClose: close }) })
  app.mount(root)
  await flush()
}
function input(query: string, value: string, event = 'input') {
  const element = root.querySelector<HTMLInputElement>(query)!
  element.value = value
  element.dispatchEvent(new Event(event, { bubbles: true }))
}
const sourceSelect = '[data-testid="task-execution-source"]'
const start = () => root.querySelector<HTMLButtonElement>('[data-testid="task-start-remote"]')!

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(loadAiAssignments).mockResolvedValue([remote, duplicate])
  vi.mocked(createAiAssignmentTask).mockResolvedValue({ draftId: 'created-task', started: true })
})
afterEach(() => {
  app?.unmount()
  root?.remove()
})

it('local creation never dispatches a Remote AI command', async () => {
  await mount()
  input('input[placeholder]', 'Local draft')
  await flush()
  root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
  await flush()
  expect(createLocal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Local draft', assigneeId: 'dev' }))
  expect(createAiAssignmentTask).not.toHaveBeenCalled()
})

it('selects duplicate-looking remote names by identity and sends a single explicit Start without creating locally', async () => {
  await mount()
  const options = Array.from(root.querySelectorAll(`${sourceSelect} option`))
  expect(options[1].textContent).toContain('first-pc')
  expect(options[2].textContent).toContain('second-pc')
  input(sourceSelect, duplicate.key, 'change')
  await flush()
  input('input[placeholder]', 'Remote draft')
  input('textarea', 'Executes on the second PC')
  await flush()
  start().click()
  start().click()
  await flush()
  expect(createAiAssignmentTask).toHaveBeenCalledExactlyOnceWith(duplicate,
    expect.objectContaining({ title: 'Remote draft', brief: 'Executes on the second PC' }), true, expect.any(Function))
  expect(createLocal).not.toHaveBeenCalled()
  expect(root.textContent).toContain('created-task')
})

it('keeps a lost Start outcome visible and does not offer to retry or fall back locally', async () => {
  vi.mocked(createAiAssignmentTask).mockRejectedValueOnce(new AiTaskDispatchError('network', true, 'remote-draft', 'receipt-id'))
  await mount()
  input(sourceSelect, remote.key, 'change')
  input('input[placeholder]', 'Remote draft')
  input('textarea', 'Brief')
  await flush()
  start().click()
  await flush()
  expect(root.querySelector('[role="alert"]')?.textContent).toContain('remote-draft')
  expect(root.querySelector('[role="alert"]')?.textContent).toContain('receipt-id')
  expect(start()).toBeNull()
  expect(root.querySelector('button[type="submit"]')).toBeNull()
  expect(createLocal).not.toHaveBeenCalled()
})

it('a stale remembered source stays selected and disables submission until another source is explicitly chosen', async () => {
  vi.mocked(createAiAssignmentTask).mockRejectedValueOnce(new AiTaskDispatchError('stale_target', false, null))
  await mount()
  input(sourceSelect, remote.key, 'change')
  input('input[placeholder]', 'Remote draft')
  input('textarea', 'Brief')
  await flush()
  start().click()
  await flush()
  expect(root.querySelector<HTMLSelectElement>(sourceSelect)?.value).toBe(remote.key)
  expect(root.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
  expect(createLocal).not.toHaveBeenCalled()
})
