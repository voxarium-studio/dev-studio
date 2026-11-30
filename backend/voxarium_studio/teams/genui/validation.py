"""Validate a completed provider document, then frame only canonical JSON.

The frontend is still the authority on what renders. These checks keep invalid
native calls out of assistant Markdown and mirror docs/genui.md and the client's
validate.ts, rules.ts and slider.ts without a separate structural catalog.
"""

from __future__ import annotations

import json
import math
import re
import sys
from typing import Any, NoReturn

from .catalog import Schema, accepts_null, catalog, resolve, union

_UNSAFE_KEYS = {"__proto__", "constructor", "prototype"}
_SURROGATE = re.compile(r"[\ud800-\udfff]")
_JSON_LEAF_TYPES = {"string": str, "boolean": bool, "null": type(None)}
_MAX_SAFE_INTEGER = (1 << 53) - 1


class _InvalidGenUi(ValueError):
    """Carries a fixed diagnostic, never an excerpt of the model's input."""


def _invalid_json(_: str) -> NoReturn:
    raise _InvalidGenUi("Invalid GenUI JSON")


def _pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in _UNSAFE_KEYS or key in obj:
            raise _InvalidGenUi("Unsafe or duplicate GenUI property")
        obj[key] = value
    return obj


def _preflight(arguments: str, limits: dict[str, int], *, native: bool) -> None:
    # The native transport can have null placeholders, Unicode escapes, and
    # formatting which do not enter the fence. Bound it separately; the wire
    # limit is applied again to the actual emitted JSON line and its LF.
    max_bytes = limits["maxBytes"] * (4 if native else 1)
    if not isinstance(arguments, str) or len(arguments) > max_bytes:
        raise _InvalidGenUi("Invalid or oversized GenUI JSON")
    try:
        if len(arguments.encode("utf-8")) > max_bytes:
            raise _InvalidGenUi("Oversized GenUI JSON")
    except UnicodeEncodeError:
        raise _InvalidGenUi("Invalid GenUI Unicode") from None

    # Bound nesting before handing the string to Python's recursive parser.
    depth = 0
    in_string = escaped = False
    for char in arguments:
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
        elif char == '"':
            in_string = True
        elif char in "{[":
            depth += 1
            if depth > limits["maxDepth"]:
                raise _InvalidGenUi("GenUI nesting limit exceeded")
        elif char in "}]":
            depth -= 1
            if depth < 0:
                raise _InvalidGenUi("Invalid GenUI JSON")


def _utf16_length(value: str) -> int:
    return len(value) + sum(ord(char) > 0xFFFF for char in value)


def _check_raw_values(value: Any, limits: dict[str, int]) -> None:
    # The raw document can have at most one placeholder per optional property;
    # the canonical value budget is applied after the schema-guided projection.
    work = [value]
    while work:
        item = work.pop()
        if isinstance(item, str):
            if _SURROGATE.search(item) or _utf16_length(item) > limits["maxString"]:
                raise _InvalidGenUi("Invalid or oversized GenUI string")
        elif isinstance(item, float):
            if not math.isfinite(item):
                raise _InvalidGenUi("Non-finite GenUI number")
        elif isinstance(item, dict):
            for key in item:
                if _SURROGATE.search(key) or _utf16_length(key) > limits["maxString"]:
                    raise _InvalidGenUi("Invalid or oversized GenUI property name")
            work.extend(item.values())
        elif isinstance(item, list):
            work.extend(item)


