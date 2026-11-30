"""Native function calls are an optional encoding of the GenUI Markdown contract."""

from __future__ import annotations

from copy import deepcopy
from functools import cache

from .catalog import Schema, accepts_null, catalog, resolve, union
from .validation import arguments_to_fence

NATIVE_TOOL_NAME = "studio_render_genui"


def _check_tagged_union(choices: list[Schema]) -> None:
    """The catalog's oneOfs are disjoint tagged objects, so anyOf is equivalent."""
    branches = [resolve(choice["$ref"]) if "$ref" in choice else choice for choice in choices]
    for tag in ("type", "kind"):
        if all(
            branch.get("type") == "object"
            and tag in branch["required"]
            and "const" in branch["properties"][tag]
            for branch in branches
        ):
            tags = {branch["properties"][tag]["const"] for branch in branches}
            if len(tags) == len(branches):
                return
    raise RuntimeError("GenUI strict projection needs an unambiguous tagged union")


def _bound_hint(schema: Schema, lower: str, upper: str, units: str) -> str:
    if lower in schema and upper in schema:
        return f"Allowed {units}: {schema[lower]} to {schema[upper]} inclusive."
    if lower in schema:
        return f"Minimum {units}: {schema[lower]}."
    if upper in schema:
        return f"Maximum {units}: {schema[upper]}."
    return ""


def _project(schema: Schema) -> Schema:
    # Use the conservative strict vocabulary, with recursive local $refs.
    # Bounds and the identifier pattern remain hard requirements in the local
    # validator; hints guide providers that do not support these keywords.
    if "$ref" in schema:
        return {"$ref": schema["$ref"]}
    if choices := union(schema):
        if "oneOf" in schema:
            _check_tagged_union(choices)
        return {"anyOf": [_project(choice) for choice in choices]}

    kind = schema["type"]
    strict: Schema = {"type": kind}
    if kind == "object":
        properties = {}
        for name, field in schema["properties"].items():
            projected = _project(field)
            if name not in schema["required"]:
                if accepts_null(field):
                    raise RuntimeError("An optional nullable GenUI field needs a lossless encoding")
                projected = {
                    "description": "Use null to omit this optional field.",
                    "anyOf": [projected, {"type": "null"}],
                }
            properties[name] = projected
        strict.update(properties=properties, required=list(properties), additionalProperties=False)
    elif kind == "array":
        strict["items"] = _project(schema["items"])
        strict["description"] = _bound_hint(schema, "minItems", "maxItems", "item count")
    elif "const" in schema:
        strict["enum"] = [schema["const"]]
    elif "enum" in schema:
        strict["enum"] = list(schema["enum"])
    else:
        hint = ""
        if kind in {"number", "integer"}:
            hint = _bound_hint(schema, "minimum", "maximum", "value")
        elif kind == "string":
            hint = _bound_hint(schema, "minLength", "maxLength", "character count")
            if "pattern" in schema:
                hint += f' Must match pattern: {schema["pattern"]}.'
        if hint:
            strict["description"] = hint.strip()
    return strict


@cache
def _strict_parameters() -> Schema:
    schema = catalog()
    return {**_project(schema), "$defs": {name: _project(item) for name, item in schema["$defs"].items()}}


def native_tool_parameters() -> dict:
    """The closed strict function parameter schema; callers can safely mutate a copy."""
    return deepcopy(_strict_parameters())


def native_arguments_to_fence(arguments: str) -> str:
    """Validate native function arguments and return one GenUI fence, or raise ValueError."""
    return arguments_to_fence(arguments, native=True)
