<script setup lang="ts">
/**
 * Choosing what a member does, from the catalogue in `lib/member-icons.ts` (§10.2).
 *
 * A button showing the current icon, and a grid that unrolls under it **in the flow** rather
 * than as a floating panel: the member editor is already a scrolling column, so a panel
 * positioned against the window would have to be re-placed on every scroll of it for no gain
 * — there is nothing here for a popover to escape from.
 *
 * The grid is grouped and the groups are headed, because the catalogue's whole point is that
 * the icons name *disciplines*: Production, Design, Writing, Art, Audio, Engineering,
 * Quality, Outreach. Somebody looking for "the artist one" reads a heading, not 58 tooltips.
 * Picking closes the grid — one choice is the whole interaction — while "No icon" leaves it
 * open, since clearing is usually a step on the way to picking something else.
 *
 * Keyboard: the arrows walk the cells, `ArrowUp`/`ArrowDown` by a row of the grid, and
 * `Escape` closes the grid without changing the choice.
 */
import { Ban, ChevronDown } from 'lucide-vue-next'
import { computed, nextTick, ref } from 'vue'

import { t } from '@/i18n'
import { MEMBER_ICON_GROUPS, memberIcon } from '@/lib/member-icons'

const props = defineProps<{
  modelValue: string | null
  /** Drawn behind the chosen icon, so the button previews what the member will look like. */
  color?: string | null
}>()
const emit = defineEmits<{ 'update:modelValue': [string | null] }>()

const trigger = ref<HTMLButtonElement | null>(null)
const open = ref(false)
const grid = ref<HTMLElement | null>(null)

const current = computed(() => memberIcon(props.modelValue))
const swatch = computed(() => props.color ?? 'var(--vxs-accent)')

async function toggle(): Promise<void> {
  open.value = !open.value
  if (!open.value) return
  await nextTick()
  // The chosen cell, or the first one, so the keyboard starts where the eye does.
  const target =
    grid.value?.querySelector<HTMLElement>('[aria-selected="true"]') ??
    grid.value?.querySelector<HTMLElement>('[data-icon-cell]')
  target?.focus()
}

function pick(name: string | null): void {
  emit('update:modelValue', name)
  // Clearing is usually a step on the way to picking, so only a real choice closes.
  if (name !== null) closeAndRestore()
}

function closeAndRestore(): void {
  open.value = false
  trigger.value?.focus()
}

/** Use the rendered column count for vertical arrows, including touch-sized grids. */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeAndRestore()
    return
  }
  const target = event.target as HTMLElement
  const iconRow = target.closest<HTMLElement>('[data-icon-row]')
  const columns = iconRow ? getComputedStyle(iconRow).gridTemplateColumns.trim().split(/\s+/).length : 1
  const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns } as Record<string, number>)[event.key]
  if (step === undefined) return
  event.preventDefault()
  const cells = [...(grid.value?.querySelectorAll<HTMLElement>('[data-icon-cell]') ?? [])]
  const from = cells.indexOf(target)
  if (from < 0) return
  const next = Math.min(cells.length - 1, Math.max(0, from + step))
  cells[next]?.focus()
}
</script>

<template>
  <div>
    <button
      ref="trigger"
      type="button"
      aria-haspopup="listbox"
      class="vxs-btn vxs-btn--outlined vxs-compact w-full text-left"
      :aria-expanded="open"
      :data-vxs-tooltip="
        current
          ? t('teams.iconPicker.change', { label: current.label })
          : t('teams.iconPicker.pick')
      "
      @click="toggle"
    >
      <span
        class="grid size-6 shrink-0 place-items-center rounded-md"
        :style="current ? { background: swatch, color: 'var(--vxs-text-on-accent)' } : {}"
        :class="current ? '' : 'border border-dashed border-line text-faint'"
      >
        <component :is="current.component" v-if="current" class="size-3.5" />
        <Ban v-else class="size-3" />
      </span>
      <span class="min-w-0 flex-1 truncate" :class="current ? '' : 'text-faint'">
        {{ current?.label ?? t('teams.iconPicker.none') }}
      </span>
      <ChevronDown class="vxs-chevron size-3.5 shrink-0 text-faint" :class="open ? 'rotate-180' : ''" />
    </button>

    <div
      v-if="open"
      ref="grid"
      class="vxs-menu mt-1 max-h-56 space-y-2 overflow-y-auto p-2"
      role="listbox"
      :aria-label="t('teams.iconPicker.listLabel')"
      @keydown="onKeydown"
    >
      <button
        type="button"
        role="option"
        data-icon-cell
        class="vxs-list-action flex w-full items-center gap-2 text-small"
        :aria-selected="modelValue === null"
        @click="pick(null)"
      >
        <Ban class="size-3.5 shrink-0" />
        {{ t('teams.iconPicker.noneOption') }}
      </button>

      <div v-for="group in MEMBER_ICON_GROUPS" :key="group.label">
        <p class="mb-1 text-small font-semibold tracking-wide text-faint uppercase">
          {{ group.label }}
        </p>
        <div class="member-icon-grid grid gap-1" data-icon-row>
          <button
            v-for="entry in group.icons"
            :key="entry.name"
            type="button"
            role="option"
            data-icon-cell
            class="vxs-icon-btn vxs-icon-btn--compact"
            :aria-selected="modelValue === entry.name"
            :data-vxs-tooltip="entry.label"
            :aria-label="entry.label"
            @click="pick(entry.name)"
          >
            <component :is="entry.component" class="size-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.member-icon-grid {
  grid-template-columns: repeat(auto-fill, minmax(var(--vxs-control-compact), 1fr));
}
@media (pointer: coarse) {
  .member-icon-grid {
    grid-template-columns: repeat(auto-fill, minmax(var(--vxs-control-touch), 1fr));
  }
}
</style>
