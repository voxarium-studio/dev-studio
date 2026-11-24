"""Link planning for Remote catalog mutations (§16.7, VS-229).

Markdown is stored as text. Locate destination spans rather than parsing and
serializing whole documents: labels, titles, line endings and all unrelated bytes
belong to the author. The Remote does not import the Studio's own DocStore.
"""
from __future__ import annotations

import posixpath
import re
from bisect import bisect_right
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from pathlib import PurePosixPath
from urllib.parse import unquote

from . import protocol

_SUFFIXES = tuple(sorted(protocol.ALLOWED_SUFFIXES))
_WIKI = re.compile(r"\[\[([^\[\]|\r\n]+?)(?:\|[^\[\]\r\n]*)?\]\]")
_ESCAPABLE = r"""[!"#$%&'()*+,\-./:;<=>?@\[\\\]^_`{|}~]"""
_ESCAPE = re.compile(r"\\(" + _ESCAPABLE + ")")
# Inline destinations on one line. Bounded nested labels and parentheses, with
# optional title. Reference definitions, raw HTML links and similar constructs
# are not rewritten; do not guess which literal text is actually rendered.
_LABEL = r"(?:\\" + _ESCAPABLE + r"|[^\[\]\\\r\n])"
_NESTED_LABEL = r"(?:" + _LABEL + r"|\[" + _LABEL + r"*\])"
_DEST = r"(?:\\" + _ESCAPABLE + r"|[^()<>\s\\])"
_INLINE_LINK = re.compile(
    r"(?P<image>!)?\[(?:" + _LABEL + r"|\[" + _NESTED_LABEL + r"*\])*\]\([ \t]*"
    r"(?:<(?P<angle>[^<>\r\n]+)>|(?P<bare>(?:" + _DEST + r"|\(" + _DEST + r"*\))+))"
    r'''(?:[ \t]+(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\([^()\r\n]*\)))?[ \t]*\)'''
)
_TOKEN = re.compile(r"\\(" + _ESCAPABLE + r")|`+|<!--|<(?=/?[a-zA-Z])|!?\[")
_TAG = re.compile(r"""</?([a-z][a-z0-9-]*)(?=[ \t\r\n/>])(?:[^<>"']|"[^"]*"|'[^']*')*>""", re.I)
_LITERAL_HTML = frozenset({"code", "pre", "script", "style", "textarea"})
_TICKS = re.compile(r"`+")
_LINE = re.compile(r"[^\r\n]*(?:\r\n?|\n|$)")
_QUOTE = re.compile(r" {0,3}>[ \t]?")
_LIST = re.compile(r" {0,3}(?:[-+*]|\d{1,9}[.)])([ \t]+)")
_FENCE = re.compile(r" {0,3}(`{3,}|~{3,})(.*)")
_INDENT = re.compile(r" {4}| {0,3}\t")
_ATX = re.compile(r" {0,3}#{1,6}(?:[ \t]|$)")
_SETEXT = re.compile(r" {0,3}(?:=+|-+)[ \t]*")
_THEMATIC = re.compile(r" {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})")
_REFERENCE_DEFINITION = re.compile(r" {0,3}\[(?:\\.|[^\[\]\\])+\]:")
_HTML_BLOCK = re.compile(
    r"</?(?:address|article|aside|base|blockquote|body|caption|center|col|colgroup|dd|details|"
    r"dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|"
    r"iframe|legend|li|link|main|menu|nav|ol|p|param|section|summary|table|tbody|td|tfoot|"
    r"th|thead|title|tr|track|ul)(?=[ />\t]|$)", re.I,
)
_URL_SCHEME = re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]*:")
_AMBIGUOUS_URL = re.compile(r"%(?![0-9a-fA-F]{2})|%(?:2f|5c)|&[#a-zA-Z0-9]+;", re.I)
_MAX_CONTAINER_DEPTH = 32


