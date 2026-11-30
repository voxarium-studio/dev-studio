import { GENUI_LIMITS } from './limits'

export type GenUiLimitError = 'limit-bytes' | 'limit-depth' | 'limit-data' | 'limit-string' | 'limit-nodes'

type Role = 'document' | 'component' | 'children' | 'data'
type Frame =
  | { kind: '['; role: Role }
  | { kind: '{'; role: Role; key: string | undefined; readingKey: boolean; keys: Set<string> }

function whitespace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13
}

/**
 * A bounded, incremental lexical preflight, not a forgiving JSON parser. Invalid
 * syntax is still rejected by JSON.parse; scanning it here must not throw, buffer
 * the input or wait for it all before enforcing resource limits.
 */
export function createGenUiJsonGuard() {
  let bytes = 0
  let highSurrogate = false
  let error: GenUiLimitError | undefined
  let nodes = 0
  let values = 0
  let first = true
  const stack: Frame[] = []
  let primitive = false
  let inString = false
  let stringUnits = 0
  let escape = false
  let hex = 0
  let keyParts: string[] | undefined
  let duplicateKeys = false
  let unsafeKeys = false

  function countValue() {
    if (++values > GENUI_LIMITS.maxData) error = 'limit-data'
  }

  function open(kind: '{' | '[') {
    countValue()
    const parent = stack.at(-1)
    let role: Role = 'data'
    if (!parent && first && kind === '{') role = 'document'
    else if (
      kind === '{' && (parent?.role === 'children' ||
        (parent?.kind === '{' && parent.role === 'document' && parent.key === 'root'))
    ) {
      role = 'component'
      if (++nodes > GENUI_LIMITS.maxNodes) error ??= 'limit-nodes'
    } else if (kind === '[' && parent?.kind === '{' && parent.role === 'component' && parent.key === 'children') {
      role = 'children'
    }
    if (stack.length >= GENUI_LIMITS.maxDepth) error ??= 'limit-depth'
    if (error) return
    stack.push(kind === '{'
      ? { kind, role, key: undefined, readingKey: true, keys: new Set() }
      : { kind, role })
  }

  function addStringUnit() {
    if (++stringUnits > GENUI_LIMITS.maxString) error = 'limit-string'
  }

  function closeKey() {
    if (!keyParts) return
    const frame = stack.at(-1)
    if (frame?.kind === '{') {
      // Decode escapes so e.g. "type" and "\u0074ype" are the same property.
      try {
        const key = JSON.parse(`"${keyParts.join('')}"`) as string
        if (frame.keys.has(key)) duplicateKeys = true
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') unsafeKeys = true
        frame.keys.add(key)
        frame.key = key
      } catch {
        // The complete JSON parser owns syntax and diagnostics.
      }
      frame.readingKey = false
    }
    keyParts = undefined
  }

  function push(chunk: string): GenUiLimitError | undefined {
    for (let i = 0; i < chunk.length && !error; i++) {
      const code = chunk.charCodeAt(i)
      // Charge a high surrogate as a replacement character immediately. A
      // following low surrogate adds the fourth byte, even in another chunk.
      bytes += highSurrogate && code >= 0xdc00 && code <= 0xdfff
        ? 1 : code < 0x80 ? 1 : code < 0x800 ? 2 : 3
      highSurrogate = code >= 0xd800 && code <= 0xdbff
      if (bytes > GENUI_LIMITS.maxBytes) {
        error = 'limit-bytes'
        break
      }
      const c = chunk[i]
      if (inString) {
        if (hex) {
          hex--
        } else if (escape) {
          if (c === 'u') hex = 4
          escape = false
          addStringUnit()
        } else if (c === '"') {
          inString = false
          closeKey()
          continue
        } else if (c === '\\') {
          escape = true
        } else {
          addStringUnit()
        }
        if (!error) keyParts?.push(c)
        continue
      }
      if (whitespace(code)) {
        primitive = false
        continue
      }
      if (c === '"' || c === '{' || c === '[' || c === '}' || c === ']' || c === ',' || c === ':') {
        primitive = false
        if (c === '"') {
          const frame = stack.at(-1)
          if (frame?.kind === '{' && frame.readingKey) keyParts = []
          else countValue()
          inString = true
          stringUnits = 0
        } else if (c === '{' || c === '[') open(c)
        else if (c === '}' || c === ']') stack.pop()
        else if (c === ',') {
          const frame = stack.at(-1)
          if (frame?.kind === '{') {
            frame.readingKey = true
            frame.key = undefined
          }
        }
      } else if (!primitive) {
        countValue()
        primitive = true
      }
      first = false
    }
    return error
  }

  return {
    push,
    finish: (): GenUiLimitError | undefined => error,
    get duplicateKeys() { return duplicateKeys },
    get unsafeKeys() { return unsafeKeys },
  }
}
