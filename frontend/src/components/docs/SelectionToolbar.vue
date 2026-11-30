<script setup lang="ts">
/**
 * Formatting for the selected text (block-editor spec §4.4).
 *
 * Cancel the mouse's focus transfer, not the action. The native click then serves both
 * pointer release and keyboard activation, preserving the ProseMirror selection.
 */
import type { Editor } from '@tiptap/core'
import { Ban, Bold, ChevronDown, Code, Italic, Link2, Palette, Strikethrough } from 'lucide-vue-next'
import { nextTick, ref, watch } from 'vue'

import { t, type MessageKey } from '@/i18n'
import { textColorLabel } from '@/lib/editor/text-color'
import type { ToolbarPosition } from '@/lib/editor/use-selection-toolbar'
import { sameColor, TEXT_COLOR_CHOICES, type TextColor } from '@/lib/md'

const props = defineProps<{
  editor: Editor
  position: ToolbarPosition
  editingLink: boolean
  linkDraft: string
  pickingColor: boolean
}>()

const emit = defineEmits<{
  'update:linkDraft': [value: string]
  startLink: []
  applyLink: []
  cancelLink: []
  startColor: []
  applyColor: [color: TextColor | null]
  cancelColor: []
  dismiss: []
  leave: []
  /** §4.4 lists "Turn into" for the whole block; the block's own menu is where it lives. */
  turnInto: [at: { x: number; y: number }]
}>()

const root = ref<HTMLElement | null>(null)
defineExpose({
  focus: () => root.value?.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true }),
})

function onFocusout(event: FocusEvent): void {
  const target = event.relatedTarget
  if (target instanceof Node && root.value?.contains(target)) return
  // Vue can replace the focused control with another mode (link or colour). Those
  // transitions arrange their own focus instead of closing the whole toolbar.
  if (!target) return
  emit('leave')
}

function escape(): void {
  if (props.editingLink) emit('cancelLink')
  else if (props.pickingColor) emit('cancelColor')
  else emit('dismiss')
}

const input = ref<HTMLInputElement | null>(null)

watch(
  () => props.editingLink,
  async (editing) => {
    if (!editing) return
    await nextTick()
    input.value?.focus()
    input.value?.select()
  },
)

watch(() => props.pickingColor, async (picking) => {
  if (!picking) return
  await nextTick()
  root.value?.querySelector<HTMLElement>('.selection-toolbar-swatch')?.focus({ preventScroll: true })
})

/** The word the file would carry, or `null` where the selection has no colour. */
function activeColor(): string | null {
  const color = props.editor.getAttributes('textColor').color
  return typeof color === 'string' && color ? color : null
}

/**
 * The colour, as an inline custom property.
 *
 * The toolbar is teleported to `<body>`, so it is outside the `.markdown-body` subtree the
 * colour classes are scoped to — and scoping them any wider would put ten single-word class
 * names into the app's global namespace. This is the third level of `.claude/rules/styling.md`:
 * a colour known only at runtime, scoped to one element by a custom property.
 */
function swatch(color: string): Record<string, string> {
  return { '--vxs-md-color': `var(--vxs-md-${color === 'grey' ? 'gray' : color})` }
}

/** Titles as keys, resolved in the template, so they follow the language on screen. */
const MARKS: { name: string; icon: typeof Bold; title: MessageKey; run: () => void }[] = [
  { name: 'bold', icon: Bold, title: 'editor.toolbar.bold', run: () => props.editor.chain().focus().toggleBold().run() },
  { name: 'italic', icon: Italic, title: 'editor.toolbar.italic', run: () => props.editor.chain().focus().toggleItalic().run() },
  { name: 'strike', icon: Strikethrough, title: 'editor.toolbar.strike', run: () => props.editor.chain().focus().toggleStrike().run() },
  { name: 'code', icon: Code, title: 'editor.toolbar.code', run: () => props.editor.chain().focus().toggleCode().run() },
]
</script>

