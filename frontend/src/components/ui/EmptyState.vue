<script setup lang="ts">
defineProps<{ title: string; hint?: string }>()
</script>

<template>
  <div class="grid h-full min-h-0 place-items-center overflow-auto p-4 text-center sm:p-8">
    <div class="max-w-sm wrap-anywhere">
      <slot name="icon" />
      <p class="vxs-type-title">{{ title }}</p>
      <p v-if="hint" class="vxs-type-body mt-1 text-muted">{{ hint }}</p>
      <slot />
    </div>
  </div>
</template>
