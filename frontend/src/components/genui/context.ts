import { inject, provide, ref, type InjectionKey } from 'vue'

import {
  createGenUiSession,
  type GenUiCalculation,
  type GenUiDocument,
  type GenUiLocalValue,
} from '@/lib/genui'

/** A proposal for the host composer, not permission to send or replace a draft. */
export interface GenUiUserAction {
  readonly kind: 'suggest-message'
  readonly nodeId: string
  readonly text: string
}

export interface GenUiContext {
  getValue(id: string): GenUiLocalValue | undefined
  setValue(id: string, value: GenUiLocalValue): boolean
  toggleSelection(id: string, itemId: string): void
  calculate(id: string): GenUiCalculation | undefined
  canSuggestMessage(): boolean
  activate(id: string, event: MouseEvent): void
}

const contextKey: InjectionKey<GenUiContext> = Symbol('GenUI block')

/** One context per renderer instance; schema values stay frozen and are not Vue bindings. */
export function createGenUiContext(
  document: () => GenUiDocument,
  onUserAction: (action: GenUiUserAction) => void,
  canSuggestMessage: () => boolean = () => true,
): GenUiContext {
  const revision = ref(0)
  let current: GenUiDocument | undefined
  let session: ReturnType<typeof createGenUiSession>
  function local() {
    const next = document()
    if (next !== current) {
      session = createGenUiSession(next)
      current = next
    }
    return session
  }

  function setValue(id: string, value: GenUiLocalValue) {
    const state = local()
    if (Object.is(state.getValue(id), value)) return value !== undefined
    if (!state.setValue(id, value)) return false
    revision.value++
    return true
  }

  return {
    getValue(id) {
      void revision.value
      return local().getValue(id)
    },
    setValue,
    toggleSelection(id, itemId) {
      setValue(id, local().getValue(id) === itemId ? null : itemId)
    },
    calculate(id) {
      void revision.value
      return local().calculate(id)
    },
    canSuggestMessage,
    activate(id, event) {
      const activation = local().activate(id)
      if (activation?.kind === 'reset') {
        revision.value++
      } else if (activation?.kind === 'suggest-message' && canSuggestMessage() && event.isTrusted) {
        // Native button activation covers mouse, touch, keyboard and assistive technology.
        // dispatchEvent/.click(), hydration, and transcript replay cannot suggest a draft.
        onUserAction({ kind: 'suggest-message', nodeId: id, text: activation.text })
      }
    },
  }
}

export function provideGenUi(context: GenUiContext): void {
  provide(contextKey, context)
}

export function useGenUi(): GenUiContext {
  const context = inject(contextKey)
  if (!context) throw new Error('GenUI view requires a GenUiRenderer')
  return context
}
