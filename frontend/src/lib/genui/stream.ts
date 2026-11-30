import { createGenUiJsonGuard } from './json-guard'

// Assistant Markdown framing only; see docs/genui.md, “Incremental Markdown”.

export type GenUiStreamValidator<T> = (body: string) =>
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string }

/**
 * Markdown patches append text; the offset is its UTF-16 source position.
 * Pending, UI and fallback patches upsert the block keyed by opener offset.
 * Fallback contains no model text; render a local, plain-text notice for its reason.
 */
export type GenUiPatch<T> =
  | { readonly kind: 'markdown'; readonly offset: number; readonly text: string }
  | { readonly kind: 'pending'; readonly offset: number }
  | { readonly kind: 'ui'; readonly offset: number; readonly value: T }
  | { readonly kind: 'fallback'; readonly offset: number; readonly reason: string }

export interface GenUiStream<T> {
  push(chunk: string): GenUiPatch<T>[]
  /** EOF may close a fence without a final newline; cancel never closes an unfinished block. */
  finish(mode?: 'eof' | 'cancel'): GenUiPatch<T>[]
}

/** Long opener lines are ordinary Markdown; their fence still protects its contents. */
export const GENUI_OPENER_LIMIT = 256

type Marker = '`' | '~'
type Fence = { readonly marker: Marker; readonly width: number }
type Guard = ReturnType<typeof createGenUiJsonGuard>
const INFO = 'genui'
const BACKTICK = '`'
const horizontal = (c: string) => c === ' ' || c === '\t'
const onlyHorizontal = /^[ \t]*$/
const thematic = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/
const atx = /^#{1,6}(?:[ \t]|$)/
const setext = /^(?:=+|-+)[ \t]*$/
const footnote = /^\[\^(?:[^\[\]\\]|\\.)+\]:/
const tableDelimiter = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/

/** Do not retain a potentially huge input chunk through an engine's substring view. */
function copyFragment(fragment: string) {
  return fragment.length < 2 ? fragment : [fragment, ' '].join('').slice(0, -1)
}

function tableColumns(line: string) {
  const stripped = line.replace(/^[ \t]*\||(?<!\\)\|[ \t]*$/g, '')
  return stripped.split(/(?<!\\)\|/).length
}

/** A constant-space lexical probe for either fence kind; it never scans old fragments again. */
class FenceLine {
  marker: Marker | undefined
  width = 0
  private indent = 0
  private phase: 'indent' | 'run' | 'before-info' | 'info' | 'after-info' | 'not-fence' = 'indent'
  private matched = 0
  private exact = true

  read(fragment: string) {
    for (let i = 0; i < fragment.length && this.phase !== 'not-fence'; i++) {
      const c = fragment[i]
      if (this.phase === 'indent') {
        if (c === ' ' && this.indent++ < 3) continue
        if (c === BACKTICK || c === '~') {
          this.marker = c
          this.width = 1
          this.phase = 'run'
          continue
        }
        this.phase = 'not-fence'
      } else if (this.phase === 'run' && c === this.marker) {
        this.width++
      } else if (this.width < 3 || (c === BACKTICK && this.marker === BACKTICK)) {
        this.phase = 'not-fence'
      } else if (horizontal(c)) {
        if (this.phase === 'info') this.phase = 'after-info'
        else if (this.phase === 'run') this.phase = 'before-info'
      } else {
        if (this.phase === 'after-info') this.exact = false
        this.phase = 'info'
        if (this.exact && c !== INFO[this.matched++]) this.exact = false
      }
    }
  }

  get opening(): Fence | undefined {
    if (this.marker && this.width >= 3 && this.phase !== 'not-fence') {
      return { marker: this.marker, width: this.width }
    }
  }

  get mayBeGenUi() {
    return this.phase !== 'not-fence' && this.exact &&
      (this.phase !== 'after-info' || this.matched === INFO.length)
  }

  get genUi() {
    return this.mayBeGenUi && this.matched === INFO.length && this.opening !== undefined
  }

  mayClose(fence: Fence) {
    return this.phase === 'indent' ||
      (this.marker === fence.marker &&
        (this.phase === 'run' || (this.phase === 'before-info' && this.width >= fence.width)))
  }

  closes(fence: Fence) {
    return this.mayClose(fence) && this.width >= fence.width
  }
}

