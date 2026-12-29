"""Questions about your own document: only sections whose start and end are certain.

A numbered section is used when its number is found once and the next number follows it, with nothing
between them but its own subsections: then its text is every line from its heading to the next one.
A "#" section ends at the next heading of its level or above. Anything else is skipped, not guessed.
"""
from __future__ import annotations

import re
from bisect import bisect_right
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from .check import _plain
from .document import Document

MOST = 10                  # sections asked for, besides "all" and one that does not exist
FEWEST = 2
LIMIT = 1_000_000          # characters; comparing a longer reply line by line gets slow
SHORTEST, HEADING = 80, 80  # a section holds at least this much; a first line no longer than this is a heading

MARKDOWN = re.compile(r"(#{1,6})[ \t]+(.*?)[ \t#]*$")
ARTICLE = re.compile(r"(ARTICLE|Article)[ \t]+([IVXL]+|\d{1,3})(?=$|[ \t]*[.:\u2013\u2014-]|[ \t]+[A-Z])")
# "5. Term", "5.2 Term", "Section 5 Term". A bare "5 Term" or a line that is only "5." may be a page number.
NUMBERED = re.compile(r"(?:(SECTION|Section)[ \t]+(\d{1,3}(?:\.\d{1,3})*)(?:[.):]|[ \t]*[\u2013\u2014-](?=[ \t]))?|(\d{1,3}(?:\.\d{1,3})+)[.)]?|(\d{1,3})[.)])"
                      r"(?(1)(?=$|[ \t]+[\"'\u201c\u2018(\[]?[A-Z])|(?=[ \t]+[\"'\u201c\u2018(\[]?[A-Z]))")
# A line that may end a section without being numbered
BREAK = re.compile(r"(EXHIBIT|Exhibit|SCHEDULE|Schedule|APPENDIX|Appendix|ANNEX|Annex|ATTACHMENT|Attachment|PART|Part"
                   r"|IN WITNESS|ARTICLE|Article)\b")
PAGE = re.compile(r"\d{1,3}\.?|(?:page\s+)?\d+\s+of\s+\d+|page\s+\d+"
                  r"|[-\u2013\u2014]+\s*(?:page\s+)?\d+(?:\s+of\s+\d+)?\s*[-\u2013\u2014]+", re.I)


class Unclear(Exception):
    """Not enough sections whose text is certain."""


@dataclass(frozen=True)
class Heading:
    line: int
    kind: str               # "#", "article" or "section"
    path: tuple[int, ...]   # (level,) for "#"
    request: str


def _roman(numeral: str) -> int:
    values = [{"I": 1, "V": 5, "X": 10, "L": 50}[c] for c in numeral]
    return sum(-v if v < after else v for v, after in zip(values, values[1:] + [0]))


def _words(line: str) -> bool:
    return any(c.isalpha() for c in line)


def _markdown(lines: list[str]) -> list[Heading]:
    found, fenced = [], False
    for i, line in enumerate(lines):
        if line.startswith(("```", "~~~")):
            fenced = not fenced
        match = None if fenced else MARKDOWN.match(line)
        if match and _words(match[2]):
            title = " ".join(match[2].replace("*", "").replace("`", "").split())
            found.append(Heading(i, "#", (len(match[1]),), title))
    return found


def _numbered(lines: list[str]) -> list[Heading]:
    found, before = [], ""
    for i, line in enumerate(lines):
        if not line:
            before = ""
            continue
        article, number = ARTICLE.match(line), NUMBERED.match(line)
        # Not a sentence that wrapped onto a new line: "as set out in\nSection 5. The ..."
        fresh = not before or before[-1] in ".:;!?)\"\u201d" or before.isupper() or not _words(before) \
            or (found and found[-1].line == i - 1)
        if fresh and article:
            value = int(article[2]) if article[2].isdigit() else _roman(article[2])
            found.append(Heading(i, "article", (value,), f"{article[1]} {article[2]}"))
        elif fresh and number and "...." not in line and ". . ." not in line:
            written = number[2] or number[3] or number[4]
            path = tuple(map(int, written.split(".")))
            if len(path) == 2 and path[1] == 0:  # "4.0" is section 4, and 4.1 is inside it
                path = path[:1]
            found.append(Heading(i, "section", path, f"Section {written}"))
        before = line
    return _without_contents(lines, found)