def wiki_title(path: str, text: str) -> str:
    """Same first-heading/filename rule as DocStore, with universal newlines."""
    stem = PurePosixPath(path).stem
    for line in re.split(r"\r\n?|\n", text, maxsplit=20)[:20]:
        heading = line.strip()
        if heading.startswith("#"):
            return heading.lstrip("#").strip() or stem
    return stem.replace("-", " ").replace("_", " ").strip() or PurePosixPath(path).name


class WikiIndex:
    """DocStore's exact path, exact default suffix, folded stem/path, then title."""

    def __init__(self, titles: Mapping[str, str]) -> None:
        self.paths = titles.keys()
        self._lowered: dict[str, str] = {}
        self._titles: dict[str, str] = {}
        # Mirror the PC's (Windows) Path ordering, comparing components. The
        # exact path breaks a case tie deterministically for legacy aliased data.
        for path in sorted(titles, key=lambda p: (p.lower().split("/"), p)):
            self._lowered.setdefault(PurePosixPath(path).stem.lower(), path)
            self._lowered.setdefault(path.lower(), path)
            self._titles.setdefault(titles[path].lower(), path)

    def resolve(self, written: str) -> str | None:
        if not written:
            return None
        if written in self.paths:
            return written
        for suffix in _SUFFIXES:
            if written + suffix in self.paths:
                return written + suffix
        return self._lowered.get(written.lower()) or self._titles.get(written.lower())


@dataclass(frozen=True, slots=True)
class Link:
    start: int
    end: int
    written: str
    wiki: bool = False
    angle: bool = False


def _fenced_body(line: str, containers: list[int]) -> str | None:
    """Remove **only** the opening fence's quote/list prefixes (0 is a quote)."""
    for width in containers:
        if width == 0:
            quote = _QUOTE.match(line)
            if not quote:
                return None
            line = line[quote.end():]
        elif line.strip():
            indent = re.match(r"[ \t]*", line)
            assert indent is not None
            spaces = len(indent[0].expandtabs(4))
            if spaces < width:
                return None
            line = " " * (spaces - width) + line[indent.end():]
    return line


def _prose(text: str) -> Iterator[tuple[int, int]]:
    """Paragraph-sized regions, excluding front matter, code and definitions."""
    start: int | None = None
    fence = ""
    fence_containers: list[int] = []
    front_matter = False
    html_until: str | None = None
    reference_destination = False
    reference_title = False
    for match in _LINE.finditer(text):
        offset = match.start()
        line = match[0].rstrip("\r\n")
        if offset == 0 and line.lstrip("\ufeff").rstrip(" \t") == "---":
            # Treat an immediately leading YAML block as opaque when it closes.
            front_matter = re.search(r"(?m)^(?:---|\.\.\.)[ \t]*\r?$", text[match.end():]) is not None
            if front_matter:
                continue
        if front_matter:
            front_matter = line.rstrip(" \t") not in {"---", "..."}
            continue
        nested = line.lstrip("\ufeff") if offset == 0 else line
        if fence:
            body = _fenced_body(nested, fence_containers)
            if body is not None:
                marker = _FENCE.fullmatch(body)
                if marker and marker[1].startswith(fence) and not marker[2].strip():
                    fence = ""
                continue
            fence = ""  # An unclosed fence inside a container ends with it.
        containers: list[int] = []
        for _ in range(_MAX_CONTAINER_DEPTH):
            if quote := _QUOTE.match(nested):
                containers.append(0)
                nested = nested[quote.end():]
            elif item := _LIST.match(nested):
                # Five spaces after a list marker are one space of padding
                # and four of an indented code block, not five of padding.
                width = len(item[1].expandtabs(4))
                consumed = item.end() if width <= 4 else item.start(1) + 1
                containers.append(len(nested[:consumed].expandtabs(4)))
                nested = nested[consumed:]
            else:
                break
        else:
            # Do not attempt to infer code/prose inside pathologically nested
            # markup or keep copying an arbitrarily long line under the lock.
            if start is not None:
                yield start, offset
                start = None
            continue
        if html_until is not None:
            if (html_until and html_until in nested.lower()) or (not html_until and not nested.strip()):
                html_until = None
            continue
        marker = _FENCE.fullmatch(nested)
        if marker and (marker[1][0] == "~" or "`" not in marker[2]):
            fence = marker[1]
            fence_containers = containers
        indented = _INDENT.match(nested)
        opaque = False
        raw = nested.lstrip(" ")
        if not indented and raw.startswith("<"):
            raw = raw.lower()
            for opening, closing in (("<!--", "-->"), ("<![cdata[", "]]>"), ("<?", "?>"),
                                     ("<pre", "</pre>"), ("<script", "</script>"),
                                     ("<style", "</style>"), ("<textarea", "</textarea>")):
                if raw.startswith(opening) and (opening[:2] in {"<!", "<?"}
                                               or raw[len(opening):len(opening) + 1] in {"", ">", " ", "\t"}):
                    html_until = closing if closing not in raw[len(opening):] else None
                    opaque = True
                    break
            if not opaque and (_HTML_BLOCK.match(raw) or (start is None and _TAG.fullmatch(raw.rstrip()))):
                html_until = ""
                opaque = True
        continued_definition = (reference_destination and bool(raw.strip())
                                or reference_title and raw.startswith(("'", '"', "(")))
        definition = _REFERENCE_DEFINITION.match(nested)
        reference_title = (reference_destination and bool(raw.strip()) or definition is not None)
        reference_destination = definition is not None and not nested[definition.end():].strip()
        if (fence or opaque or not nested.strip() or ((start is None or any(containers)) and indented)
                or definition or continued_definition or _THEMATIC.fullmatch(line)
                or (start is not None and _SETEXT.fullmatch(nested))):
            if start is not None:
                yield start, offset
                start = None
            continue
        if _ATX.match(nested):
            if start is not None:
                yield start, offset
                start = None
            yield offset, match.end()
            continue
        if start is None:
            start = offset
    if start is not None:
        yield start, len(text)


