/**
 * Mount GenUiRenderer with a validated `ui` segment's document and a Vue key
 * scoped to the conversation, assistant item and fence offset. On user-action,
 * the host may offer the suggested draft; submitting remains a separate gesture.
 */
export { default as GenUiRenderer } from './GenUiRenderer.vue'
export type { GenUiUserAction } from './context'
