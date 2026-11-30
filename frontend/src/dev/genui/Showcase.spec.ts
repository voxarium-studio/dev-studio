// @vitest-environment jsdom
import { createApp, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'

import Showcase from './Showcase.vue'

it('replays assistant snapshots through the production response and keeps completed controls live', async () => {
  const target = document.createElement('div')
  const app = createApp(Showcase)
  app.mount(target)
  try {
    const gallery = target.querySelector('#gallery')!
    const replay = target.querySelector('#replay')!
    const next = replay.querySelector<HTMLButtonElement>('[data-test="replay-next"]')!
    const restart = replay.querySelector<HTMLButtonElement>('[data-test="replay-restart"]')!
    const slider = (parent: ParentNode) => parent.querySelector<HTMLInputElement>('input[type=range]')
    const advance = async () => { next.click(); await nextTick() }

    expect(gallery.querySelector('pre code')?.textContent).toContain('Harbor.rc07: cache hit')
    await vi.waitFor(() => {
      expect(gallery.textContent).toContain('Draw calls vs. frame time')
      expect(gallery.textContent).toContain('Loading a preview')
    })
    expect(target.querySelectorAll('#fallbacks [data-genui-fallback]')).toHaveLength(6)
    expect(replay.textContent).toContain('Incoming:')
    expect(slider(replay)).toBeNull()
    await advance() // partial opener
    expect(replay.querySelector('[data-genui-pending]')).toBeNull()
    await advance() // opener + partial body
    expect(replay.querySelector('[data-genui-pending]')).not.toBeNull()
    await advance() // partial closer
    expect(slider(replay)).toBeNull()
    await advance() // full closer
    expect(replay.querySelector('[data-genui-pending]')).toBeNull()
    const control = slider(replay)!
    expect(control.value).toBe('4')
    control.value = '6'
    control.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(replay.querySelector('output')?.textContent).toContain('144')
    expect(slider(gallery)?.value).toBe('4')
    await advance() // trailing prose
    expect(replay.textContent).toContain('The estimate is local.')
    await advance() // later fallback + EOF
    expect(slider(replay)).toBe(control)
    expect(control.value).toBe('6')
    expect(replay.querySelector('[data-genui-fallback]')).not.toBeNull()
    expect(next.getAttribute('aria-disabled')).toBe('true')
    restart.click()
    await nextTick()
    expect(slider(replay)).toBeNull()
    expect(replay.querySelector('[data-genui-fallback]')).toBeNull()
  } finally {
    app.unmount()
  }
})
