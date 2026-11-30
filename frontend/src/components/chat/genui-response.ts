import { ref, shallowReactive } from 'vue'

import { createGenUiStream, validateGenUi, type GenUiDocument, type GenUiPatch } from '@/lib/genui'

export type GenUiCompletion = 'streaming' | 'eof' | 'cancel'

/** §10.4: one append-only parser per rendered assistant item, not per event. */
export function createGenUiResponse() {
  const parts = shallowReactive<GenUiPatch<GenUiDocument>[]>([])
  const generation = ref(0)
  const settled = ref(false)
  const committed = new Map<number, GenUiDocument>()
  let stream = createGenUiStream(validateGenUi)
  let source = ''
  let completion: GenUiCompletion = 'streaming'

  function apply(patches: GenUiPatch<GenUiDocument>[], terminal = false) {
    for (const patch of patches) {
      const last = parts.at(-1)
      if (patch.kind === 'markdown') {
        if (last?.kind === 'markdown') parts[parts.length - 1] = { ...last, text: last.text + patch.text }
        else parts.push(patch)
      } else {
        // An early fallback or a completed fence always replaces its own pending slot.
        // A late snapshot after EOF can reframe the tail, but not a newline-closed fence.
        const part = patch.kind === 'ui' && committed.has(patch.offset)
          ? { ...patch, value: committed.get(patch.offset)! } : patch
        if (part.kind === 'ui' && !terminal) committed.set(part.offset, part.value)
        if (last?.offset === patch.offset && last.kind !== 'markdown') parts[parts.length - 1] = part
        else parts.push(part)
      }
    }
  }

  function update(text: string, next: GenUiCompletion) {
    if (text === source && next === completion) return
    const extendsSource = text.startsWith(source)
    // The store consumes cumulative snapshots. Only true rewrites (or a late append
    // after EOF/resync) need a new parser. Never share UI state across rewrites.
    if (!extendsSource || completion !== 'streaming') {
      if (!extendsSource) {
        generation.value++
        committed.clear()
      }
      stream = createGenUiStream(validateGenUi)
      parts.length = 0
      source = ''
    }
    apply(stream.push(text.slice(source.length)))
    if (next !== 'streaming') apply(stream.finish(next), true)
    source = text
    completion = next
    settled.value = next !== 'streaming'
  }

  /** The compact activity footer may read prose, never the original response bytes. */
  function preview(): string {
    const first = parts[0]
    if (parts.length === 1 && first?.kind === 'markdown') return first.text
    // Enough context for the 160-character single-line preview; avoid concatenating
    // the response (or touching settled Markdown's parsed tree) for every update.
    let text = ''
    for (const part of parts) {
      if (text.length >= 1024) break
      text += part.kind === 'markdown' ? part.text.slice(0, 1024 - text.length) : '\n'
    }
    return text
  }

  return { parts, generation, settled, update, preview }
}

export type GenUiResponseProjection = ReturnType<typeof createGenUiResponse>
