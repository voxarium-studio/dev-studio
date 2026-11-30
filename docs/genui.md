# GenUI v1 — assistant Markdown contract

GenUI is an opt-in, inert UI description embedded in assistant Markdown. It is a
display projection, not an agent event or transcript format change (Studio spec §10.4,
§10.6 and §10.11). VS-252 supplies the wire contract, validator, segmenter, registry
and local state helpers. It does not mount components or change provider prompts,
chat events, persistence, or the existing Markdown renderer.

## Wire format

A GenUI fence contains one JSON document: `{"version":1,"root":{…}}`. The version is the
number 1: no coercion, recovery from malformed JSON, or partial rendering. Objects
are closed at every level, including nested data, operands and actions. Duplicate
JSON keys (including escaped aliases) and unpaired Unicode surrogates are invalid.
Strings are literal text, not
Markdown, HTML, diagrams-as-code, CSS, URLs, Vue props, event names or executable
snippets. Show angle brackets as characters; never pass GenUI strings to an
HTML/Markdown or template interpreter.

Example: a chart and calculator sharing a layout. The calculation reads one local slider.

````markdown
Estimated costs:

```genui
{
  "version": 1,
  "root": {
    "type": "card", "id": "estimate", "title": "Estimate",
    "children": [
      {"type": "bar", "id": "costs", "series": [
        {"id": "cost", "label": "Cost", "points": [{"x":"Apr","y":42},{"x":"May","y":48}]}
      ]},
      {"type": "slider", "id": "units", "label": "Units", "min": 0, "max": 10,
       "step": 1, "initial": 2},
      {"type": "calculator", "id": "subtotal", "label": "Subtotal", "operation": "multiply",
       "operands": [{"kind":"slider","id":"units"},{"kind":"literal","value":24}]},
      {"type": "button", "id": "reset", "label": "Reset", "action": {"kind": "reset"}},
      {"type": "button", "id": "draft", "label": "Ask for an explanation",
       "action": {"kind":"suggest-message","text":"Explain the cost estimate."}}
    ]
  }
}
```

Actual costs may vary.
````

## Catalog and semantic checks

