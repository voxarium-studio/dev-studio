import { Validator, type Schema } from '@cfworker/json-schema'
import schema from '../../../../backend/voxarium_studio/teams/genui/schema.json'

import { createGenUiJsonGuard, type GenUiLimitError } from './json-guard'
import { validateGenUiRelations, type GenUiRelationError } from './rules'
import type { GenUiDocument } from './schema-types'

export type GenUiValidationError =
  | GenUiLimitError
  | GenUiRelationError
  | 'invalid-json'
  | 'unsafe-key'
  | 'unsupported-version'
  | 'invalid-schema'

export type GenUiValidation =
  | { readonly ok: true; readonly value: GenUiDocument }
  | { readonly ok: false; readonly reason: GenUiValidationError }

const validator = new Validator(schema as Schema, '2020-12')
// With /u a valid surrogate pair is one code point, not matched by this class.
const unpairedSurrogate = /[\ud800-\udfff]/u

/** No caller-provided objects, prototypes, evaluation, coercion, or defaults. */
export function validateGenUi(body: string): GenUiValidation {
  const guard = createGenUiJsonGuard()
  const exceeded = guard.push(body)
  if (exceeded) return { ok: false, reason: exceeded }
  if (guard.duplicateKeys) return { ok: false, reason: 'invalid-json' }
  if (guard.unsafeKeys) return { ok: false, reason: 'unsafe-key' }

  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return { ok: false, reason: 'invalid-json' }
  }
  if (data && typeof data === 'object' && 'version' in data && data.version !== 1) {
    return { ok: false, reason: 'unsupported-version' }
  }

  // JSON.parse('1e400') returns Infinity. GenUI only has finite numeric data.
  // Freeze our own parsed tree so completed stream segments can safely share it.
  const work: unknown[] = [data]
  while (work.length) {
    const value = work.pop()
    if (typeof value === 'number' && !Number.isFinite(value)) {
      return { ok: false, reason: 'invalid-value' }
    }
    if (typeof value === 'string' && unpairedSurrogate.test(value)) {
      return { ok: false, reason: 'invalid-json' }
    }
    if (value && typeof value === 'object') {
      Object.freeze(value)
      for (const [key, child] of Object.entries(value)) {
        if (unpairedSurrogate.test(key)) return { ok: false, reason: 'invalid-json' }
        work.push(child)
      }
    }
  }
  if (!validator.validate(data).valid) return { ok: false, reason: 'invalid-schema' }

  const value = data as GenUiDocument
  const reason = validateGenUiRelations(value)
  return reason ? { ok: false, reason } : { ok: true, value }
}