type Container = { kind: 'quote' } | { kind: 'list' | 'footnote'; indent: number }

function indentation(text: string, start: number) {
  let end = start
  let width = 0
  while (end < text.length && horizontal(text[end])) {
    width += text[end++] === ' ' ? 1 : 4 - width % 4
  }
  return { end, width }
}

function listItem(text: string, start: number, paragraph: boolean) {
  const lead = indentation(text, start)
  if (lead.width > 3) return
  const match = /^(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$)/.exec(text.slice(lead.end))
  if (!match) return
  const marker = match[0]
  const after = lead.end + marker.length
  const pad = indentation(text, after)
  if (paragraph && (pad.end === text.length || (marker.length > 1 && !/^1[.)]$/.test(marker)))) return
  if (pad.end === text.length) return { end: pad.end, indent: lead.width + marker.length + 1 }
  if (pad.width <= 4) return { end: pad.end, indent: lead.width + marker.length + pad.width }
  return { end: after + 1, indent: lead.width + marker.length + 1 }
}

/** Match only explicit quote markers and list continuation indentation on potential fence lines. */
function matchContainers(text: string, containers: readonly Container[]) {
  let start = 0
  let matched = 0
  for (const container of containers) {
    if (container.kind === 'quote') {
      const leading = indentation(text, start)
      if (leading.width > 3 || text[leading.end] !== '>') break
      start = leading.end + 1
      if (horizontal(text[start])) start++
    } else {
      let end = start
      let width = 0
      while (width < container.indent && end < text.length && horizontal(text[end])) {
        width += text[end++] === ' ' ? 1 : 4 - width % 4
      }
      if (width < container.indent && end !== text.length) break
      start = end
    }
    matched++
  }
  return { start, matched }
}

const HTML_BLOCK_TAG = /^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[ \t]|\/?>|$)/i
const HTML_TAG = /^(?:<\/[A-Za-z][\w-]*[ \t]*>|<[A-Za-z][\w-]*(?:[ \t]+[A-Za-z_:][\w.:-]*(?:[ \t]*=[ \t]*(?:[^"'=<>` \t]+|'[^']*'|"[^"]*"))?)*[ \t]*\/?>)[ \t]*$/
const RAW_TAG_END = /<\/(?:script|pre|style|textarea)>/i
const HTML_BLANK_END = 'blank'
type HtmlEnd = typeof HTML_BLANK_END | RegExp

/** Treat raw HTML blocks as ordinary Markdown, not as places to activate GenUI. */
function htmlBlock(text: string, paragraph: boolean, overlong: boolean): HtmlEnd | undefined {
  const ind = indentation(text, 0)
  if (ind.width > 3 || text[ind.end] !== '<') return
  const tail = text.slice(ind.end)
  if (/^<(?:script|pre|style|textarea)(?=[ \t>]|$)/i.test(tail)) return RAW_TAG_END
  if (tail.startsWith('<!--')) return /-->/
  if (tail.startsWith('<?')) return /\?>/
  if (tail.startsWith('<![CDATA[')) return /\]\]>/
  if (/^<![A-Za-z]/.test(tail)) return />/
  if (HTML_BLOCK_TAG.test(tail) || (!paragraph && (HTML_TAG.test(tail) ||
    (overlong && /^<\/?[A-Za-z][\w-]*(?:[ \t]|\/?>|$)/.test(tail))))) return HTML_BLANK_END
}

type MarkdownContext = {
  containers: Container[]
  paragraph: boolean
  indented?: boolean
  table?: boolean
  tableHeader?: { columns: number; inlineHtml: boolean }
  fence?: Fence
  html?: HtmlEnd
}

class MarkdownLine {
  private prefix = ''
  private released = false
  private readonly probe = new FenceLine()
  private context: MarkdownContext | undefined
  private nestedProbe: FenceLine | undefined
  private htmlTail = ''
  private htmlTerminated = false
  private blank = true
  private paragraphText = true
  private restoreLazyOnInvalidFence = false

  constructor(
    readonly offset: number,
    private readonly previous: MarkdownContext,
  ) {}

