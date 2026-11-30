"""Read the same packaged v1 catalog as the frontend, without a checkout."""

from __future__ import annotations

import json
from functools import cache
from importlib.resources import files
from typing import Any

Schema = dict[str, Any]

_ANNOTATIONS = {"$schema", "$id", "$defs", "title", "description", "x-genui-limits"}
_TYPED_KEYS = {
    "object": {"properties", "required", "additionalProperties"},
    "array": {"items", "minItems", "maxItems"},
    "string": {"const", "enum", "minLength", "maxLength", "pattern"},
    "number": {"const", "enum", "minimum", "maximum"},
    "integer": {"const", "enum", "minimum", "maximum"},
    "boolean": {"const", "enum"},
    "null": {"const", "enum"},
}


def _check_vocabulary(schema: Schema, definitions: dict[str, Schema]) -> None:
    """Do not silently ignore a new keyword in the trusted catalog."""
    keys = schema.keys() - _ANNOTATIONS
    if keys == {"$ref"}:
        if schema["$ref"] not in {f"#/$defs/{name}" for name in definitions}:
            raise RuntimeError("Invalid GenUI catalog reference")
        return
    if keys in ({"oneOf"}, {"anyOf"}):
        for choice in schema[next(iter(keys))]:
            _check_vocabulary(choice, definitions)
        return
    kind = schema.get("type")
    if kind not in _TYPED_KEYS or keys - {"type"} - _TYPED_KEYS[kind]:
        raise RuntimeError("Unsupported GenUI catalog vocabulary")
    if kind == "object":
        if schema.get("additionalProperties") is not False:
            raise RuntimeError("GenUI catalog objects must be closed")
        for field in schema["properties"].values():
            _check_vocabulary(field, definitions)
    elif kind == "array":
        _check_vocabulary(schema["items"], definitions)


@cache
def catalog() -> Schema:
    # Internal cached data; consumers must not mutate it.
    schema = json.loads(files(__package__).joinpath("schema.json").read_text(encoding="utf-8"))
    definitions = schema["$defs"]
    _check_vocabulary(schema, definitions)
    for definition in definitions.values():
        _check_vocabulary(definition, definitions)
    return schema


def resolve(reference: str) -> Schema:
    prefix = "#/$defs/"
    if not reference.startswith(prefix):
        raise RuntimeError("GenUI catalog references must be local definitions")
    return catalog()["$defs"][reference[len(prefix):]]


def union(schema: Schema) -> list[Schema] | None:
    return schema.get("oneOf", schema.get("anyOf"))


def accepts_null(schema: Schema) -> bool:
    if "$ref" in schema:
        return accepts_null(resolve(schema["$ref"]))
    if choices := union(schema):
        return any(accepts_null(choice) for choice in choices)
    return schema["type"] == "null"
