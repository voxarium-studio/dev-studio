// @vitest-environment jsdom
import { Editor, type Content } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, shallowRef } from 'vue'

import SelectionToolbar from '@/components/docs/SelectionToolbar.vue'
import { t } from '@/i18n'
import type { PmNode } from '@/lib/md/prosemirror'
import { createExtensions } from './extensions'
import { createSlashState } from './slash-menu'
import { useSelectionToolbar } from './use-selection-toolbar'

const cleanups: Array<() => void> = []
afterEach(() => cleanups.splice(0).reverse().forEach((cleanup) => cleanup()))

function mountEditor(content: Content, editable = true): Editor {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = new Editor({ element, editable, extensions: createExtensions({ slash: createSlashState() }), content })
  cleanups.push(() => { editor.destroy(); element.remove() })
  return editor
}

it('decorates only the generated checklist control and leaves false, true and plain Markdown items distinct', async () => {
  const editor = mountEditor({
    type: 'doc',
    content: [{
      type: 'taskList',
      content: [false, true, null].map((checked, index) => ({
        type: 'taskItem',
        attrs: { checked },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: `Item ${index + 1}` }] }],
      })),
    }],
  })
  const boxes = [...editor.view.dom.querySelectorAll<HTMLInputElement>('input.vxs-check')]
  expect(boxes.map((box) => box.getAttribute('aria-label'))).toEqual(['Item 1', 'Item 2', 'Item 3'])
  expect(boxes.map((box) => box.checked)).toEqual([false, true, false])
  const getStates = () => (editor.getJSON() as PmNode).content?.[0].content?.map((item) => item.attrs?.checked)
  expect(getStates()).toEqual([false, true, null])

  // Native click is the activation event used by Space as well as a pointer click.
  boxes[0].click()
  expect(getStates()).toEqual([true, true, null])

  editor.setEditable(false, false)
  await Promise.resolve()
  expect(boxes.every((box) => box.disabled)).toBe(true)
  boxes[0].click()
  expect(getStates()).toEqual([true, true, null])

  editor.setEditable(true, false)
  await Promise.resolve()
  expect(boxes.every((box) => !box.disabled)).toBe(true)
})

it('uses native click activation and preserves the text range while the teleported link field receives focus', async () => {
  const editor = mountEditor('<p>hello world</p>')
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ top: 100, bottom: 120, left: 180, right: 210 })
  const appRoot = document.createElement('div')
  document.body.append(appRoot)
  const app = createApp(defineComponent({
    setup() {
      const toolbar = useSelectionToolbar(shallowRef(editor))
      return () => toolbar.position.value ? h(SelectionToolbar, {
        editor, position: toolbar.position.value,
        editingLink: toolbar.editingLink.value, linkDraft: toolbar.linkDraft.value,
        pickingColor: toolbar.pickingColor.value,
        onStartLink: toolbar.startLink,
        onApplyLink: toolbar.applyLink,
        'onUpdate:linkDraft': (value: string) => { toolbar.linkDraft.value = value },
        onLeave: toolbar.hide,
      }) : null
    },
  }))
  app.mount(appRoot)
  cleanups.push(() => { app.unmount(); appRoot.remove() })

  editor.view.dom.focus()
  editor.commands.setTextSelection({ from: 1, to: 6 })
  await nextTick()
  const link = document.querySelector<HTMLButtonElement>(`[data-selection-toolbar] button[aria-label="${t('editor.toolbar.link')}"]`)!
  expect(link).toBeTruthy()
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  link.dispatchEvent(press)
  expect(press.defaultPrevented).toBe(true)
  expect(document.querySelector('[data-selection-toolbar] input')).toBeNull()

  link.focus()
  link.click()
  await nextTick()
  await nextTick()
  const input = document.querySelector<HTMLInputElement>('[data-selection-toolbar] input')!
  expect(document.activeElement).toBe(input)
  expect(editor.state.selection.from).toBe(1)
  expect(editor.state.selection.to).toBe(6)
  input.value = 'https://example.com'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.form!.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
  expect(editor.getHTML()).toContain('href="https://example.com"')
  expect(editor.state.selection.to).toBe(6)
})