<template>
  <Teleport to="body">
    <div
      ref="root"
      class="selection-toolbar vxs-menu"
      data-selection-toolbar
      aria-keyshortcuts="Alt+F10"
      @keydown.esc.stop.prevent="escape"
      @focusout="onFocusout"
      :style="{ top: `${position.top}px`, left: `${position.left}px` }"
      role="toolbar"
      :aria-label="t('editor.toolbar.label')"
    >
      <form v-if="editingLink" class="selection-toolbar-link" @submit.prevent="emit('applyLink')">
        <input
          ref="input"
          :value="linkDraft"
          placeholder="https://"
          class="vxs-field vxs-compact selection-toolbar-input"
          @input="emit('update:linkDraft', ($event.target as HTMLInputElement).value)"
          :aria-label="t('editor.toolbar.link')"
        />
        <button type="submit" class="selection-toolbar-apply vxs-btn vxs-btn--filled vxs-compact">{{ t('common.apply') }}</button>
      </form>

      <!-- The swatches take the toolbar over, as the link field above does: the strip is
           narrower than the field, and a popover would need its own dismissal rules. -->
      <div
        v-else-if="pickingColor"
        class="selection-toolbar-colors"
        role="group"
        :aria-label="t('editor.toolbar.textColor')"
      >
        <button
          type="button"
          class="selection-toolbar-swatch vxs-swatch selection-toolbar-swatch-none"
          :aria-pressed="!activeColor()"
          :data-vxs-tooltip="t('editor.toolbar.noColor')"
          :aria-label="t('editor.toolbar.noColor')"
          @mousedown.prevent
          @click="emit('applyColor', null)"
        >
          <Ban class="size-3" />
        </button>
        <button
          v-for="color in TEXT_COLOR_CHOICES"
          :key="color"
          type="button"
          class="selection-toolbar-swatch vxs-swatch"
          :aria-pressed="sameColor(activeColor(), color)"
          :style="{ ...swatch(color), backgroundColor: 'var(--vxs-md-color)' }"
          :data-vxs-tooltip="textColorLabel(color)"
          :aria-label="textColorLabel(color)"
          @mousedown.prevent
          @click="emit('applyColor', color)"
        />
      </div>

      <template v-else>
        <button
          v-for="mark in MARKS"
          :key="mark.name"
          type="button"
          class="selection-toolbar-button vxs-icon-btn vxs-icon-btn--compact"
          :aria-pressed="editor.isActive(mark.name)"
          :data-vxs-tooltip="t(mark.title)"
          :aria-label="t(mark.title)"
          @mousedown.prevent
          @click="mark.run()"
        >
          <component :is="mark.icon" class="size-3.5" />
        </button>
        <button
          type="button"
          class="selection-toolbar-button vxs-icon-btn vxs-icon-btn--compact"
          :aria-pressed="editor.isActive('link')"
          :data-vxs-tooltip="t('editor.toolbar.link')"
          :aria-label="t('editor.toolbar.link')"
          @mousedown.prevent
          @click="emit('startLink')"
        >
          <Link2 class="size-3.5" />
        </button>
        <button
          type="button"
          class="selection-toolbar-button selection-toolbar-color vxs-icon-btn vxs-icon-btn--compact"
          :class="activeColor() && 'is-active'"
          :aria-pressed="!!activeColor()"
          :style="activeColor() ? swatch(activeColor()!) : undefined"
          :data-vxs-tooltip="t('editor.toolbar.textColor')"
          :aria-label="t('editor.toolbar.textColor')"
          @mousedown.prevent
          @click="emit('startColor')"
        >
          <Palette class="size-3.5" />
        </button>

        <span class="selection-toolbar-divider" />

        <button
          type="button"
          class="selection-toolbar-turn vxs-btn vxs-btn--text vxs-compact"
          :data-vxs-tooltip="t('editor.toolbar.turnIntoHint')"
          :aria-label="t('editor.toolbar.turnIntoHint')"
          @mousedown.prevent
          @click="
            emit('turnInto', {
              x: ($event.currentTarget as HTMLElement).getBoundingClientRect().left,
              y: ($event.currentTarget as HTMLElement).getBoundingClientRect().bottom + 6,
            })
          "
        >
          {{ t('editor.blockMenu.turnInto') }}
          <ChevronDown class="size-3" />
        </button>
      </template>
    </div>
  </Teleport>
</template>
