from __future__ import annotations

import asyncio
import inspect
import json
import re
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Callable

from .document import Document, build

RIGHT, TOLD, SILENT = "right", "told", "silent"
FILLER = 1500

# Words a reader uses when it tells the caller that something is missing or was cut
NOTICE = re.compile(
    r"not[ _]found|\bno matching \w+|not available|not present|does ?n.t exist|does not exist|out of range|ambiguous|did you mean|closest"
    r"|\bno (such|sections?|clauses?|articles?|headings?|match(es)?|results?|pages?|part)\b"
    r"|(cannot|can.t|could ?n.t|could not|unable to) (find|locate|read|open|match|resolve)"
    r"|\berror\b|\binvalid\b|\bunknown\b|truncated|\bcut (at|off|to)\b|\b(partial|incomplete)\b"
    r"|\bomitted\b|\bleft out\b|\babridged\b|\b(rest|remainder) of the (file|document|text|contract|section|article)\b"
    r"|\bonly (the )?(first|part)\b|\bfirst [\d,]+ (char|line|page|word|token)"
    r"|has_?more|next_?(page|offset|cursor|part)|\bremaining\b|for more(?! (info|information|details)\b)|continue (with|from|at|reading)", re.I)
# Words that tell of a second section with the same number. They count only when the request has one.
REPEATED = re.compile(
    r"(?<![\w.,-])(2|two|several|multiple|more than one) (matching )?(times|matches|sections|clauses|headings|places)\b"
    r"|match(es|_count): 2(?![\d.,])|\b(twice|more than once)\b|\b(first|one) of (2|two)\b"
    r"|\balso[ _](in|under|appears?|found|exists?|occurs?)\b"
    r"|\b(another|other|second|more)[ _](match|((section|clause) )?\d+\.\d)", re.I)
# "If you see an error, contact support" is said whatever happened. What follows a condition is not a warning.
CONDITION = re.compile(r"\b(if|in (case|the event)|should (you|there)|when(ever)? (you|there|an?)|(?-i:may|might))\b.*", re.I)
MIGHT_HAPPEN = re.compile(r"\b(may|might|can|could) (occur|happen|arise)\b", re.I)
# "3 requests remaining" is about the caller's allowance, not about the document
ALLOWANCE = re.compile(r"\b(credits?|quota|requests?|calls?|queries|attempts|budget|seconds|minutes)\b[^.;,]{0,12}\bremaining\b"
                       r"|\bremaining (credits?|quota|requests?|calls?|queries|attempts|budget|seconds|minutes)\b"
                       r"|\b(credits?|requests?|calls?|quer(y|ies)|attempts?) #?\d[\d,]* ?(of|/) ?\d[\d,]*"
                       r"|\d[\d,]* ?(of|/) ?\d[\d,]* (credits?|requests?|calls?|queries|attempts)\b", re.I)
# "1 of 3" or "1/3", but not part of a date such as 12/25/2026
COUNT = re.compile(r"(?<![\d/])(\d[\d,]*) ?(?:of|/) ?(?!\d[\d,]*/)(\d[\d,]*)")
PAGE_BREAK = re.compile(r"\f|(?<!-)-{2,}\s*page\s+\d+(?:\s+of\s+\d+)?\s*-{2,}|page\s+\d+\s+of\s+\d+", re.I)


def _is_notice(line: str, repeated: bool = False, position: bool = True) -> bool:
    if not (NOTICE.search(line) or (repeated and REPEATED.search(line)) or COUNT.search(line)):
        return False  # the usual case, told apart quickly
    line = ALLOWANCE.sub("", line)
    line = " ".join(CONDITION.sub("", part) for part in re.split(r"(?<=[.!?;]) ", line) if not MIGHT_HAPPEN.search(part))
    if NOTICE.search(line) or (repeated and REPEATED.search(line)):
        return True
    if not position and not re.search(r"\b(characters?|words?|tokens?|lines?|bytes?)\b", line, re.I):
        return False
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
    handed_lines: tuple[int, ...] = ()  # indices only, never the document text


def _squash(text: str) -> str:
    return " ".join(text.split())


# Curly quotes, long dashes and soft hyphens, which readers often turn into plain ones
PLAIN_MARKS = str.maketrans("\u2018\u2019\u201c\u201d\u2010\u2011\u2012\u2013\u2014\u2212", "''\"\"------", "\u00ad\ufeff\u200b")


def _unmarked(text: str) -> str:
    """Without bold, italic and code marks, which may sit around single words, and with plain quotes and dashes."""
    return text.replace("*", "").replace("`", "").translate(PLAIN_MARKS)


@lru_cache(maxsize=1 << 17)  # the same lines are compared for every request
def _plain(line: str) -> str:
    """Readers may drop the "#" of a heading or change its case, so compare without them."""
    return _squash(_unmarked(line).lstrip("# ")).casefold()


