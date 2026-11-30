// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { expect, it } from 'vitest'
import SegmentedControl from './SegmentedControl.vue'

const options = [
  { value: 'careful', label: 'Careful' },
  { value: 'independent', label: 'Independent' },
]

it('keeps keyboard focus through an async selection and suppresses repeat activation', async () => {
  const modelValue = ref('careful')
  const pending = ref(false)
  let commit: (() => void) | undefined
  const requested: string[] = []
  const root = document.body.appendChild(document.createElement('div'))
  const app = createApp({
    render: () => h(SegmentedControl, {
      options, modelValue: modelValue.value, pending: pending.value,
      'onUpdate:modelValue': (value: string) => {
        requested.push(value)
        pending.value = true
        commit = () => {
          modelValue.value = value
          pending.value = false
        }
      },
    }),
  })
  try {
    app.mount(root)
    const [careful, independent] = root.querySelectorAll('button')
    const arrow = (target: HTMLButtonElement, key: string) => target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    )
    careful!.focus()
    arrow(careful!, 'ArrowRight')
    await nextTick()
    expect(document.activeElement).toBe(independent)
    expect(independent!.disabled).toBe(false)
    expect(independent!.getAttribute('aria-disabled')).toBe('true')
    expect(root.querySelector('[role="radiogroup"]')?.getAttribute('aria-busy')).toBe('true')
    careful!.click()
    arrow(independent!, 'ArrowLeft')
    expect(requested).toEqual(['independent'])
    expect(document.activeElement).toBe(independent)

    commit!()
    await nextTick()
    expect(document.activeElement).toBe(independent)
    expect(independent!.getAttribute('aria-checked')).toBe('true')
    expect(independent!.tabIndex).toBe(0)
    expect(careful!.tabIndex).toBe(-1)
    arrow(independent!, 'ArrowLeft')
    expect(document.activeElement).toBe(careful)
    expect(requested).toEqual(['independent', 'careful'])
  } finally {
    app.unmount()
    root.remove()
  }
})
