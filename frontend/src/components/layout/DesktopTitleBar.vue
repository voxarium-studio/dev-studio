<script setup lang="ts">
/** The Electron title bar shares the Studio's theme tokens (dev spec §5.3 and §7). */
import { Copy, Minus, PanelBottomClose, Square, X } from 'lucide-vue-next'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { locale, t } from '@/i18n'
import type { DesktopWindowState } from '@/desktop'

defineProps<{ railInset?: number }>()
const controls = window.voxariumWindow
const state = ref<DesktopWindowState>({ maximized: false, focused: true })
watch(locale, value => { void controls?.setLocale?.(value) }, { immediate: true })
let unsubscribe: (() => void) | undefined
onMounted(async () => {
  if (!controls) return
  unsubscribe = controls.onStateChange(value => { state.value = value })
  state.value = await controls.getState()
})
onBeforeUnmount(() => unsubscribe?.())
</script>

<template>
  <header class="desktop-titlebar" :class="{ 'is-inactive': !state.focused }"
    :style="railInset === undefined ? undefined : { '--desktop-rail-inset': `${railInset}px` }">
    <img v-if="railInset === undefined" class="desktop-titlebar__logo" :src="'/studio-logo.png'" :alt="t('app.name')" />
    <div v-else-if="railInset > 0" class="desktop-titlebar__rail">
      <img class="desktop-titlebar__logo" :src="'/studio-logo.png'" :alt="t('app.name')" />
    </div>
    <div v-if="$slots.project" class="desktop-titlebar__project"><slot name="project" /></div>
    <slot />
    <div v-if="controls" class="desktop-titlebar__controls">
      <button class="vxs-icon-btn" v-if="controls.minimizeToTray" type="button" :data-vxs-tooltip="t('desktop.minimizeToTray')" :aria-label="t('desktop.minimizeToTray')" @click="controls.minimizeToTray()">
        <PanelBottomClose aria-hidden="true" />
      </button>
      <button class="vxs-icon-btn" type="button" :data-vxs-tooltip="t('desktop.minimize')" :aria-label="t('desktop.minimize')" @click="controls.minimize()">
        <Minus aria-hidden="true" />
      </button>
      <button class="vxs-icon-btn" type="button"
        :data-vxs-tooltip="t(state.maximized ? 'desktop.restore' : 'desktop.maximize')"
        :aria-label="t(state.maximized ? 'desktop.restore' : 'desktop.maximize')"
        @click="controls.toggleMaximize()">
        <Copy v-if="state.maximized" aria-hidden="true" />
        <Square v-else aria-hidden="true" />
      </button>
      <button class="vxs-icon-btn desktop-titlebar__close" type="button" :data-vxs-tooltip="t('desktop.closeWindow')" :aria-label="t('desktop.closeWindow')" @click="controls.close()">
        <X aria-hidden="true" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.desktop-titlebar {
  position: relative;
  display: flex;
  align-items: center;
  height: var(--desktop-shell-header, var(--vxs-titlebar-height));
  flex-shrink: 0;
  color: var(--vxs-text-muted);
  user-select: none;
  -webkit-app-region: drag;
}
.desktop-titlebar__logo { flex: none; width: 20px; height: 20px; margin: 0 14px; }
.desktop-titlebar__rail {
  display: flex;
  flex: 0 1 var(--desktop-rail-inset);
  min-width: 0;
  overflow: hidden;
}
.is-inactive .desktop-titlebar__logo { opacity: 0.55; }
.desktop-titlebar__controls { margin-left: auto; flex: none; display: flex; height: 100%; -webkit-app-region: no-drag; }
.desktop-titlebar__controls button {
  display: grid;
  place-items: center;
  width: 46px;
  height: 100%;
  min-block-size: 0;
  min-inline-size: 0;
  /* Full-height native hit area, not a circular toolbar button (§5.3). */
  border-radius: 0;
  outline-offset: -3px;
}
.desktop-titlebar__controls .desktop-titlebar__close { color: var(--vxs-control-error); }
.desktop-titlebar__controls svg { width: 13px; height: 13px; stroke-width: 1.5; }
.desktop-titlebar__project { min-inline-size: 0; margin-right: auto; padding: 0 10px; max-width: 310px; -webkit-app-region: no-drag; }
</style>