def _normalize(value: Any, schema: Schema, *, native: bool) -> Any:
    """The closed schema vocabulary used by the bundled v1 catalog, not a general
    JSON Schema implementation. Reject unsupported catalog keywords on load.
    """
    if "$ref" in schema:
        return _normalize(value, resolve(schema["$ref"]), native=native)
    if choices := union(schema):
        matches = []
        for choice in choices:
            try:
                result = _normalize(value, choice, native=native)
            except _InvalidGenUi:
                continue
            if "anyOf" in schema:
                return result
            matches.append(result)
        if len(matches) == 1:
            return matches[0]
        raise _InvalidGenUi("Invalid GenUI variant")

    kind = schema["type"]
    if kind == "object":
        properties = schema["properties"]
        required = frozenset(schema["required"])
        if not isinstance(value, dict) or value.keys() - properties.keys() or required - value.keys():
            raise _InvalidGenUi("Invalid GenUI object properties")
        result = {}
        for key, field in properties.items():
            if key not in value:
                continue
            item = value[key]
            if native and item is None and key not in required and not accepts_null(field):
                continue  # Only a declared, non-null optional field is a placeholder.
            result[key] = _normalize(item, field, native=native)
        return result
    if kind == "array":
        if not isinstance(value, list) or not schema["minItems"] <= len(value) <= schema["maxItems"]:
            raise _InvalidGenUi("Invalid GenUI array or length")
        return [_normalize(item, schema["items"], native=native) for item in value]

    if kind in {"number", "integer"}:
        # Decode all JSON numerals as IEEE-754, just like JSON.parse. Booleans
        # never pass, and integral spellings such as 1e0 still denote version 1.
        if type(value) is not float or (kind == "integer" and not value.is_integer()):
            raise _InvalidGenUi("Invalid GenUI number type")
        if not schema.get("minimum", -math.inf) <= value <= schema.get("maximum", math.inf):
            raise _InvalidGenUi("GenUI number out of range")
        if value.is_integer() and (value != 0 or math.copysign(1, value) > 0):
            value = int(value)
    elif type(value) is not _JSON_LEAF_TYPES[kind]:
        raise _InvalidGenUi("Invalid GenUI scalar type")

    if ("const" in schema and value != schema["const"]) or (
        "enum" in schema and value not in schema["enum"]
    ):
        raise _InvalidGenUi("Invalid GenUI scalar value")
    if kind == "string":
        # Standard schema length is measured in code points, unlike the global
        # and input control limits, which follow the JavaScript UTF-16 length.
        if not schema.get("minLength", 0) <= len(value) <= schema.get("maxLength", math.inf):
            raise _InvalidGenUi("GenUI text length out of range")
        if "pattern" in schema and re.search(schema["pattern"], value) is None:
            raise _InvalidGenUi("Invalid GenUI identifier")
    return value


def _ids(items: list[dict]) -> set[str]:
    ids = {item["id"] for item in items}
    if len(ids) != len(items):
        raise _InvalidGenUi("Duplicate GenUI item IDs")
    return ids


def _check_graph(vertices: list[dict], edges: list[dict]) -> None:
    ids = _ids(vertices)
    _ids(edges)
    if any(edge["from"] not in ids or edge["to"] not in ids for edge in edges):
        raise _InvalidGenUi("Invalid GenUI diagram endpoints")


def _check_tree(items: list[dict]) -> None:
    _ids(items)
    parents = {item["id"]: item.get("parent") for item in items}
    roots = {item for item, parent in parents.items() if parent is None}
    if len(roots) != 1 or any(p is not None and p not in parents for p in parents.values()):
        raise _InvalidGenUi("Invalid GenUI tree parents")

    visited = roots
    for item in parents:
        current: str | None = item
        path: set[str] = set()
        while current is not None and current not in visited:
            if current in path:
                raise _InvalidGenUi("Cyclic GenUI tree")
            path.add(current)
            current = parents[current]
        visited.update(path)


def _on_slider_grid(minimum: float, maximum: float, step: float, value: float) -> bool:
    if not minimum <= value <= maximum:
        return False
    k = (value - minimum) / step
    floor = math.floor(k)
    nearest = floor + (k - floor >= 0.5)  # Math.round for nonnegative k.
    return nearest <= _MAX_SAFE_INTEGER and (
        abs(k - nearest) <= min(1e-6, max(1, abs(k)) * sys.float_info.epsilon * 8)
    )