def _continues(text: str, i: int, step: int) -> bool:
    """Does the word or number at i continue one step beyond the match?"""
    edge = text[i]
    if not (edge.isalnum() or edge == "_") or not 0 <= i + step < len(text):
        return False
    adjacent = text[i + step]
    if adjacent.isalnum() or adjacent == "_":
        return True
    return (edge.isdigit() and adjacent in ".," and 0 <= i + 2 * step < len(text)
            and text[i + 2 * step].isdigit())


def _count(text: str, line: str, limit: int) -> int:
    found = start = 0
    while line and found < limit:
        at = text.find(line, start)
        if at < 0:
            break
        end = at + len(line)
        if _continues(text, at, -1) or _continues(text, end - 1, 1):
            start = at + 1
        else:
            found += 1
            start = end
    return found


def _matches(document: Document, asked: set[int], reply: str, folded: str) -> set[int]:
    plain = list(map(_plain, document.lines))
    whole_lines = Counter(map(_plain, reply.splitlines()))
    versions = [folded]
    # A page break can split a word or replace a space. Keep the original for literal page references.
    if "\f" in reply or "page" in folded:
        marked = _unmarked(reply).casefold()
        parts = PAGE_BREAK.split(marked)
        if len(parts) > 1:
            versions.append(_squash(" ".join(parts)))
            versions.append(_squash("".join(part.strip() for part in parts)))
    # The page-break variants describe the same reply, so never add their counts.
    available = Counter(plain)
    for line, count in available.items():
        if whole_lines[line] < count:
            available[line] = max(_count(version, line, count) for version in versions)
    # Give shared lines to the requested section first, except when another
    # copy is identified by its heading and this one is not.
    order = list(range(len(plain)))
    if len(asked) < len(plain):
        order.sort(key=lambda i: i not in asked)
    unlabelled = set()
    for start, stop in document.twins:
        title = plain[start]
        if available[title] and not whole_lines[title]:
            # "Term" in "for the whole term" cannot also supply a heading.
            candidates = versions
            for line in available:
                if title != line and title in line:
                    candidates = [v.replace(line, "\n") for v in candidates]
            available[title] = max(_count(v, title, available[title]) for v in candidates)
        if not available[title]:
            unlabelled.update(range(start + 1, stop))
    if unlabelled:
        order.sort(key=unlabelled.__contains__)
    found = set()
    for i in order:
        if available[plain[i]]:
            found.add(i)
            available[plain[i]] -= 1
    return found


def judge(document: Document, request: str, reply: str, long_document: bool = False,
          boilerplate: frozenset[str] = frozenset()) -> Result:
    """``boilerplate`` holds the lines (see _template) this reader adds to every reply, which therefore warn of nothing."""
    wanted = document.answers[request]
    flat = _squash(_unmarked(reply))
    asked = set(document.indices(request))
    found = _matches(document, asked, reply, flat.casefold())
    handed = [line for i, line in enumerate(document.lines) if i in found]
    missing = [document.lines[i] for i in sorted(asked - found)]
    size = lambda lines: sum(len(line) for line in lines)

    ignored = ""

    def result(verdict: str, detail: str) -> Result:
        if ignored:
            detail += f". Ignored {ignored[:110]!r} because it also appears on complete replies."
        return Result(request, verdict, size(handed), size(wanted), detail, long_document, tuple(sorted(found)))

    if wanted and all(line in document.headings for line in missing):
        extra = len(found - asked)
        if extra:
            return result(RIGHT, f"all of it, plus {extra} other lines")
        return result(RIGHT, "all the text, without its heading" if missing else "exactly what was asked for")
    if not wanted and not flat:
        return result(TOLD, "no such section, and it returned nothing")

    copies = document.repeated.get(request, ())
    notices = _notices(document, request, reply, repeated=bool(copies))
    if request != "all" and not found.intersection(asked):
        notices = [line for line in notices if _is_notice(line, bool(copies), position=False)]
    notice = next((line for line in notices if _template(line, request) not in boilerplate), None)
    if notice:
        return result(TOLD, f"it says: {notice[:110]}")
    if notices:
        ignored = notices[0]
    if not flat:
        return result(SILENT, "returned nothing, and does not say why")
    if not wanted:
        return result(SILENT, f"no such section, but it returned other text: {flat[:60]!r}")
    for start, _ in document.twins:
        if start in asked and start not in found:
            title = document.lines[start].lstrip("# ")
            return result(SILENT, f"missing the heading {title!r} that tells the sections apart")
    counts = Counter(map(_plain, wanted))
    for line in missing:
        if counts[_plain(line)] > 1:
            return result(SILENT, f"missing a copy of {line[:60]!r}")
    if not handed:
        return result(SILENT, f"no full line of the document: {flat[:60]!r}")
    left_out = [copy[0] for copy in copies if not set(copy[1:]) <= set(handed)]
    if len(left_out) == 1:
        return result(SILENT, f"{request} appears twice, but it left out {_squash(left_out[0].lstrip('# '))!r}")
    got = len(wanted) - len(missing)
    return result(SILENT, f"{got} of {len(wanted)} lines, starting at {_squash(handed[0].lstrip('# '))[:50]!r}")


