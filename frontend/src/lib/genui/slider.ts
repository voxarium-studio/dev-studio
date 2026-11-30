import type { GenUiSlider } from './schema-types'

export function sliderAcceptsValue(
  { min, max, step }: GenUiSlider,
  value: unknown,
): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return false
  const k = (value - min) / step
  const rounded = Math.round(k)
  // Tolerate only floating-point roundoff; do not silently snap an authored value.
  return Number.isSafeInteger(rounded) &&
    Math.abs(k - rounded) <= Math.min(1e-6, Math.max(1, Math.abs(k)) * Number.EPSILON * 8)
}