The canonical [Draft 2020-12 schema](https://json-schema.org/draft/2020-12)
is [backend/voxarium_studio/teams/genui/schema.json](../backend/voxarium_studio/teams/genui/schema.json).
Every component has required `type` and `id`. The schema specifies each required and
optional field, enum, per-collection cap and scalar range. This table is an overview.

| Types | Shape and interpretation |
| --- | --- |
| `bar`, `line`, `area` | Labeled `series` of ordered `points` with string or numeric `x` and numeric `y`. Optional title and axis labels. |
| `scatter` | Same structure, but both coordinates are numeric. |
| `pie`, `donut` | `slices` of labeled nonnegative values, at least one positive. Optional selection by slice ID. |
| `progress`, `metric` | Progress is `value` of `max`; value cannot exceed max. Metric has numeric `value`, optionally `unit` and `delta`. |
| `table` | Ordered labeled `columns` and `rows` with scalar `cells`; each row has one cell per column. Optional selection by row ID. |
| `flow`, `architecture`, `dependency` | Labeled `nodes` and directed `edges` with `from`/`to` in this diagram. Cycles are allowed: the graph describes rather than executes dependencies. Optional selection by node ID. |
| `sequence` | Labeled `participants` and ordered `messages`, with local participant IDs in `from`/`to`. |
| `tree` | Labeled `nodes` with optional `parent` referencing this tree; exactly one root without a parent, no cycles. Optional selection by node ID. |
| `timeline` | Ordered `events` with label, an `at` display string and optional detail; no dates inferred or reordered. Optional selection by event ID. |
| `card`, `h-stack`, `v-stack`, `grid`, `collapsible` | Only these compose ordered `children`. Grid has a fixed column count, card optionally has title/detail, collapsible has title and local `open` (default false). |
| `divider`, `badge` | Leaves. Divider label is optional, badge has a label and optional semantic tone. |
| `slider`, `checkbox` | Typed local values with authored `initial`. Slider has `min < max` and positive `step`. Both max and initial must lie on its grid (see `slider.ts` for IEEE-754 tolerance); adjacent steps must be representable at the endpoints. |
| `radio`, `select`, `input` | Radio/select offer labeled `options`. An optional `initial` names an option; otherwise the value is null. Input is editable text (default empty); initial and later values obey `maxLength` in UTF-16 code units. |
| `calculator` | `sum`, `subtract`, `multiply`, `divide`, `min`, `max`, `average`. Two literal/slider operands for subtract/divide, 2–16 for the rest. Slider references resolve anywhere in this fence by component ID. Read-only results use IEEE-754 binary64 on current values; division by zero and non-finite results are typed errors. |
| `button` | A label and exactly one closed action. No URLs, commands, tools, endpoints, interpolation, or implicit submission. |

IDs are lowercase ASCII, start with a letter, and may contain digits, underscores and
hyphens (1–64 characters). Prototype-related names are invalid. Component IDs are unique
throughout one fence, including across branches. IDs in each item array (series, slices,
columns, rows, graph nodes, graph edges, participants, messages, tree nodes, events, options)
are unique within that array. Preserve IDs on authored updates when the logical item is
unchanged; do not derive them from a translated label or list index.

The JSON Schema covers structure and is interpreted in the client by the
[eval-free cfworker validator](https://github.com/cfworker/cfworker/tree/main/packages/json-schema).
`validateGenUi` also applies lexical limits and checks
references, uniqueness, cross-field relations, and finite numbers before returning a
deeply frozen document.

## Local state and actions

Create one `createGenUiSession(document)` per **validated fence**, keyed by conversation and
message identity plus the parser's block key. Use node IDs within that instance. An option,
row, slice, graph/tree node or event selection holds its ID or `null`; a nonselectable
visualization has no mutable value. `setValue(id, value)` returns false when the ID is not
a local control or the value is invalid. Nothing is shared with another fence or persisted.

- Call `session.activate(buttonId)` only on explicit user activation. `reset` restores this
  fence's original values and selections; it does not reset chat or touch another fence.
- `suggest-message` returns literal text for a proposed draft in the same conversation.
  The trusted host may offer the draft without silently overwriting existing input.
  Sending remains a separate, user-controlled composer action. There is no dispatch
  by a model-provided name and no interpolation of local values.
- `session.calculate(id)` is pure and reads current local slider values. Editing a control
  or computing a result does not activate a button.

## Resources and provider API

The body limit is **65,536 UTF-8 bytes**, including whitespace and line endings, but not
framing lines. JSON may have **32 nested containers** (the document counts as one),
**128 component objects**, and **8,192 JSON values** (containers and scalars, not keys).
Decoded strings and property names may not exceed **4,096 UTF-16 code units**.
The lexical guard enforces those limits as input arrives, even for unfinished strings
and containers. Smaller field and array bounds in the schema also apply.

The frontend imports the **provider schema itself**, not a mirror. A Python provider can
load the same schema from the installed wheel, with no checkout or network request:

```python
import json
from importlib.resources import files

schema = json.loads(
    files("voxarium_studio").joinpath("teams", "genui", "schema.json").read_text(encoding="utf-8")
)
# Optional structural precheck with jsonschema (not a provider dependency):
# jsonschema.Draft202012Validator(schema).validate(document)
```

Providers can use the schema to generate assistant prose/fences or precheck well-formed
output. JSON Schema alone is not the hostile-input gate: its standard keywords do not
implement byte/token budgets, duplicate-key checks, or the cross-field rules above.
The client validates even if a provider prechecked the output.

## TypeScript and registration

`frontend/src/lib/genui/index.ts` is the public seam. `validateGenUi(body)` accepts only
a string and returns `GenUiValidation` (`{ok:true,value}` or `{ok:false,reason}`).
No partial UI is returned. Generated readonly types include `GenUiDocument`,
`GenUiComponent`, and each variant. `GenUiNode<'slider'>` narrows by tag.
Types help write renderers; they do not replace runtime validation.

Use `createGenUiRegistry<T>()` for host-owned adapters; `register(type, adapter)` rejects
unknown or duplicate types, and `get(type)` returns the adapter or undefined. For callbacks,
`createGenUiDispatch<Context, Result>()` narrows each handler to its registered variant.
Registration does not make any additional model payload valid.

To add a type, define a closed schema in `$defs`, reference it once from
`$defs.component.oneOf` with a unique literal `type`, and run `npm run genui:generate`.
Register its renderer with the host; if needed, add a cross-field rule and a local state
registration in the respective modules. Add an acceptance fixture and rejection cases.
The registry's known keys derive from the schema; it and the parser need no new branch
for a type. Composition uses the reserved `children` relationship. Changing it, the
fence grammar, or existing wire semantics requires a version decision, not an adapter.

## Incremental Markdown

Use `createGenUiStream(validateGenUi)` for one append-only assistant-text item.
The opener is a **top-level** backtick or tilde fence: 0–3 leading spaces, at
least three matching markers, and exactly the literal case-sensitive info string
`genui` (surrounding spaces/tabs allowed, no extra metadata). Opener content is capped
at 256 UTF-16 code units excluding the line ending. A closer has 0–3 leading spaces,
the same marker repeated at least as many times, and optional trailing spaces/tabs.
Ordinary fences, nested code, indented code and HTML blocks remain Markdown.
The scanner recognizes fences and enclosing blocks but does not render Markdown.
LF, CRLF and lone CR are recognized without normalizing adjacent text.

```ts
import { createGenUiStream, splitGenUiMarkdown, validateGenUi } from '@/lib/genui'

const stream = createGenUiStream(validateGenUi)
const updates = stream.push(assistantDelta)
const tail = stream.finish(wasCancelled ? 'cancel' : 'eof')
// For already complete history:
const segments = splitGenUiMarkdown(assistantMarkdown, validateGenUi)
```

`push` and `finish` return ordered `GenUiPatch<GenUiDocument>[]`. Apply in order:

| Kind | Consumer action |
| --- | --- |
| `markdown` | Append this exact Markdown text fragment. Coalesce with the adjacent Markdown segment if present; don't parse each fragment on its own. |
| `pending` | Insert a placeholder with no payload. A split marker can remain undecided until the full opener line is known. |
| `ui` | Replace the placeholder with the deeply frozen, validated document. |
| `fallback` | Replace the placeholder with an inert localized text notice based on `reason`; no raw GenUI body is exposed or passed to Markdown. |

`offset` is a UTF-16 offset in the source item, including all line-ending code units.
It keys a GenUI segment from pending through completion and is
independent of chunk boundaries. Once complete, a block receives no further
updates. A whole close line is required before validation. Normal EOF may terminate
the closing line without a trailing newline; without a closer it produces
`unclosed`. Cancel yields `cancelled` for any still-pending block and does not
promote an unconfirmed closer. On a resource limit violation the parser produces
a terminal fallback immediately and skips to the matching closer before emitting
more Markdown. An overlong possible closer is considered framing only if it
actually closes; probing it uses bounded memory. Further calls after `finish`
return no patches.

Feed only assistant text for the chosen chat surface. Current providers may emit
`AgentEvent.text` deltas along with `data.stream_text` cumulative snapshots (§10.6);
the persisted transcript and `team.chat.message` events can carry cumulative text
on the same row. Do **not** feed snapshots as deltas. If projecting a cumulative row,
feed its newly appended suffix; rebuild that item's projection when its prefix
changes instead of replaying the snapshot into the old parser. Do not bridge
distinct transcript entries, role changes or tool events.

## Studio chat host

The shared `ConversationPanel` enables `GenUiResponse` only for assistant
`text` in Chats (page and popup) and the Producer conversation. The task
transcript, notes, summaries, tools and user messages keep their existing rendering.
The compact activity preview uses the same redacted projection as the body.
During a stream, settled Markdown regions and validated widgets are reused.
The changing prose region uses the normal Markdown renderer; reference
definitions that cross a rich block are resolved once the item settles.

The stored form, event shape and adapter capabilities are described in
[GenUI providers](genui-providers.md). Replay and REST render the same local
controls with authored defaults, but never enable an external draft effect.
A trusted gesture can offer a draft only from a newly delivered answer in the
visible conversation and only while its existing composer is empty. It does not
send the draft or request a model. After a transport gap, effects fail closed
until the next socket hello; visual and local interactions remain available.

For the dev-only showcase and built chat verification, see
[VS-255 verification](verification/genui-chat.md).

## Verification

From `frontend/`:

```powershell
npm run genui:generate
npm test -- src/lib/genui
npm test -- src/lib/genui src/lib/transcript.spec.ts
npm run typecheck
```

The tests under `frontend/src/lib/genui/` exercise schema/catalog parity, typed
registration, local state, fence boundaries, recovery, and early resource caps.
The generator parity test also checks the checked-in `schema-types.ts` against a fresh
render of the canonical Python package asset.

From the repository root, the packaged schema was verified against the source bytes
and checked with Python's Draft 2020-12 validator (using the existing backend dev venv):

```powershell
$task = Join-Path $PWD '.voxarium_studio/temp/TASK-252'
uv build --wheel --out-dir "$task/wheel" backend
backend/.venv/Scripts/python.exe -c "import json,pathlib,zipfile; from jsonschema import Draft202012Validator as V; p='voxarium_studio/teams/genui/schema.json'; w=next(pathlib.Path('.voxarium_studio/temp/TASK-252/wheel').glob('*.whl')); b=zipfile.ZipFile(w).read(p); assert b==pathlib.Path('backend',p).read_bytes(); s=json.loads(b); V.check_schema(s); v=V(s); v.validate(dict(version=1,root=dict(type='divider',id='demo'))); assert not v.is_valid(dict(version=1,root=dict(type='divider',id='constructor')))"
```