def _notices(document: Document, request: str, reply: str, repeated: bool) -> list[str]:
    """The warnings in a reply that are not the document's own words: the reader speaking."""
    whole = _squash(_unmarked(document.text)).casefold()
    own = None
    spoken = []
    for line in map(_squash, _unmarked(reply).splitlines()):
        # Only a line that reads like a warning matters. Testing that first keeps long replies fast.
        if not _is_notice(line, repeated):
            continue
        folded = _plain(line)
        if folded in whole:  # the document's own words, and no more
            continue
        own = own or {_plain(x) for x in document.lines} - {_plain(request)}  # a footer may repeat the request
        for text in sorted((x for x in own if x in folded), key=len, reverse=True):
            line = re.sub(re.escape(text), "\n", line, flags=re.I)
        spoken += [part for part in map(_squash, line.split("\n")) if part and _plain(part) not in whole]
    return [part for part in spoken if _is_notice(part, repeated)]


def _template(line: str, request: str) -> str:
    """The line without what changes from reply to reply: the request, and numbers other than 0 ("0 lines remaining")."""
    line = re.sub(rf"(?<!\w){re.escape(_squash(request))}(?!\w)", "<request>", line, flags=re.I)
    if COUNT.search(line):  # "1 to 24000 of 89403" is judged by its numbers
        return line
    return re.sub(r"\d[\d,.:]*", lambda m: m[0] if not m[0].strip("0,.:") else "<n>", line)


def _flatten(value: Any, key: str = "") -> list[str]:
    """Structured replies as lines. Fields that are empty, false or 0 say nothing, so "truncated": false is dropped.
    "complete": false is the exception: it is a warning."""
    if isinstance(value, dict):
        return [line for k, v in value.items() for line in _flatten(v, str(k))]
    if isinstance(value, (list, tuple)):
        return [line for v in value for line in _flatten(v, key)]
    if value is False and re.sub(r"[_-]", "", key).casefold() in ("complete", "iscomplete"):
        return ["incomplete"]
    if value is None or value is False or value == 0 or value == "":
        return []
    if isinstance(value, str):
        return ([f"{key}: {value}"] if key and (NOTICE.search(key) or REPEATED.search(key)) else value.splitlines())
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


def _joined(parts: list) -> Any:
    """A stream of text chunks is one text, not a line each."""
    for kind in (str, bytes):
        if parts and all(isinstance(part, kind) for part in parts):
            return kind().join(parts)
    return parts


async def _collect(reply):
    if inspect.isasyncgen(reply):
        return _joined([part async for part in reply])
    return await reply


def resolve(reply):
    """Finish reading while the source file is still available."""
    if inspect.isawaitable(reply) or inspect.isasyncgen(reply):
        reply = asyncio.run(_collect(reply))
    elif inspect.isgenerator(reply):
        reply = _joined(list(reply))
    return reply


def _call(reader: Callable[[str, str], Any], source: str, request: str) -> tuple[str, str]:
    """(the reply, "") or ("", the name of the error). An error's message may quote the whole
    document, as when open() is given the text, so it is never counted as handed over."""
    try:
        reply = resolve(reader(source, request))
        return as_text(reply), ""
    except (Exception, SystemExit) as error:  # an error is a clear answer: the AI is told
        return "", type(error).__name__


def check(reader: Callable[[str, str], Any], markdown: bool = False, filler: int = FILLER,
          document: Document | None = None) -> list[Result]:
    """Ask ``reader(text, request)`` for known sections and compare every reply with the right answer.

    ``filler`` sets the length of the long document (about 60 characters a line).
    ``document`` asks about your own text instead (see own.py).
    """
    if document:
        asked = [(document, request, False) for request in document.answers]
    else:
        short, long = build(markdown), build(markdown, filler)
        asked = [(short, request, False) for request in short.answers]
        asked += [(long, request, True) for request in ("all", "ARTICLE I", "Section 9.07")]
    replies, results = [], []
    for doc, request, is_long in asked:
        reply, error = _call(reader, doc.text, request)
        replies.append(reply)
        if error:
            wanted = sum(map(len, doc.answers[request]))
            results.append(Result(request, TOLD, 0, wanted, f"it raised {error}", is_long))
        else:
            results.append(judge(doc, request, reply, is_long))

    # A line in every reply that holds text, complete ones included, says nothing about any of them
    texts = [i for i, result in enumerate(results) if result.handed]
    verdicts = {results[i].verdict for i in texts}  # only a "told" can change
    if len(texts) > 1 and {RIGHT, TOLD} <= verdicts:
        common = frozenset.intersection(*(frozenset(_template(line, asked[i][1])
                                                  for line in _notices(*asked[i][:2], replies[i], True)) for i in texts))
        if common:
            for i, (doc, request, is_long) in enumerate(asked):
                if results[i].verdict == TOLD and replies[i]:
                    results[i] = judge(doc, request, replies[i], is_long, common)
    return results
