"""The section lookup of IRYS's Stateful Swarms: our fix, see patches/1-section-lookup.patch.
Copied from https://github.com/dl1683/irys-stateful-swarms (src/swarm/section_index.py), MIT licence, see examples/LICENSE.swarms.
Only the two small data classes and read() at the end were written for this example.
"""
from __future__ import annotations

import re

from dataclasses import dataclass


@dataclass
class SectionRange:
    name: str
    start_char: int
    end_char: int
    level: int


@dataclass
class SectionIndex:
    sections: list


def build_section_index(text: str) -> SectionIndex:
    sections: list[SectionRange] = []
    lines = text.split("\n")
    current_offset = 0
    patterns = [
        (1, r"^#{1}\s+(.+)$"),
        (1, r"^(ARTICLE|Article)\s+[IVXLCDM\d]+"),
        (2, r"^(SECTION|Section)\s+[\d.]+"),
        (2, r"^#{2}\s+(.+)$"),
        (3, r"^#{3}\s+(.+)$"),
        (3, r"^\s*\d+\.\d+\s+[A-Z]"),
        (1, r"^(EXHIBIT|Exhibit|SCHEDULE|Schedule)\s+[A-Z\d]"),
        (1, r"^#\s*Page\s+\d+"),
    ]
    for line in lines:
        stripped = line.strip()
        for level, pattern in patterns:
            if re.match(pattern, stripped):
                if sections:
                    sections[-1] = SectionRange(
                        sections[-1].name, sections[-1].start_char,
                        current_offset, sections[-1].level,
                    )
                sections.append(SectionRange(
                    name=stripped.lstrip("#").strip()[:120],
                    start_char=current_offset,
                    end_char=len(text), level=level,
                ))
                break
        current_offset += len(line) + 1
    if not sections:
        sections.append(SectionRange("Full Document", 0, len(text), 1))
    return SectionIndex(sections=sections)


_WHOLE_DOCUMENT = {
    "all", "full", "all sections", "all text", "document", "full document", "full text",
    "entire document", "entire text", "entire contract", "whole document", "whole contract",
}
_LABELS = {"section", "sec", "clause"}
_REFERENCE = re.compile(
    r"\b(article|exhibit|schedule)s?\s+([ivxlcdm]+|\d+(?:\.\d+)*|[a-z])\b|(?<![\w.$])(\d+(?:\.\d+)+)(?![\w%])", re.I)
_PART_OVERLAP = 2000


def _words(value: str) -> list[str]:
    return re.findall(r"[a-z0-9]+(?:\.[a-z0-9]+)*", value.lower())


def _contains(words: list[str], part: list[str]) -> bool:
    n = len(part)
    return n > 0 and any(words[i:i + n] == part for i in range(len(words) - n + 1))


def _span(text: str, index: SectionIndex, i: int) -> tuple[int, int]:
    """A section runs to the next heading of the same or a higher level."""
    s = index.sections[i]
    end = next((x.start_char for x in index.sections[i + 1:] if x.level <= s.level), len(text))
    return s.start_char, end


def _find_spans(text: str, index: SectionIndex, wanted: str) -> tuple[list[tuple[int, int]], list[str]]:
    """Spans for ``wanted`` in document order, and lines a worker should be told."""
    names = [_words(s.name) for s in index.sections]

    def longest(matches: list[int]) -> tuple[int, int]:
        # A heading is often repeated in a table of contents; the longest one is the real section
        return max((_span(text, index, i) for i in matches), key=lambda x: x[1] - x[0])

    words = _words(wanted)
    exact = [i for i, name in enumerate(names) if name and name == words]
    if exact:
        return [longest(exact)], []
    spans, missing = [], []
    for m in _REFERENCE.finditer(wanted):
        if m[3]:  # "Section 9.07" or "9.07 Governing Law" -> the heading numbered 9.07
            hits = [i for i, n in enumerate(names)
                    if n[:1] == [m[3]] or (n[:1] and n[0] in _LABELS and n[1:2] == [m[3]])]
        else:
            hits = [i for i, n in enumerate(names) if n[:2] == [m[1].lower(), m[2].lower()]]
        if hits:
            spans.append(longest(hits))
        else:
            missing.append(m[0])
    if spans:
        spans = sorted(set(spans))
        spans = [a for a in spans if not any(b != a and b[0] <= a[0] and a[1] <= b[1] for b in spans)]
        return spans, [f"[Not found: {', '.join(missing)}.]"] if missing else []
    # Whole words only: "all" must not match "shall", nor "ARTICLE I" match "ARTICLE IX"
    near = [i for i, name in enumerate(names) if _contains(words, name)]
    if near:
        i = max(near, key=lambda k: len(names[k]))
    else:
        i = next((k for k, name in enumerate(names) if _contains(name, words)), None)
    if i is None:
        return [], []
    return [_span(text, index, i)], [f"[Closest heading: {index.sections[i].name!r}.]"]


def resolve_section_text(text: str, index: SectionIndex, section_name: str,
                         max_chars: int = 24000) -> str:
    """Return the text of the section(s) asked for, including their sub-sections.

    When the result is not exactly what was asked for, it starts with a bracketed
    line that says so: a near match, a section that was not found, or text cut at
    ``max_chars``. Cut text can be continued by asking for "<name> (part 2)".
    """
    wanted, part = section_name.strip(), 1
    m = re.fullmatch(r"(.*?)\s*\(part (\d+)\)", wanted, re.I | re.S)
    if m:
        wanted, part = m[1], max(1, int(m[2]))
    notes: list[str] = []
    if wanted in ("", "*") or " ".join(_words(wanted)) in _WHOLE_DOCUMENT:
        chosen = text
    else:
        spans, notes = _find_spans(text, index, wanted)
        chosen = "\n".join(text[a:b] for a, b in spans)
        if not spans:
            chosen, notes = text, [f"[Section {wanted!r} was not found. This is the start of the document.]"]
    start = (part - 1) * max(1, max_chars - _PART_OVERLAP)
    if start and start >= len(chosen):
        return f"[There is no part {part}: this text has {len(chosen)} characters.]\n"
    shown = chosen[start:start + max_chars]
    if len(shown) < len(chosen):
        more = f" For more, ask for \"{wanted or 'all'} (part {part + 1})\"." if start + max_chars < len(chosen) else ""
        notes.append(f"[Characters {start + 1} to {start + len(shown)} of {len(chosen)}.{more}]")
    return "".join(n + "\n" for n in notes) + shown


def read(text: str, request: str) -> str:
    return resolve_section_text(text, build_section_index(text), request)
