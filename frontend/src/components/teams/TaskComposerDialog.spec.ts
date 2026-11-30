// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { createApp, h, nextTick, reactive, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AiTaskDispatchError, createAiAssignmentTask, loadAiAssignments, type AiAssignment } from '@/api/ai-access'
import type { UploadedAttachment } from '@/api/client'
import { t } from '@/i18n'
import { useTaskComposerStore } from '@/stores/task-composer'
import TaskComposerDialog from './TaskComposerDialog.vue'
import TaskLauncher from './TaskLauncher.vue'

const createLocal = vi.fn<() => Promise<void>>()
const loadTeams = vi.fn<() => Promise<void>>()
const subscribe = vi.fn()
const members = [
  { id: 'dev', name: 'Dev', kind: 'agent' },
  { id: 'artist', name: 'Artist', kind: 'agent' },
  { id: 'lead', name: 'Lead', kind: 'human' },
]
const team = { id: 'team' }
const teams = reactive({
  team: team as typeof team | null,
  members,
  assignableFrom: (actor: string | null) => teams.members.filter(member => member.id !== actor),
  isHuman: (id: string | null) => members.some(member => member.id === id && member.kind === 'human'),
  memberById: new Map(members.map(member => [member.id, member])),
  busy: false,
  loading: false,
  error: null as string | null,
  createTask: createLocal,
  load: loadTeams,
  subscribe,
})
vi.mock('@/stores/teams', () => ({ useTeamsStore: () => teams }))
vi.mock('@/api/ai-access', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/api/ai-access')>(),
  loadAiAssignments: vi.fn(), createAiAssignmentTask: vi.fn(),
}))
vi.mock('./MemberSelect.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./DependencyPicker.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./RunOverrides.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./TaskWritePaths.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./RequiredContextEditor.vue', () => ({ default: {
  props: ['skills', 'documents'],
  emits: ['update:skills', 'update:documents'],
  template: `<div data-testid="required-context">
    <button type="button" data-testid="pick-skill" @click="$emit('update:skills', ['project:review'])">{{ skills.join(', ') }}</button>
    <button type="button" data-testid="pick-document" @click="$emit('update:documents', ['guides/art.md'])">{{ documents.join(', ') }}</button>
  </div>`,
} }))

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
let composer: ReturnType<typeof useTaskComposerStore>
async function flush() {
  for (let index = 0; index < 8; index++) { await Promise.resolve(); await nextTick() }
}
async function mount(assignee?: string, open = true) {
  root = document.createElement('div')
  document.body.append(root)
  const pinia = createPinia()
  app = createApp({
    render: () => [
      h('button', { 'data-testid': 'board-new-task', onClick: () => composer.show() }, t('tasks.newTask')),
      h(TaskLauncher),
      composer.isOpen ? h(TaskComposerDialog) : null,
    ],
  })
  app.use(pinia)
  composer = useTaskComposerStore(pinia)
  if (open) composer.show(assignee)
  app.mount(root)
  await flush()
}
const dialog = () => document.querySelector<HTMLElement>('.vxs-veil:not(.vxs-leaving) [role="dialog"]')
const titleInput = 'input[placeholder]'
const sourceSelect = '[data-testid="task-execution-source"]'
const requiredContext = () => dialog()?.querySelector('[data-testid="required-context"]') ?? null
const start = () => dialog()?.querySelector<HTMLButtonElement>('[data-testid="task-start-remote"]') ?? null
const submit = () => dialog()?.querySelector<HTMLButtonElement>('button[type="submit"]') ?? null
const launcher = () => root.querySelector<HTMLButtonElement>(`button[aria-label="${t('tasks.newTask')}"]`)!
const boardButton = () => root.querySelector<HTMLButtonElement>('[data-testid="board-new-task"]')!
function input(query: string, value: string, event = 'input') {
  const element = dialog()!.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(query)!
  element.value = value
  element.dispatchEvent(new Event(event, { bubbles: true }))
}
function closeWithButton() {
  dialog()!.querySelector<HTMLButtonElement>(`button[aria-label="${t('common.close')}"]`)!.click()
}

it('opts only the local filled submit into the press shape without enabling an empty draft', async () => {
  await mount()
  expect(submit()?.matches('.vxs-btn--filled.vxs-btn--shape-press:disabled')).toBe(true)
  expect(dialog()?.querySelectorAll('.vxs-btn--shape-press')).toHaveLength(1)
  expect(createLocal).not.toHaveBeenCalled()
})