def links(text: str) -> Iterator[Link]:
    if "[" not in text:
        return
    opaque_until = 0
    for start, stop in _prose(text):
        pos = max(start, opaque_until)
        if pos >= stop:
            continue
        # Match equal-length backtick runs across soft breaks. The opener
        # may be the remainder of a run whose first backtick was escaped.
        ticks: dict[int, list[int]] = {}
        for run in _TICKS.finditer(text, pos, stop):
            ticks.setdefault(len(run[0]), []).append(run.start())
        while token := _TOKEN.search(text, pos, stop):
            pos = token.end()
            if token[1]:
                continue  # a Markdown escape, including an escaped backslash
            if token[0].startswith("`"):
                size = len(token[0])
                candidates = ticks.get(size, [])
                next_run = bisect_right(candidates, token.start())
                if next_run < len(candidates):
                    pos = candidates[next_run] + size
            elif token[0] == "<!--":
                close = text.find("-->", pos)
                opaque_until = close + 3 if close >= 0 else len(text)
                pos = opaque_until
            elif token[0] == "<":
                if tag := _TAG.match(text, token.start()):
                    pos = opaque_until = tag.end()
                    if not tag[0].startswith("</") and tag[1].lower() in _LITERAL_HTML:
                        close = re.compile(r"</" + tag[1] + r"\s*>", re.I).search(text, pos)
                        pos = opaque_until = close.end() if close else len(text)
            elif wiki := _WIKI.match(text, token.start(), stop):
                pos = wiki.end()
                trimmed = wiki[1].strip()
                value = trimmed.strip("/")
                if value and "\\" not in value:
                    inner = wiki.start(1) + (len(wiki[1]) - len(wiki[1].lstrip()))
                    inner += len(trimmed) - len(trimmed.lstrip("/"))
                    yield Link(inner, inner + len(value), value, wiki=True)
            elif inline := _INLINE_LINK.match(text, token.start(), stop):
                pos = inline.end()
                if not inline["image"]:
                    angle = inline["angle"] is not None
                    begin, end = inline.span("angle" if angle else "bare")
                    # Keep fragments and query parameters byte-for-byte. An
                    # encoded literal '#' in a filename stays part of the path.
                    written = re.split(r"[?#]", text[begin:end], maxsplit=1)[0]
                    if written:
                        yield Link(begin, begin + len(written), written, angle=angle)


