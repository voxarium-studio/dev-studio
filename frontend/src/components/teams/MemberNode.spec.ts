// @vitest-environment jsdom
import { createApp, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MemberNode from './MemberNode.vue'

vi.mock('@vue-flow/core', () => ({ Handle: { template: '<span />' }, Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' } }))
vi.mock('@/components/teams/MemberMark.vue', () => ({ default: { template: '<span />' } }))
vi.mock('@/components/ui/ModelSelector.vue', () => ({ default: { template: '<span />' } }))
vi.mock('@/stores/teams', () => ({ useTeamsStore: () => ({ options: [], saveMember: vi.fn() }) }))
vi.mock('@/stores/skills', () => ({ useSkillsStore: () => ({ skills: [] }) }))
vi.mock('@/i18n', () => ({ t: (key: string) => key }))

let app: App
let host: HTMLElement
const onDelete = vi.fn()
const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const item = () => document.querySelector<HTMLButtonElement>('[role="menuitem"]')!

function mountNode(builtin = false, editing = true) {
  onDelete.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(MemberNode, { data: {
    member: { id: 'member-1', name: 'Member', kind: 'agent', builtin, agent_backend: 'codex', model: '', skills: [] },
    active: 0, review: 0, waiting: 0, routesToAnyone: false, editing, onDelete,
  } })
  app.mount(host)
}
async function openMenu() {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })
  host.querySelector('.member')!.dispatchEvent(event)
  await nextTick()
  expect(event.defaultPrevented).toBe(true)
  expect(menu()).not.toBeNull()
}
afterEach(() => { app.unmount(); host.remove() })

describe('MemberNode context menu', () => {
  it('opens on right click and Delete calls onDelete with the member id', async () => {
    mountNode()
    await openMenu()
    expect(item().textContent).toContain('common.delete')
    item().click()
    await nextTick()
    expect(onDelete).toHaveBeenCalledExactlyOnceWith('member-1')
    expect(menu()).toBeNull()
  })

  it('closes on Escape without deleting', async () => {
    mountNode()
    await openMenu()
    item().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await nextTick()
    expect(menu()).toBeNull()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it.each([{ builtin: true, editing: true }, { builtin: false, editing: false }])(
    'does not delete a builtin or locked member ($builtin, $editing)', async ({ builtin, editing }) => {
      mountNode(builtin, editing)
      await openMenu()
      expect(item().disabled).toBe(true)
      item().click()
      expect(onDelete).not.toHaveBeenCalled()
    },
  )

  it('does not render a Settings button on the card', () => {
    mountNode()
    expect(host.querySelectorAll('button')).toHaveLength(0)
  })
})