it('reveals the whole keyboard-focused brief in the form scroller, not the modal', async () => {
  await mount()
  const panel = dialog()!
  const body = panel.querySelector('fieldset')!.parentElement!
  const brief = body.querySelector('textarea')!
  body.getBoundingClientRect = () => new DOMRect(0, 100, 400, 320)
  brief.getBoundingClientRect = () => new DOMRect(8, 360, 370, 200)
  brief.focus()
  await nextTick()
  expect(document.activeElement).toBe(brief)
  expect(body.scrollTop).toBe(144)
  expect(panel.scrollTop).toBe(0)
})
const attachment: UploadedAttachment = {
  name: 'notes.txt', path: '.voxarium_studio/assets/notes.txt', size: 4,
  media_type: 'text/plain', image: false, reference: 'attachment-ref',
}
const localDraft = {
  title: 'Local draft', brief: 'Brief for the artist', writePaths: 'src/example.txt\nart/icons/*',
  assigneeId: 'artist', createdBy: 'lead', dependsOn: ['task-prerequisite'], autoStart: false,
  requiredSkills: ['project:review'], requiredDocuments: ['guides/art.md'],
  model: 'test-model', backend: 'codex', effort: 'high',
}
const remoteDraft = { title: 'Remote draft', brief: 'Executes on another PC', writePaths: 'src/example.txt' }

function fillLocalDraft() {
  input(titleInput, localDraft.title)
  input('textarea', localDraft.brief)
  dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
  // Child controls are stubbed; their v-model fields still belong to this draft.
  const { writePaths, assigneeId, createdBy, dependsOn, model, backend, effort } = localDraft
  Object.assign(composer.form, { writePaths, assigneeId, createdBy, dependsOn: [...dependsOn], model, backend, effort })
  requiredContext()!.querySelector<HTMLButtonElement>('[data-testid="pick-skill"]')!.click()
  requiredContext()!.querySelector<HTMLButtonElement>('[data-testid="pick-document"]')!.click()
  composer.attachments = [attachment]
}
function fillRemoteDraft(key = remote.key) {
  input(sourceSelect, key, 'change')
  input(titleInput, remoteDraft.title)
  input('textarea', remoteDraft.brief)
  composer.form.writePaths = remoteDraft.writePaths
}
function expectBlankDraft() {
  expect(composer.form).toEqual({
    title: '', brief: '', writePaths: '', assigneeId: null, createdBy: null,
    requiredSkills: [], requiredDocuments: [],
    dependsOn: [], autoStart: true, model: null, backend: null, effort: null,
  })
  expect(composer.attachments).toEqual([])
  expect(composer.sourceKey).toBe('')
}

beforeEach(() => {
  vi.resetAllMocks()
  Object.assign(teams, { team, members, busy: false, loading: false, error: null })
  createLocal.mockResolvedValue(undefined)
  loadTeams.mockResolvedValue(undefined)
  vi.mocked(loadAiAssignments).mockResolvedValue([remote, duplicate])
  vi.mocked(createAiAssignmentTask).mockResolvedValue({ draftId: 'created-task', started: true })
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  // Settle ModalDialog's inert exit overlays without waiting on animation timers in jsdom.
  document.querySelectorAll('.vxs-leaving').forEach(node => node.dispatchEvent(new Event('animationend')))
})

