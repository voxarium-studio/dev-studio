<script setup lang="ts">
import type { Root } from 'mdast'
import { computed, watch } from 'vue'

import { GenUiRenderer, type GenUiUserAction } from '@/components/genui'
import MarkdownText, { parseMarkdownText } from '@/components/ui/MarkdownText.vue'
import { t } from '@/i18n'

import { createGenUiResponse, type GenUiResponseProjection } from './genui-response'

const props = defineProps<{
  text?: string
  streaming?: boolean
  cancelled?: boolean
  /** A chat shares this projection with its compact activity line. */
  projection?: GenUiResponseProjection
  canSuggestMessage?: boolean
}>()
const emit = defineEmits<{ 'user-action': [action: GenUiUserAction] }>()
const local = createGenUiResponse()
const response = computed(() => props.projection ?? local)

// Root fences separate block syntax, but CommonMark definitions (and GFM footnotes)
// are document-wide. Resolve those against the whole *redacted* item once it settles.
// The usual streaming path only parses the changing Markdown region in MarkdownText.
const sharedTrees = computed(() => {
  const { parts, settled } = response.value
  if (!settled.value || parts.length < 2 || !parts.some(part => part.kind === 'markdown' && part.text.includes(']:'))) return
  const boundary = 'vxs-genui-boundary'
  const anchors = new Set<number>()
  const regions: { start: number; end: number; offset: number }[] = []
  let line = 1
  const source = parts.map(part => {
    if (part.kind !== 'markdown') {
      anchors.add(line)
      line += 2
      return '```' + boundary + '\n```\n'
    }
    const start = line
    for (const _ of part.text.matchAll(/\r\n|[\r\n]/g)) line++
    regions.push({ start, end: line + Number(!/[\r\n]$/.test(part.text)), offset: part.offset })
    return part.text
  }).join('')
  const tree = parseMarkdownText(source)
  const trees = new Map<number, Root>(regions.map(({ offset }) => [offset, { type: 'root', children: [] }]))
  let region = 0
  for (const node of tree.children) {
    const start = node.position?.start.line ?? 0
    if (node.type === 'code' && node.lang === boundary && !node.value && anchors.delete(start)) continue
    while (regions[region] && start >= regions[region]!.end) region++
    const current = regions[region]
    if (!current || start < current.start) return
    trees.get(current.offset)!.children.push(node)
  }
  return anchors.size ? undefined : trees
})

watch(() => [props.text, props.streaming, props.cancelled, props.projection] as const,
  ([text, streaming, cancelled, projection]) => {
    if (!projection) local.update(text ?? '', cancelled ? 'cancel' : streaming ? 'streaming' : 'eof')
  }, { immediate: true })

function offer(action: GenUiUserAction) {
  if (props.canSuggestMessage) emit('user-action', action)
}
</script>

<template>
  <div class="genui-response min-w-0">
    <template v-for="part in response.parts" :key="`${response.generation.value}:${part.offset}`">
      <MarkdownText v-if="part.kind === 'markdown'" :text="part.text" :tree="sharedTrees?.get(part.offset)" />
      <GenUiRenderer
        v-else-if="part.kind === 'ui'"
        :document="part.value"
        :can-suggest-message="canSuggestMessage === true"
        @user-action="offer"
      />
      <p v-else-if="part.kind === 'fallback'" data-genui-fallback class="text-small text-muted">
        {{ t('genui.unavailable') }}
      </p>
      <p v-else data-genui-pending class="text-small text-muted">
        {{ t('genui.loading') }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.genui-response > :not(.markdown-body) {
  margin-block: 0.5em;
}
</style>
