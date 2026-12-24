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
    r"not found|no (such|section|match|heading|result)|could ?n.t|cannot|can.t|does ?n.t exist|does not exist|unknown|invalid"
    r"|error|ambiguous|out of range|truncat|\bcut\b|closest|did you mean|missing|remaining|next_page|continue|for more"
    r"|\d+ (of|/) \d+|showing|not available|not present|only part", re.I)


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


def judge(document: Document, request: str, reply: str, long_document: bool = False) -> Result:
    wanted = document.answers[request]
    flat = _squash(reply)
    # Headings may lose their "#" on the way, so compare without it
    plain = {line: _squash(line.lstrip("# ")) for line in document.lines}
    handed = [line for line in document.lines if plain[line] in flat]
    missing = [line for line in wanted if line not in handed]
    size = lambda lines: sum(len(line) for line in lines)

    def result(verdict: str, detail: str) -> Result:
        return Result(request, verdict, size(handed), size(wanted), detail, long_document)

    if wanted and not missing:
        extra = len(handed) - len(wanted)
        return result(RIGHT, f"all of it, plus {extra} other lines" if extra else "exactly what was asked for")
    if not wanted and not flat:
        return result(TOLD, "no such section, and it returned nothing")

    # What is left once the document's own words are removed is the reader speaking
    whole = _squash(document.text)
    said = [part for part in (_squash(x) for x in _without(reply, plain.values()).splitlines())
            if part and part not in whole]
    notice = next((part for part in said if NOTICE.search(part)), None)
    if notice:
        return result(TOLD, f"it says: {notice[:110]}")
    if not flat:
        return result(SILENT, "returned nothing, and does not say why")
    if not wanted:
        return result(SILENT, f"no such section, but it returned other text: {flat[:60]!r}")
    if not handed:
        return result(SILENT, f"none of the document's lines: {flat[:60]!r}")
    first = plain[handed[0]]
    got = len(wanted) - len(missing)
    return result(SILENT, f"{got} of {len(wanted)} lines, starting at {first[:50]!r}")


def _without(reply: str, lines) -> str:
    for line in sorted(lines, key=len, reverse=True):
        reply = reply.replace(line, "\n")
    return reply


def _call(reader: Callable[[str, str], Any], source: str, request: str) -> str:
    try:
        reply = reader(source, request)
        if inspect.isawaitable(reply):
            async def wait():
                return await reply
            reply = asyncio.run(wait())
    except Exception as error:  # an error is a clear answer: the AI is told
        return f"Error: {type(error).__name__}: {error}"
    if reply is None:
        return ""
    return reply if isinstance(reply, str) else json.dumps(reply, default=str, ensure_ascii=False, indent=1)


def check(reader: Callable[[str, str], Any], markdown: bool = False, filler: int = 1500) -> list[Result]:
    """Ask ``reader(text, request)`` for known sections and compare every reply with the right answer.

    ``filler`` sets the length of the long document (about 60 characters a line).
    """
    short, long = build(markdown), build(markdown, filler)
    results = [judge(short, request, _call(reader, short.text, request)) for request in short.answers]
    for request in ("all", "ARTICLE I", "Section 9.07"):
        results.append(judge(long, request, _call(reader, long.text, request), long_document=True))
    return results