def _relative_target(source: str, written: str) -> str | None:
    raw = _ESCAPE.sub(r"\1", written)
    if raw.startswith("/") or _URL_SCHEME.match(raw) or _AMBIGUOUS_URL.search(raw):
        return None
    try:
        decoded = unquote(raw, errors="strict")
    except UnicodeError:
        return None
    if (any(c in decoded for c in "\\:") or any(ord(c) < 32 or ord(c) == 127 for c in decoded)
            or any(not part for part in decoded.split("/")) or decoded.split("/")[-1] in {".", ".."}):
        return None
    target = posixpath.normpath(posixpath.join(posixpath.dirname(source), decoded))
    return target if target != ".." and not target.startswith("../") else None


def refers_to(text: str, source: str, target: str, before: WikiIndex) -> bool:
    return source != target and any(
        (before.resolve(link.written) if link.wiki else _relative_target(source, link.written)) == target
        for link in links(text)
    )


class UnrepresentableLink(ValueError):
    """A move cannot preserve the resolved identity using this link syntax."""


class LinkExpansionTooLarge(ValueError):
    """Rewritten Markdown has already exceeded the per-document size limit."""


def _wiki_replacement(
    written: str, meant: str, folder: str, renamed: str, after: WikiIndex,
) -> str:
    # DocStore's least-change order: preserve a spelled-out suffix/casing where
    # possible, then try the new path without its suffix, then the exact path.
    parts, old = written.split("/"), folder.lower().split("/")
    swapped = None
    if len(parts) > len(old) and [part.lower() for part in parts[:len(old)]] == old:
        swapped = "/".join([renamed, *parts[len(old):]])
    suffix = PurePosixPath(meant).suffix
    for candidate in (swapped, meant.removesuffix(suffix), meant):
        if candidate and not any(c in candidate for c in "[]|\\`") and after.resolve(candidate) == meant:
            return candidate
    raise UnrepresentableLink()


def _relative_replacement(link: Link, source: str, meant: str) -> str:
    path = posixpath.relpath(meant, posixpath.dirname(source) or ".")
    if link.written.startswith("./") and not path.startswith("../"):
        path = "./" + path
    # Preserve human-readable Unicode and angle-bracket spaces, but encode
    # URL delimiters and Markdown punctuation that could change parse spans.
    unsafe = '%?#<>&\\' if link.angle else '%?#<>&\\()'
    escaped = "".join(
        "".join(f"%{byte:02X}" for byte in c.encode("utf-8"))
        if c in unsafe or (c.isspace() and not (link.angle and c == " ")) else c
        for c in path
    )
    if _relative_target(source, escaped) != meant:
        raise UnrepresentableLink()
    return escaped


def mend(
    text: str, source: str, moved: Mapping[str, str], folder: str, renamed: str,
    before: WikiIndex, after: WikiIndex,
) -> str:
    """Preserve identities across the move; unresolved links remain untouched."""
    new_source = moved.get(source, source)
    pieces: list[str] = []
    end = 0
    size = 0
    for link in links(text):
        was = before.resolve(link.written) if link.wiki else _relative_target(source, link.written)
        if was is None or was not in before.paths:
            continue
        meant = moved.get(was, was)
        current = after.resolve(link.written) if link.wiki else _relative_target(new_source, link.written)
        if current == meant:
            continue
        replacement = (_wiki_replacement(link.written, meant, folder, renamed, after) if link.wiki
                       else _relative_replacement(link, new_source, meant))
        unchanged = text[end:link.start]
        size += len(unchanged.encode("utf-8")) + len(replacement.encode("utf-8"))
        if size > protocol.MAX_DOC_BYTES:
            raise LinkExpansionTooLarge()
        pieces.extend((unchanged, replacement))
        end = link.end
    return "".join([*pieces, text[end:]]) if pieces else text