def _without_contents(lines: list[str], found: list[Heading]) -> list[Heading]:
    """Drop a table of contents: three or more headings with next to nothing between them, seen again later."""
    drop, start = set(), 0
    last = {(h.kind, h.path): n for n, h in enumerate(found)}
    for n, heading in enumerate(found):
        following = found[n + 1].line if n + 1 < len(found) else len(lines)
        if sum(_words(line) for line in lines[heading.line + 1:following]) <= 1 and n + 1 < len(found):
            continue
        run = [k for k in range(start, n + 1) if last[found[k].kind, found[k].path] > n]
        if len(run) >= 3:
            drop.update(run)
        start = n + 1
    return [heading for n, heading in enumerate(found) if n not in drop]


def _ends(lines: list[str], found: list[Heading]) -> list[tuple[Heading, int]]:
    """(heading, the line after its section) for every heading whose extent is certain."""
    count: dict = {}
    at: dict = {}
    for n, heading in enumerate(found):
        key = heading.request.casefold() if heading.kind == "#" else (heading.kind, heading.path)
        count[key], at[key] = count.get(key, 0) + 1, n
    sure = []
    for n, heading in enumerate(found):
        if heading.kind == "#":
            if count[heading.request.casefold()] == 1:
                end = next((h.line for h in found[n + 1:] if h.path <= heading.path), len(lines))
                sure.append((heading, end))
            continue
        kind, path = heading.kind, heading.path
        following = (kind, path[:-1] + (path[-1] + 1,))
        if count[kind, path] != 1 or count.get(following) != 1 or at[following] <= n:
            continue
        inside = found[n + 1:at[following]]
        if kind == "article":
            own = all(h.kind == "section" and h.path[0] == path[0] for h in inside)
        else:
            own = all(h.kind == "section" and h.path[:len(path)] == path and len(h.path) > len(path) for h in inside)
        end = found[at[following]].line
        heads = {h.line for h in inside}
        titles = any(i not in heads and len(line) <= 60 and _words(line) and (line.isupper() or BREAK.match(line))
                     for i, line in enumerate(lines[heading.line + 1:end], heading.line + 1))
        if own and not titles:
            sure.append((heading, end))
    return sure


def read_document(path: str | Path) -> tuple[Document, int, int]:
    """(the questions about this file, how many sections were certain, how many headings were skipped)"""
    try:
        text = Path(path).read_text(encoding="utf-8-sig")
    except UnicodeDecodeError:
        raise Unclear(f"{path} is not UTF-8 text. Save it as .txt or .md in UTF-8 first.") from None
    except OSError as error:
        raise Unclear(f"cannot read {path}: {error.strerror or error}") from None
    if len(text) > LIMIT:
        raise Unclear(f"{path} has {len(text):,} characters. The limit is {LIMIT:,}: check a part of it.")
    return questions(text)


def questions(text: str) -> tuple[Document, int, int]:
    lines = [line.strip() for line in text.split("\n")]
    found = _markdown(lines)
    if len(found) < 2:
        found = _numbered(lines)

    numbers = tuple(i for i, line in enumerate(lines, 1)
                    if any(c.isalnum() for c in line) and not PAGE.fullmatch(line))
    kept = tuple(lines[i - 1] for i in numbers)
    total = sum(map(len, kept))
    ends = dict(_ends(lines, found))
    # Compare even with sections outside the sample, including the last numbered one.
    bodies = defaultdict(list)
    sections = []
    for n, heading in enumerate(found):
        end = ends.get(heading, found[n + 1].line if n + 1 < len(found) else len(lines))
        start, stop = bisect_right(numbers, heading.line), bisect_right(numbers, end)
        section = kept[start:stop]
        body = " ".join(map(_plain, section[1:]))
        if body:
            bodies[body].append((start, stop))
        if heading not in ends or not section:
            continue
        if heading.request.casefold() == "all":  # that already means the whole file
            continue
        size = sum(map(len, section))
        if size >= SHORTEST and size < 0.9 * total:
            sections.append((heading.request, section))
    skipped = len(found) - len(sections)
    if len(sections) < FEWEST:
        raise Unclear(f"found {len(found)} headings but only {len(sections)} sections whose start and end are certain, "
                      f"and {FEWEST} are needed. Numbered (5. or 5.2), ARTICLE and # headings are understood.")

    step = max(1, (len(sections) - 1) / (MOST - 1))
    chosen = [sections[round(i * step)] for i in range(min(MOST, len(sections)))]
    answers = {"all": kept, **dict(chosen)}
    absent = 999
    while str(absent) in text:
        absent += 1000
    answers[f"Section {absent}"] = ()
    headings = frozenset(s[0] for _, s in chosen if len(s) > 1 and len(s[0]) <= HEADING)
    twins = tuple(span for group in bodies.values() if len(group) > 1 for span in group)
    required = {kept[start] for start, _ in twins}
    return Document(kept, headings - required, answers, {}, text, numbers, twins), len(sections), skipped
