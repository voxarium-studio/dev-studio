<script setup lang="ts">
/** Shared layout and contents navigation for both settings scopes (spec §7). */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

import EmptyState from '@/components/ui/EmptyState.vue'
import { t, type MessageKey } from '@/i18n'

const props = defineProps<{
  titleKey: MessageKey
  subtitle: string
  sections: readonly { id: string; titleKey: MessageKey }[]
  available: boolean
  message?: string | null
}>()

const scroller = ref<HTMLElement | null>(null)
const pageEnd = ref<HTMLElement | null>(null)
const currentSection = ref(props.sections[0]?.id ?? '')

/**
 * Which section the reader is in: the first one crossing a band near the top of the page. An
 * observer rather than a scroll listener — it reports a section entering or leaving the band
 * and nothing in between. The last sections are short and can never reach that band, so the
 * end of the page is watched as well and, once on screen, names the last one.
 */
let sectionSpy: IntersectionObserver | null = null
let endSpy: IntersectionObserver | null = null
let sizeSpy: ResizeObserver | null = null
let observedHeight = 0
const inBand = new Set<string>()
let atEnd = false

function resolveSection() {
  if (atEnd) {
    currentSection.value = props.sections[props.sections.length - 1]?.id ?? ''
    return
  }
  const first = props.sections.find((section) => inBand.has(section.id))
  if (first) currentSection.value = first.id
}

function stopSpying() {
  sectionSpy?.disconnect()
  endSpy?.disconnect()
  sectionSpy = endSpy = null
  inBand.clear()
  atEnd = false
}

function spyOnSections() {
  stopSpying()
  const root = scroller.value
  if (!root) return
  // IntersectionObserver resolves percentage margins against width, even on the
  // vertical axis. A wide, short desktop pane otherwise loses its reading band.
  observedHeight = root.clientHeight
  sectionSpy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) inBand.add(entry.target.id)
        else inBand.delete(entry.target.id)
      }
      resolveSection()
    },
    {
      root,
      rootMargin: `-${Math.floor(observedHeight * 0.08)}px 0px -${Math.floor(observedHeight * 0.62)}px 0px`,
    },
  )
  for (const section of props.sections) {
    const element = findSection(section.id)
    if (element) sectionSpy.observe(element)
  }
  if (!pageEnd.value) return
  endSpy = new IntersectionObserver(
    ([entry]) => {
      // A page short enough to show whole is at its end and its start at once; the start wins.
      atEnd = entry.isIntersecting && root.scrollTop > 0
      resolveSection()
    },
    { root },
  )
  endSpy.observe(pageEnd.value)
}

// The sections exist only once the config has arrived, which may be after the page mounts —
// hence both: an `immediate` watcher would run during setup, before there is a DOM to observe.
onMounted(() => {
  if (props.available) spyOnSections()
  if (typeof ResizeObserver !== 'undefined' && scroller.value) {
    sizeSpy = new ResizeObserver(() => {
      if (props.available && observedHeight !== scroller.value?.clientHeight) spyOnSections()
    })
    sizeSpy.observe(scroller.value)
  }
})
watch(
  () => props.available,
  (ready) => (ready ? spyOnSections() : stopSpying()),
  { flush: 'post' },
)
onBeforeUnmount(() => {
  stopSpying()
  sizeSpy?.disconnect()
})

function findSection(id: string) {
  const element = document.getElementById(id)
  return element && scroller.value?.contains(element) ? element : null
}

function goToSection(id: string) {
  const section = findSection(id)
  if (!section) return
  // The contents precedes the settings in keyboard order. After a jump,
  // Tab should continue at the target rather than in the contents list.
  const heading = section.querySelector<HTMLElement>('h2')
  const target = heading ?? section
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
}

</script>

<template>
  <div ref="scroller" class="h-full overflow-auto">
    <header class="vxs-pane border-b border-pane bg-surface px-pane py-2">
      <h1 class="vxs-type-headline">{{ t(titleKey) }}</h1>
      <p class="wrap-anywhere text-small text-faint">{{ subtitle }}</p>
    </header>
    <EmptyState v-if="!available" :title="t('settings.unavailable')" />
    <div v-else class="@container/settings p-pane">
      <div class="settings-layout">
        <nav
          v-if="sections.length"
          class="settings-contents"
          :aria-label="t('settings.onThisPage')"
        >
          <p class="vxs-type-label mb-2 text-faint">
            {{ t('settings.onThisPage') }}
          </p>
          <ul class="settings-contents-list">
            <li v-for="section in sections" :key="section.id">
              <button
                type="button"
                class="vxs-list-action block w-full px-2 text-start wrap-anywhere"
                :aria-current="currentSection === section.id ? 'location' : undefined"
                @click="goToSection(section.id)"
              >
                {{ t(section.titleKey) }}
              </button>
            </li>
          </ul>
        </nav>
        <div class="@container/settings-form settings-form space-y-6">
          <p v-if="message" role="status" class="rounded-md bg-inset p-2 wrap-anywhere text-muted">{{ message }}</p>
          <slot />
        </div>
      </div>
      <div ref="pageEnd" class="h-px" aria-hidden="true" />
    </div>
  </div>
</template>

<style scoped>
.settings-layout {
  display: grid;
  align-items: start;
  gap: var(--vxs-space-5);
  grid-template-columns: minmax(0, 1fr);
  max-inline-size: 42rem;
  margin-inline: auto;
}

.settings-contents-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--vxs-space-1);
}

.settings-contents-list > li {
  max-inline-size: 100%;
}

/* §7: a supporting pane when the allocated page, not the window, can fit it.
   At narrower widths the same navigation precedes the single form column. */
@container settings (inline-size >= 52.5rem) {
  .settings-layout:has(.settings-contents) {
    grid-template-columns: minmax(0, 1fr) 12rem;
    max-inline-size: 55.5rem;
  }

  .settings-contents {
    grid-area: 1 / 2;
    position: sticky;
    inset-block-start: var(--vxs-space-4);
    max-block-size: 60vh;
    overflow: auto;
  }

  .settings-form {
    grid-area: 1 / 1;
  }

  .settings-contents-list {
    display: grid;
    padding: var(--vxs-space-1);
    border-inline-start: 1px solid var(--vxs-border);
  }
}
</style>
