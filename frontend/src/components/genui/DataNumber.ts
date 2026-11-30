import { computed } from 'vue'

import { locale } from '@/i18n'

/** Keep small nonzero results visible and bound the display width of large results. */
export function useGenUiNumber() {
  const formats = computed(() => {
    const number = (options: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(locale.value, { maximumSignificantDigits: 16, ...options })
    return {
      standard: number({}),
      scientific: number({ notation: 'scientific' }),
      signed: number({ signDisplay: 'exceptZero' }),
      signedScientific: number({ notation: 'scientific', signDisplay: 'exceptZero' }),
    }
  })

  return (value: number, signed = false) => {
    const magnitude = Math.abs(value)
    const scientific = magnitude > 0 && (magnitude < 1e-6 || magnitude >= 1e15)
    const style = signed ? (scientific ? 'signedScientific' : 'signed') : (scientific ? 'scientific' : 'standard')
    return formats.value[style].format(value === 0 ? 0 : value)
  }
}