  private resolvePrefix(overlong: boolean) {
    const previous = this.previous
    const { start, matched } = matchContainers(this.prefix, previous.containers)
    const intact = matched === previous.containers.length
    const context: MarkdownContext = {
      containers: previous.containers.slice(0, matched),
      paragraph: previous.paragraph && intact,
      fence: intact ? previous.fence : undefined,
      html: intact ? previous.html : undefined,
    }
    let current = start
    this.context = context
    this.nestedProbe = new FenceLine()
    if (!context.fence && !context.html) {
      // On outdent, do not end a list while reading a lazy paragraph continuation.
      // A fence/heading/HTML block is never a lazy continuation.
      const unindented = this.prefix.slice(start)
      const indent = indentation(unindented, 0)
      const content = unindented.slice(indent.end)
      const possibleFence = new FenceLine()
      const previousLazy = previous.paragraph && !previous.indented && !intact
      if (previousLazy) possibleFence.read(unindented)
      const couldBeLazy = previousLazy && content &&
        (indent.width > 3 || (content[0] !== '>' && !atx.test(content) &&
          (overlong || !thematic.test(content)) && !footnote.test(content) &&
          !htmlBlock(unindented, true, overlong) && !listItem(this.prefix, start, false)))
      if (couldBeLazy) {
        if (!possibleFence.opening) {
          context.containers = previous.containers
          // A complete inline tag may start an HTML block on a lazy line. It
          // stays inside the old container and ends when that container ends.
          context.html = htmlBlock(unindented, false, overlong)
          this.readTail(unindented)
          return
        }
        // A later backtick in an overlong info string can still disqualify a fence.
        this.restoreLazyOnInvalidFence = overlong
      }

      const interruptingParagraph = context.paragraph
      for (;;) {
        const lead = indentation(this.prefix, current)
        if (lead.width <= 3 && this.prefix[lead.end] === '>') {
          current = lead.end + 1
          if (horizontal(this.prefix[current])) current++
          context.containers.push({ kind: 'quote' })
        } else {
          // List markers do not create containers on a thematic break.
          const content = this.prefix.slice(lead.end)
          if (lead.width <= 3 && thematic.test(content)) break
          const note = lead.width <= 3 ? footnote.exec(content) : undefined
          if (note) {
            current = indentation(this.prefix, lead.end + note[0].length).end
            context.containers.push({ kind: 'footnote', indent: 4 })
            context.paragraph = false
            continue
          }
          const item = listItem(this.prefix, current, interruptingParagraph)
          if (!item) break
          current = item.end
          context.containers.push({ kind: 'list', indent: item.indent })
        }
        context.paragraph = false
      }
      const tail = this.prefix.slice(current)
      const sameContainers = intact && context.containers.length === matched
      const paragraphBeforeHtml = context.paragraph && !(sameContainers && previous.indented)
      context.html = htmlBlock(tail, paragraphBeforeHtml, overlong)
      const leading = indentation(tail, 0)
      const leaf = tail.slice(leading.end)
      this.paragraphText = leading.width > 3 ||
        (!atx.test(leaf) && (overlong || !thematic.test(leaf)) && (!context.paragraph || !setext.test(leaf)))
      context.indented = leading.width > 3 && !paragraphBeforeHtml
      if (leading.width <= 3 && leaf) {
        const tableStart = sameContainers && !overlong && previous.tableHeader &&
          !setext.test(leaf) && tableDelimiter.test(leaf) && tableColumns(leaf) === previous.tableHeader.columns
        if (tableStart && previous.tableHeader?.inlineHtml) {
          // A GFM header is reparsed as a new block. A complete tag on that
          // would-be header line wins as HTML even after a paragraph.
          context.html = HTML_BLANK_END
        } else if (tableStart || (sameContainers && previous.table && this.paragraphText)) {
          context.table = true
        } else if (!overlong && this.paragraphText) {
          context.tableHeader = {
            columns: tableColumns(leaf),
            inlineHtml: paragraphBeforeHtml && htmlBlock(tail, false, false) === HTML_BLANK_END,
          }
        }
      }
    }
    this.readTail(this.prefix.slice(current))
  }

  private readTail(tail: string) {
    this.nestedProbe?.read(tail)
    if (this.blank && !onlyHorizontal.test(tail)) this.blank = false
    const html = this.context?.html
    if (html && html !== HTML_BLANK_END && !this.htmlTerminated) {
      const edge = this.htmlTail + tail.slice(0, 12)
      this.htmlTerminated = html.test(edge) || html.test(tail)
      this.htmlTail = tail.length >= 12 ? tail.slice(-12) : edge.slice(-12)
    }
  }

