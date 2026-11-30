// @vitest-environment jsdom
import { createPinia, disposePinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'

import { TOAST_LIFETIME_MS, useNotificationsStore } from '@/stores/notifications'
import NotificationToasts from './NotificationToasts.vue'

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/ws/connection', () => ({ onEvent: vi.fn() }))

it('keeps a toast under keyboard focus even after the pointer leaves, then expires it', async () => {
  vi.useFakeTimers()
  const pinia = createPinia()
  const app = createApp(NotificationToasts).use(pinia)
  const host = document.body.appendChild(document.createElement('div'))
  const outside = document.body.appendChild(document.createElement('button'))
  try {
    app.mount(host)
    const store = useNotificationsStore(pinia)
    store.show({ automation_id: 'review', automation_name: 'Review', trigger: 'manual', title: 'Ready',
      message: 'Review the result.', route: '/tasks', values: {} })
    await nextTick()
    const [message, close] = document.querySelectorAll<HTMLButtonElement>('[role=status] button')
    message!.focus()
    close!.focus()
    close!.parentElement!.dispatchEvent(new MouseEvent('mouseleave'))
    vi.advanceTimersByTime(TOAST_LIFETIME_MS * 2)
    expect(document.activeElement).toBe(close)
    expect(store.toasts).toHaveLength(1)
    outside.focus()
    vi.advanceTimersByTime(TOAST_LIFETIME_MS)
    expect(store.toasts).toHaveLength(0)
  } finally {
    app.unmount()
    disposePinia(pinia)
    document.body.replaceChildren()
    vi.useRealTimers()
  }
})
