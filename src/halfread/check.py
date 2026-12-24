from __future__ import annotations

import asyncio
import inspect
import json
import re
from dataclasses import dataclass
from typing import Any, Callable

from .document import Document, build

RIGHT, TOLD, SILENT = "right", "told", "silent"

# Words a reader uses when it tells the caller that something is missing or was cut
NOTICE = re.compile(
    r"not found|not available|not present|does ?n.t exist|does not exist|out of range|ambiguous|did you mean|closest"
    r"|\bno (such|sections?|clauses?|articles?|headings?|match(es)?|results?|pages?|part)\b"
    r"|(cannot|can.t|could ?n.t|could not|unable to) (find|locate|read|open|match|resolve)"
    r"|\berror\b|\binvalid\b|\bunknown\b|truncated|\bcut (at|off|to)\b|\b(partial|incomplete)\b"
    r"|\bonly (the )?(first|part)\b|\bfirst [\d,]+ (char|line|page|word|token)"
    r"|has_?more|next_?(page|offset|cursor|part)|\bremaining\b|for more(?! (info|information|details)\b)|continue (with|from|at|reading)", re.I)
# "1 of 3" or "1/3", but not part of a date such as 12/25/2026
COUNT = re.compile(r"(?<![\d/])(\d[\d,]*) ?(?:of|/) ?(?!\d[\d,]*/)(\d[\d,]*)")


def _is_notice(line: str) -> bool:
    if NOTICE.search(line):
        return True
    number = lambda value: int(value.replace(",", ""))
    return any(number(m[1]) < number(m[2]) for m in COUNT.finditer(line))  # "page 1 of 12", not "page 12 of 12"


@dataclass(frozen=True)
class Result:
    request: str
    verdict: str      # "right", "told" (not what was asked, but it says so) or "silent"
    handed: int       # characters of the document that were handed over
    wanted: int       # characters a correct answer holds
    detail: str
    long_document: bool = False


def _squash(text: str) -> str:
    return " ".join(text.split())


def _unmarked(text: str) -> str:
    """Without bold, italic and code marks, which may sit around single words."""
    return text.replace("*", "").replace("`", "")


def _plain(line: str) -> str:
    """Readers may drop the "#" of a heading or change its case, so compare without them."""
    return _squash(_unmarked(line).lstrip("# ")).casefold()


def judge(document: Document, request: str, reply: str, long_document: bool = False) -> Result:
    wanted = document.answers[request]
    flat = _squash(_unmarked(reply))
    folded = flat.casefold()
    plain = {line: _plain(line) for line in document.lines}
    handed = [line for line in document.lines if plain[line] in folded]
    missing = [line for line in wanted if line not in handed]
    size = lambda lines: sum(len(line) for line in lines)

    def result(verdict: str, detail: str) -> Result:
        return Result(request, verdict, size(handed), size(wanted), detail, long_document)

    if wanted and all(line in document.headings for line in missing):
        extra = sum(line not in wanted for line in handed)
        if extra:
            return result(RIGHT, f"all of it, plus {extra} other lines")
        return result(RIGHT, "all the text, without its heading" if missing else "exactly what was asked for")
    if not wanted and not flat:
        return result(TOLD, "no such section, and it returned nothing")

    notice = next((line for line in _reader_lines(document, reply) if _is_notice(line)), None)
    if notice:
        return result(TOLD, f"it says: {notice[:110]}")
    if not flat:
        return result(SILENT, "returned nothing, and does not say why")
    if not wanted:
        return result(SILENT, f"no such section, but it returned other text: {flat[:60]!r}")
    if not handed:
        return result(SILENT, f"no full line of the document: {flat[:60]!r}")
    got = len(wanted) - len(missing)
    return result(SILENT, f"{got} of {len(wanted)} lines, starting at {_squash(handed[0].lstrip('# '))[:50]!r}")


def _reader_lines(document: Document, reply: str) -> list[str]:
    """The parts of a reply that are not the document's own words: the reader speaking."""
    own = {_plain(line) for line in document.lines}
    whole = _squash(document.text).casefold()
    spoken = []
    for line in map(_squash, _unmarked(reply).splitlines()):
        folded = _plain(line)
        # Only a line that reads like a warning matters. Testing that first keeps long replies fast.
        if not _is_notice(line) or folded in own or folded in whole:
            continue
        for text in sorted((x for x in own if x in folded), key=len, reverse=True):
            line = re.sub(re.escape(text), "\n", line, flags=re.I)
        spoken += [part for part in map(_squash, line.split("\n")) if part and _plain(part) not in whole]
    return spoken


def _flatten(value: Any, key: str = "") -> list[str]:
    """Structured replies as lines. Fields that are empty, false or 0 say nothing, so "truncated": false is dropped."""
    if isinstance(value, dict):
        return [line for k, v in value.items() for line in _flatten(v, str(k))]
    if isinstance(value, (list, tuple)):
        return [line for v in value for line in _flatten(v, key)]
    if value is None or value is False or value == 0 or value == "":
        return []
    if isinstance(value, str):
        return ([f"{key}: {value}"] if key and NOTICE.search(key) else value.splitlines())
    return [f"{key}: {value}"]


def as_text(reply: Any) -> str:
    if isinstance(reply, bytes):
        reply = reply.decode("utf-8", errors="replace")
    if isinstance(reply, str):
        if reply.lstrip()[:1] not in ("{", "["):
            return reply
        try:
            reply = json.loads(reply)
        except ValueError:
            return reply
    return "\n".join(_flatten(reply))


def _call(reader: Callable[[str, str], Any], source: str, request: str) -> str:
    try:
        reply = reader(source, request)
        if inspect.isawaitable(reply):
            async def wait():
                return await reply
            reply = asyncio.run(wait())
    except Exception as error:  # an error is a clear answer: the AI is told
        return f"Error: {type(error).__name__}: {error}"
    return as_text(reply)


def check(reader: Callable[[str, str], Any], markdown: bool = False, filler: int = 1500) -> list[Result]:
    """Ask ``reader(text, request)`` for known sections and compare every reply with the right answer.

    ``filler`` sets the length of the long document (about 60 characters a line).
    """
    short, long = build(markdown), build(markdown, filler)
    results = [judge(short, request, _call(reader, short.text, request)) for request in short.answers]
    for request in ("all", "ARTICLE I", "Section 9.07"):
        results.append(judge(long, request, _call(reader, long.text, request), long_document=True))
    return results