  read(fragment: string, emit: (offset: number, text: string) => void, offset: number) {
    const length = Math.min(fragment.length, GENUI_OPENER_LIMIT - this.prefix.length)
    if (length) this.prefix += copyFragment(fragment.slice(0, length))
    if (!this.context && length < fragment.length) this.resolvePrefix(true)
    if (length < fragment.length) this.readTail(fragment.slice(length))
    if (this.released) emit(offset, fragment)
    else {
      this.probe.read(fragment.slice(0, length))
      if (length < fragment.length || !this.probe.mayBeGenUi) {
        emit(this.offset, this.prefix)
        if (length < fragment.length) emit(offset + length, fragment.slice(length))
        this.released = true
      }
    }
  }

  finish(ending: string, emit: (offset: number, text: string) => void, end: number) {
    if (!this.context) this.resolvePrefix(false)
    const context = this.context!
    const probe = this.nestedProbe!
    if (this.restoreLazyOnInvalidFence && !probe.opening) context.containers = this.previous.containers
    let genUi: Fence | undefined
    if (context.fence) {
      if (probe.closes(context.fence)) context.fence = undefined
      context.paragraph = false
    } else if (context.html) {
      if (context.html === HTML_BLANK_END ? this.blank : this.htmlTerminated) context.html = undefined
      context.paragraph = false
    } else if (probe.opening) {
      const opening = probe.opening
      if (!this.released && !context.containers.length && this.probe.genUi) genUi = opening
      else context.fence = opening
      context.paragraph = false
    } else {
      context.paragraph = this.paragraphText && !this.blank && !context.table
    }
    if (context.fence || context.html || genUi || this.blank) {
      context.indented = undefined
      context.table = undefined
      context.tableHeader = undefined
    }
    if (!genUi) {
      if (!this.released) emit(this.offset, this.prefix)
      emit(end - ending.length, ending)
    }
    return { genUi, context }
  }
}

type BufferedBlock = { guard: Guard; fragments: string[] }
type Block = { offset: number; fence: Fence; body: BufferedBlock | undefined }

class BodyLine {
  private readonly probe = new FenceLine()
  private held: BufferedBlock | undefined
  private heldLimit = false
  private candidate = true

  constructor(private readonly block: Block) {}

  read(fragment: string, append: (fragment: string) => void) {
    if (this.candidate) {
      this.probe.read(fragment)
      this.candidate = this.probe.mayClose(this.block.fence)
    }
    if (!this.block.body) return
    if (!this.candidate) {
      this.flush(append)
      append(fragment)
    } else if (!this.heldLimit) {
      // An ambiguous line might be an arbitrarily long closer. Do not charge it to
      // the body yet. Retain at most one bounded fragment past the guard's limit so
      // replay can identify the first limit hit regardless of transport chunking.
      this.held ??= { guard: createGenUiJsonGuard(), fragments: [] }
      for (let i = 0; i < fragment.length && !this.heldLimit; i += 1024) {
        const part = copyFragment(fragment.slice(i, i + 1024))
        this.held.fragments.push(part)
        this.heldLimit = this.held.guard.push(part) !== undefined
      }
    }
  }

  flush(append: (fragment: string) => void) {
    if (this.held) for (const fragment of this.held.fragments) append(fragment)
    this.held = undefined
    this.heldLimit = false
  }

  get closes() {
    return this.candidate && this.probe.closes(this.block.fence)
  }
}