it('keeps the same complete draft when the board and corner launcher reopen the dialog', async () => {
  await mount(undefined, false)
  expect(dialog()).toBeNull()
  boardButton().click()
  await flush()
  fillLocalDraft()
  await flush()

  for (const reopen of [launcher, boardButton, launcher]) {
    const previousDialog = dialog()!
    dialog()!.querySelector(titleInput)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(dialog()).toBeNull()
    expect(launcher().getAttribute('aria-expanded')).toBe('false')

    reopen().click()
    await flush()
    expect(dialog()).not.toBeNull()
    expect(dialog()).not.toBe(previousDialog)
    expect(launcher().getAttribute('aria-expanded')).toBe('true')
    expect(dialog()!.querySelector<HTMLInputElement>(titleInput)?.value).toBe(localDraft.title)
    expect(dialog()!.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe(localDraft.brief)
    expect(dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false)
    expect(requiredContext()?.textContent).toContain(localDraft.requiredSkills[0])
    expect(requiredContext()?.textContent).toContain(localDraft.requiredDocuments[0])
    expect(composer.form).toEqual(localDraft)
    expect(composer.attachments).toEqual([attachment])
  }
})

it('guards local creation until a team is loaded and the assignee is allowed', async () => {
  teams.team = null
  teams.members = []
  await mount('artist')
  input(titleInput, 'From a page without the board')
  await flush()
  expect(subscribe).toHaveBeenCalledOnce()
  expect(loadTeams).toHaveBeenCalledOnce()
  expect(submit()?.disabled).toBe(true)
  expect(composer.form.assigneeId).toBe('artist')

  teams.team = team
  teams.members = members.filter(member => member.id !== 'artist')
  await flush()
  expect(submit()?.disabled).toBe(true)
  expect(createLocal).not.toHaveBeenCalled()

  teams.members = members
  await flush()
  expect(submit()?.disabled).toBe(false)
})

it('submits the local draft without dispatching a Remote AI command and opens a fresh draft next time', async () => {
  await mount('artist')
  const attachmentsRow = requiredContext()!.parentElement!
  expect(attachmentsRow.querySelector('button')?.textContent).toContain(t('attachments.add'))
  fillLocalDraft()
  await flush()
  submit()!.click()
  await flush()
  expect(createLocal).toHaveBeenCalledExactlyOnceWith({
    title: localDraft.title, brief: localDraft.brief, assigneeId: 'artist', createdBy: 'lead',
    dependsOn: ['task-prerequisite'], autoStart: false, writePaths: ['src/example.txt', 'art/icons/*'],
    requiredSkills: localDraft.requiredSkills, requiredDocuments: localDraft.requiredDocuments,
    attachments: [attachment.reference], model: 'test-model', agent_backend: 'codex', effort: 'high',
  })
  expect(createAiAssignmentTask).not.toHaveBeenCalled()
  expect(dialog()).toBeNull()
  expectBlankDraft()

  launcher().click()
  await flush()
  expect(dialog()!.querySelector<HTMLInputElement>(titleInput)?.value).toBe('')
  expect(composer.form.assigneeId).toBe('dev')
})

it('preserves the local draft when creation fails and the dialog is dismissed', async () => {
  createLocal.mockImplementationOnce(async () => {
    teams.error = 'Local creation failed'
    throw new Error(teams.error)
  })
  await mount()
  fillLocalDraft()
  await flush()
  submit()!.click()
  await flush()
  expect(dialog()?.textContent).toContain('Local creation failed')
  expect(submit()?.disabled).toBe(false)

  closeWithButton()
  await flush()
  expect(dialog()).toBeNull()
  launcher().click()
  await flush()
  expect(dialog()?.textContent).not.toContain('Local creation failed')
  expect(composer.form).toEqual(localDraft)
  expect(composer.attachments).toEqual([attachment])
})

it.each(['retry', 'moved', 'moved and blurred', 'busy'] as const)('puts focus in the right place after a refused local Create (%s)', async outcome => {
  let reject!: () => void
  createLocal.mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { reject = resolve })
    teams.error = 'Service unavailable (503)'
    if (outcome === 'busy') teams.busy = true
    throw new Error(teams.error)
  })
  await mount()
  fillLocalDraft()
  await flush()
  const button = submit()!
  button.focus()
  button.click()
  await flush()
  expect(button.disabled).toBe(true)
  // jsdom does not implement Chromium's focus reset when a button becomes disabled.
  button.blur()
  await flush()
  expect(document.activeElement).toBe(dialog())
  const other = dialog()!.querySelector<HTMLElement>('footer input')!
  if (outcome.startsWith('moved')) other.focus()
  if (outcome === 'moved and blurred') {
    other.blur()
    await flush()
  }
  reject()
  await flush()
  expect(createLocal).toHaveBeenCalledTimes(1)
  const error = dialog()?.querySelector('[role="alert"]')
  expect(error?.textContent).toContain('503')
  const expected = { retry: button, moved: other, 'moved and blurred': dialog(), busy: error }
  expect(document.activeElement).toBe(expected[outcome])
})

it.each([
  ['pick-skill', 'requiredSkills', 'project:review'],
  ['pick-document', 'requiredDocuments', 'guides/art.md'],
] as const)('blocks both Remote AI actions for a project-local selection from %s without clearing it', async (picker, field, value) => {
  await mount()
  requiredContext()!.querySelector<HTMLButtonElement>(`[data-testid="${picker}"]`)!.click()
  fillRemoteDraft()
  await flush()

  expect(requiredContext()).toBeNull()
  expect(composer.form[field]).toEqual([value])
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(t('aiAccess.assignment.localInputs'))
  expect(submit()?.disabled).toBe(true)
  expect(start()?.disabled).toBe(true)
  submit()!.click()
  start()!.click()
  dialog()!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flush()
  expect(createAiAssignmentTask).not.toHaveBeenCalled()
  expect(createLocal).not.toHaveBeenCalled()

  input(sourceSelect, '', 'change')
  await flush()
  expect(requiredContext()?.textContent).toContain(value)
  expect(submit()?.disabled).toBe(false)

  composer.form[field] = []
  input(sourceSelect, remote.key, 'change')
  await flush()
  expect(dialog()?.querySelector('[role="alert"]')).toBeNull()
  expect(submit()?.disabled).toBe(false)
  expect(start()?.disabled).toBe(false)
})