def _check_relations(root: dict, max_nodes: int) -> None:
    nodes: dict[str, dict] = {}
    work = [root]
    while work:
        node = work.pop()
        if node["id"] in nodes:
            raise _InvalidGenUi("Duplicate GenUI component ID")
        if len(nodes) >= max_nodes:
            raise _InvalidGenUi("GenUI component limit exceeded")
        nodes[node["id"]] = node
        work.extend(node.get("children", ()))

    for node in nodes.values():
        kind = node["type"]
        if kind in {"bar", "line", "area", "scatter"}:
            _ids(node["series"])
        elif kind in {"pie", "donut"}:
            _ids(node["slices"])
            if not any(item["value"] > 0 for item in node["slices"]):
                raise _InvalidGenUi("GenUI pie requires a positive slice")
        elif kind == "progress" and node["value"] > node["max"]:
            raise _InvalidGenUi("GenUI progress exceeds its maximum")
        elif kind == "table":
            columns = _ids(node["columns"])
            _ids(node["rows"])
            if any(len(row["cells"]) != len(columns) for row in node["rows"]):
                raise _InvalidGenUi("GenUI row width does not match its columns")
        elif kind in {"flow", "architecture", "dependency"}:
            _check_graph(node["nodes"], node["edges"])
        elif kind == "sequence":
            _check_graph(node["participants"], node["messages"])
        elif kind == "timeline":
            _ids(node["events"])
        elif kind == "tree":
            _check_tree(node["nodes"])
        elif kind == "slider":
            minimum, maximum, step = (float(node[key]) for key in ("min", "max", "step"))
            if (
                minimum >= maximum
                or step > maximum - minimum
                or minimum + step == minimum
                or maximum - step == maximum
                or not _on_slider_grid(minimum, maximum, step, node["initial"])
                or not _on_slider_grid(minimum, maximum, step, maximum)
            ):
                raise _InvalidGenUi("Unrepresentable or off-grid GenUI slider")
        elif kind in {"radio", "select"}:
            options = _ids(node["options"])
            if "initial" in node and node["initial"] not in options:
                raise _InvalidGenUi("Invalid GenUI initial option")
        elif kind == "input" and _utf16_length(node.get("initial", "")) > node["maxLength"]:
            raise _InvalidGenUi("GenUI input exceeds its maximum length")
        elif kind == "calculator":
            operands = node["operands"]
            if node["operation"] in {"subtract", "divide"} and len(operands) != 2:
                raise _InvalidGenUi("Invalid GenUI calculator arity")
            if any(
                item["kind"] == "slider" and nodes.get(item["id"], {}).get("type") != "slider"
                for item in operands
            ):
                raise _InvalidGenUi("Invalid GenUI calculator slider reference")


def _check_value_budget(value: Any, max_data: int) -> None:
    work = [value]
    while work:
        item = work.pop()
        max_data -= 1
        if max_data < 0:
            raise _InvalidGenUi("GenUI JSON value limit exceeded")
        if isinstance(item, dict):
            work.extend(item.values())
        elif isinstance(item, list):
            work.extend(item)


def arguments_to_fence(arguments: str, *, native: bool = False) -> str:
    """Return a standalone, validated top-level fence (no surrounding newlines)."""
    schema = catalog()
    limits = schema["x-genui-limits"]
    _preflight(arguments, limits, native=native)
    try:
        data = json.loads(
            arguments, object_pairs_hook=_pairs, parse_float=float,
            parse_int=float, parse_constant=_invalid_json,
        )
    except (json.JSONDecodeError, RecursionError):
        raise _InvalidGenUi("Invalid GenUI JSON") from None
    _check_raw_values(data, limits)
    document = _normalize(data, schema, native=native)
    _check_value_budget(document, limits["maxData"])
    _check_relations(document["root"], limits["maxNodes"])
    # No model content can start a body line: JSON emits a single line
    # beginning with '{' and escapes every literal CR/LF inside a string.
    body = json.dumps(document, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    if len(body.encode("utf-8")) + 1 > limits["maxBytes"]:
        raise _InvalidGenUi("GenUI fence body exceeds its byte limit")
    return f"```genui\n{body}\n```"