export function createGenUiStream<T>(validate: GenUiStreamValidator<T>): GenUiStream<T> {
  let position = 0
  let previous: MarkdownContext = { containers: [], paragraph: false }
  let line = new MarkdownLine(position, previous)
  let block: Block | undefined
  let bodyLine: BodyLine | undefined
  let pendingCr = false
  let finished = false
  let patches: GenUiPatch<T>[] = []
  let markdown: { offset: number; parts: string[] } | undefined
  const breaks = /[\r\n]/g

  function flushMarkdown() {
    if (!markdown) return
    patches.push({ kind: 'markdown', offset: markdown.offset, text: markdown.parts.join('') })
    markdown = undefined
  }

  function emit(offset: number, text: string) {
    if (!text) return
    markdown ??= { offset, parts: [] }
    markdown.parts.push(text)
  }

  function fallback(reason: string) {
    if (!block?.body) return
    block.body = undefined
    patches.push({ kind: 'fallback', offset: block.offset, reason })
  }

  function append(fragment: string) {
    const body = block?.body
    if (!body || !fragment) return
    const error = body.guard.push(fragment)
    if (error) fallback(error)
    else body.fragments.push(copyFragment(fragment))
  }

  function read(fragment: string) {
    if (!fragment) return
    if (position === 0 && fragment.charCodeAt(0) === 0xfeff) {
      // Markdown ignores one source-leading BOM, but Markdown patches still preserve it.
      emit(position++, fragment[0])
      line = new MarkdownLine(position, previous)
      fragment = fragment.slice(1)
      if (!fragment) return
    }
    if (bodyLine) bodyLine.read(fragment, append)
    else line.read(fragment, emit, position)
    position += fragment.length
  }

  function finishLine(ending: string, cancel = false) {
    position += ending.length
    if (block && bodyLine) {
      if (!cancel && bodyLine.closes) {
        if (block.body) {
          const error = block.body.guard.finish()
          if (error) fallback(error)
          else {
            try {
              const validation = validate(block.body.fragments.join(''))
              if (validation.ok) patches.push({ kind: 'ui', offset: block.offset, value: validation.value })
              else fallback(validation.reason)
            } catch {
              fallback('validation-error')
            }
          }
        }
        block = undefined
        bodyLine = undefined
        line = new MarkdownLine(position, previous)
      } else if (!cancel) {
        bodyLine.flush(append)
        append(ending)
        bodyLine = new BodyLine(block)
      }
    } else {
      const result = line.finish(ending, emit, position)
      previous = result.context
      if (result.genUi) {
        flushMarkdown()
        block = { offset: line.offset, fence: result.genUi, body: { guard: createGenUiJsonGuard(), fragments: [] } }
        patches.push({ kind: 'pending', offset: line.offset })
        bodyLine = new BodyLine(block)
      } else line = new MarkdownLine(position, previous)
    }
  }

  function takePatches() {
    flushMarkdown()
    const result = patches
    patches = []
    return result
  }

  return {
    push(chunk) {
      if (finished || !chunk) return []
      let from = 0
      if (pendingCr) {
        pendingCr = false
        from = chunk[0] === '\n' ? 1 : 0
        finishLine(from ? '\r\n' : '\r')
      }
      while (from < chunk.length) {
        breaks.lastIndex = from
        const match = breaks.exec(chunk)
        if (!match) {
          read(chunk.slice(from))
          break
        }
        const end = match.index
        read(chunk.slice(from, end))
        if (match[0] === '\r' && end + 1 === chunk.length) {
          pendingCr = true
          break
        }
        from = end + (match[0] === '\r' && chunk[end + 1] === '\n' ? 2 : 1)
        finishLine(chunk.slice(end, from))
      }
      return takePatches()
    },
    finish(mode = 'eof') {
      if (finished) return []
      finished = true
      const cancel = mode === 'cancel'
      if (pendingCr || block || position > line.offset) finishLine(pendingCr ? '\r' : '', cancel)
      if (block?.body) fallback(cancel ? 'cancelled' : 'unclosed')
      block = undefined
      bodyLine = undefined
      return takePatches()
    },
  }
}

export type GenUiSegment<T> = Exclude<GenUiPatch<T>, { kind: 'pending' }>

/** Whole-message convenience (same rules as streaming through EOF). */
export function splitGenUiMarkdown<T>(text: string, validate: GenUiStreamValidator<T>): GenUiSegment<T>[] {
  const stream = createGenUiStream(validate)
  const segments: GenUiSegment<T>[] = []
  let markdown: { offset: number; parts: string[] } | undefined
  for (const patch of [...stream.push(text), ...stream.finish()]) {
    if (patch.kind === 'markdown') {
      markdown ??= { offset: patch.offset, parts: [] }
      markdown.parts.push(patch.text)
    } else if (patch.kind !== 'pending') {
      if (markdown) segments.push({ kind: 'markdown', offset: markdown.offset, text: markdown.parts.join('') })
      markdown = undefined
      segments.push(patch)
    }
  }
  if (markdown) segments.push({ kind: 'markdown', offset: markdown.offset, text: markdown.parts.join('') })
  return segments
}