it('selects duplicate-looking remote names by identity and sends a single explicit Start without creating locally', async () => {
  await mount()
  const options = Array.from(dialog()!.querySelectorAll(`${sourceSelect} option`))
  expect(options[1].textContent).toContain('first-pc')
  expect(options[2].textContent).toContain('second-pc')
  fillRemoteDraft(duplicate.key)
  await flush()
  start()!.click()
  start()!.click()
  await flush()
  expect(createAiAssignmentTask).toHaveBeenCalledExactlyOnceWith(duplicate,
    expect.objectContaining({ title: remoteDraft.title, brief: remoteDraft.brief, write_paths: [remoteDraft.writePaths] }),
    true, expect.any(Function))
  expect(createLocal).not.toHaveBeenCalled()
  expect(dialog()?.textContent).toContain('created-task')
  expect(submit()).toBeNull()
  expect(composer.form).toMatchObject(remoteDraft)
  expect(composer.sourceKey).toBe(duplicate.key)

  closeWithButton()
  await flush()
  expect(dialog()).toBeNull()
  expectBlankDraft()
  boardButton().click()
  await flush()
  expect(dialog()?.textContent).not.toContain('created-task')
  expect(dialog()!.querySelector<HTMLSelectElement>(sourceSelect)?.value).toBe('')
})

it('keeps a lost Start outcome visible and does not offer to retry or fall back locally', async () => {
  vi.mocked(createAiAssignmentTask).mockRejectedValueOnce(new AiTaskDispatchError('network', true, 'remote-draft', 'receipt-id'))
  await mount()
  fillRemoteDraft()
  await flush()
  start()!.click()
  await flush()
  expect(dialog()!.querySelector('[role="alert"]')?.textContent).toContain('remote-draft')
  expect(dialog()!.querySelector('[role="alert"]')?.textContent).toContain('receipt-id')
  expect(start()).toBeNull()
  expect(submit()).toBeNull()
  expect(createLocal).not.toHaveBeenCalled()
  expect(composer.form).toMatchObject(remoteDraft)

  closeWithButton()
  await flush()
  expect(dialog()).toBeNull()
  expectBlankDraft()
})

it('keeps a retryable remote draft and its source after dismissing the error', async () => {
  vi.mocked(createAiAssignmentTask).mockRejectedValueOnce(new AiTaskDispatchError('busy', false, null))
  await mount()
  fillRemoteDraft()
  await flush()
  submit()!.click()
  await flush()
  expect(dialog()!.querySelector('[role="alert"]')).not.toBeNull()
  expect(submit()?.disabled).toBe(false)

  closeWithButton()
  await flush()
  expect(dialog()).toBeNull()
  launcher().click()
  await flush()
  expect(dialog()!.querySelector('[role="alert"]')).toBeNull()
  expect(dialog()!.querySelector<HTMLSelectElement>(sourceSelect)?.value).toBe(remote.key)
  expect(composer.form).toMatchObject(remoteDraft)
  expect(composer.sourceKey).toBe(remote.key)
  expect(submit()?.disabled).toBe(false)
  expect(createAiAssignmentTask).toHaveBeenCalledOnce()
  expect(createLocal).not.toHaveBeenCalled()
})

it('a stale remembered source stays selected and disables submission until another source is explicitly chosen', async () => {
  vi.mocked(createAiAssignmentTask).mockRejectedValueOnce(new AiTaskDispatchError('stale_target', false, null))
  await mount()
  fillRemoteDraft()
  await flush()
  start()!.click()
  await flush()
  expect(dialog()!.querySelector<HTMLSelectElement>(sourceSelect)?.value).toBe(remote.key)
  expect(submit()?.disabled).toBe(true)
  input(sourceSelect, duplicate.key, 'change')
  await flush()
  expect(submit()?.disabled).toBe(false)
  expect(createLocal).not.toHaveBeenCalled()
})
