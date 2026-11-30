"""Provider-independent fenced GenUI instructions for conversations (§10.11)."""

from __future__ import annotations

import json
from functools import cache
from typing import Any

from .catalog import Schema, catalog, resolve, union
from .validation import arguments_to_fence

_EXAMPLE_ROOTS: tuple[dict[str, Any], ...] = (
    {
        "type": "bar", "id": "costs", "title": "Monthly costs", "yLabel": "USD",
        "series": [{"id": "cost", "label": "Cost", "points": [{"x": "Apr", "y": 42}, {"x": "May", "y": 48}]}],
    },
    {
        "type": "card", "id": "estimate", "title": "Cost estimator",
        "children": [
            {"type": "slider", "id": "units", "label": "Units", "min": 0, "max": 10, "step": 1, "initial": 2},
            {
                "type": "calculator", "id": "subtotal", "label": "Subtotal", "operation": "multiply",
                "operands": [{"kind": "slider", "id": "units"}, {"kind": "literal", "value": 24}],
            },
            {"type": "button", "id": "reset", "label": "Reset estimate", "action": {"kind": "reset"}},
            {
                "type": "button", "id": "draft", "label": "Ask about this estimate",
                "action": {"kind": "suggest-message", "text": "Explain the assumptions in the estimate."},
            },
        ],
    },
)


def _type_text(schema: Schema) -> str:
    if "$ref" in schema:
        return schema["$ref"].rsplit("/", 1)[-1]
    if choices := union(schema):
        return " | ".join(_type_text(choice) for choice in choices)
    if "const" in schema:
        return json.dumps(schema["const"])
    if "enum" in schema:
        return " | ".join(json.dumps(item) for item in schema["enum"])
    kind = schema["type"]
    if kind == "array":
        return f"array<{_type_text(schema['items'])}> [{schema['minItems']}..{schema['maxItems']} items]"
    if "minLength" in schema and "maxLength" in schema:
        return f"{kind} [{schema['minLength']}..{schema['maxLength']} characters]"
    if "minimum" in schema and "maximum" in schema:
        return f"{kind} [{schema['minimum']}..{schema['maximum']}]"
    return kind


def _fields(schema: Schema, *, component: bool = False) -> str:
    required = schema["required"]
    fields = []
    for name, field in schema["properties"].items():
        if component and name in {"type", "id"}:
            continue
        marker = "" if name in required else "?"
        fields.append(f"{name}{marker}: {_type_text(field)}")
    return "; ".join(fields) or "no other fields"


def _catalog_text(schema: Schema) -> str:
    definitions = schema["$defs"]
    components: dict[str, list[str]] = {}
    component_names = {"component"}
    for choice in definitions["component"]["oneOf"]:
        reference = choice["$ref"]
        component_names.add(reference.rsplit("/", 1)[-1])
        variant = resolve(reference)
        components.setdefault(_fields(variant, component=True), []).append(variant["properties"]["type"]["const"])
    component_lines = [f"- {' / '.join(types)}: {fields}" for fields, types in components.items()]
    data_lines = [
        f"- {name}: {_fields(item) if item.get('type') == 'object' else _type_text(item)}"
        for name, item in definitions.items() if name not in component_names
    ]
    return "\n".join([
        "Component catalog (in addition to required type and id; '?' marks an optional property):",
        *component_lines,
        "Data shapes (closed objects when fields are listed):",
        *data_lines,
    ])


@cache
def chat_genui_instructions() -> str:
    """Describe optional fenced Markdown; no native tool or response format is assumed."""
    schema = catalog()
    limits = schema["x-genui-limits"]
    version = schema["properties"]["version"]["const"]
    catalog_text = _catalog_text(schema)
    examples = "\n\n".join(
        arguments_to_fence(json.dumps({"version": version, "root": root})) for root in _EXAMPLE_ROOTS
    )
    return f"""GenUI v{version} (optional, for user-facing Studio chat)

Answer normally in Markdown. Use GenUI only when a chart, diagram, structured data view or
local interactive control materially helps the user. Plain text is preferable for simple answers,
ordinary status updates, and when the necessary data is unavailable. There is no requirement to
emit GenUI, and no change to the normal response format. Use real or clearly labeled illustrative
data, not invented facts. Give needed context or takeaways in prose.

For each widget, start a top-level Markdown fence with the line ```genui and end it with a
line of three backticks. Leave blank lines between the fence and prose. Do not indent it or nest it in
another fence, list, block quote, or HTML. Each body is exactly one JSON object with "version": {version}
(numeric) and "root": one component. Use valid JSON: no comments, trailing commas, duplicate keys,
unknown properties, unpaired surrogates, NaN or infinity. Omit optional properties when unused;
null is not a placeholder in fenced Markdown. All objects are closed and strings are literal
display text, never Markdown, HTML, CSS, executable code, URLs, or UI property/event names.

Every component has its own unique id within the fence. Identifiers are 1–64 lowercase ASCII
characters starting with a letter, then letters, digits, underscores or hyphens; do not use
constructor, prototype or __proto__. Keep IDs stable when updating the same logical items.
Item IDs are unique within each collection. Only card, h-stack, v-stack, grid and collapsible
contain components in their ordered children; charts, data views, and local controls are leaves.
Respect collection and scalar bounds below. Per fence: at most {limits['maxBytes']:,} UTF-8
body bytes (including whitespace and body line endings), {limits['maxDepth']} nested JSON
containers including the document, {limits['maxNodes']} component objects, {limits['maxData']:,}
JSON values including containers but not keys, and {limits['maxString']:,} UTF-16 code units
per decoded string or property name.

Additional rules and local state:
- Chart points and series follow authored order. Pie and donut need at least one positive slice.
  Progress value cannot exceed max. Table rows have one cell per column in the authored order.
- Flow, architecture and dependency edges reference node IDs in that same diagram; cycles
  are allowed. Sequence messages reference participant IDs in that sequence, in authored
  order. A tree has exactly one root with no parent, valid local parent IDs, and no cycles.
  Timeline events use authored order and at is display text, not a parsed date.
- When selectable is true, a row, slice, graph/tree node or event selection is local and
  starts unselected. Collapsible open defaults to false. State is scoped to one fence;
  controls never call tools, endpoints or submit forms.
- Slider: min < max, step > 0; initial and max must be on the grid min + n * step with
  representable adjacent steps and integer n in the safe binary64 range. Use simple ranges.
  Radio/select initial, if present, names an option ID; otherwise unselected. Input starts
  empty unless initial is provided and enforces maxLength in UTF-16 code units.
- Calculator operands are literals or IDs of slider components anywhere in this fence.
  Subtract and divide take exactly two operands, the other operations 2–16. Results are
  read-only binary64 numbers; division by zero and non-finite results show an error.
- Buttons have exactly one action and only activate on an explicit user gesture. Reset
  affects only this fence. Suggest-message offers literal text as a composer draft, without
  interpolation, sending, or silently replacing an existing draft. No other actions are allowed.

{catalog_text}

Examples (adapt them to the user's request rather than repeating their data):

{examples}"""
