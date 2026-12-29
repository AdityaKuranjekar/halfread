"""The built-in test document: an invented contract in which every line is unique, but one section number is not.

Because no line repeats, or sits inside another line, we can tell exactly which
lines a reader handed over, even if it changed the spacing or added markup.
"""
from __future__ import annotations

from dataclasses import dataclass

# (article heading, [(number, clause title, clause text)]). "shall" is there on purpose: it contains "all".
ARTICLES = [
    ("ARTICLE I DEFINITIONS", [
        ("1.01", "Affiliate", "Affiliate means a company under common control with Northwind Mills."),
        ("1.02", "Services", "Services means the grain testing described in the first order form."),
    ]),
    ("ARTICLE II DELIVERY", [
        ("2.01", "Supplier shall deliver the Services", "Samples leave the Harrow depot every second Tuesday."),
        ("2.02", "Allocation of Costs", "Each side pays its own freight, and Northwind pays for sample jars."),
    ]),
    ("ARTICLE III TERM", [
        ("3.01", "Initial Term", "This agreement runs for thirty months from the signing date."),
        ("3.02", "Early Exit", "Northwind may leave on ninety days written notice after the first harvest."),
    ]),
    ("ARTICLE IX MISCELLANEOUS", [
        ("9.01", "Notices", "Letters go by courier to 14 Quay Street, marked for the contracts desk."),
        ("9.07", "Governing Law", "The laws of New Jersey govern this agreement."),
        ("9.08", "Insurance", "The supplier keeps five million dollars of liability cover."),
    ]),
    # 2.01 again, as when an agreement and its appendix are numbered separately
    ("EXHIBIT A PRICES", [
        ("2.01", "Price per Sample", "Testing one jar of wheat costs forty dollars, billed monthly."),
    ]),
]


@dataclass(frozen=True)
class Document:
    lines: tuple[str, ...]
    headings: frozenset[str]
    # request -> the lines that a correct reader hands over; an empty tuple means "no such section"
    answers: dict[str, tuple[str, ...]]
    # request -> each of the sections that share its number
    repeated: dict[str, tuple[tuple[str, ...], ...]]
    source: str = ""  # the text as it was read, when it is your own file
    numbers: tuple[int, ...] = ()  # original line numbers after skipping page furniture
    twins: tuple[tuple[int, int], ...] = ()  # spans of sections with identical bodies

    def indices(self, request: str) -> tuple[int, ...]:
        """Positions in lines, including separate occurrences of identical text."""
        answer = self.answers[request]
        if request == "all":
            return tuple(range(len(self.lines)))
        if self.source and answer:  # a contiguous section, possibly also named in the contents
            start = self.lines.index(answer[0])
            while self.lines[start:start + len(answer)] != answer:
                start = self.lines.index(answer[0], start + 1)
            return tuple(range(start, start + len(answer)))
        # Built-in requests can span disjoint sections. Every line is unique.
        wanted = set(answer)
        return tuple(i for i, line in enumerate(self.lines) if line in wanted)

    @property
    def text(self) -> str:
        return self.source or "\n".join(self.lines) + "\n"


def build(markdown: bool = False, filler: int = 0) -> Document:
    """``filler`` adds that many lines to clause 1.02, to go past a reader's length limit."""
    one, two = ("# ", "## ") if markdown else ("", "")
    opening = ["GRAIN TESTING AGREEMENT", "Between Northwind Mills and Harrow Laboratory."]
    lines, sections, headings = list(opening), {}, set()
    for article, clauses in ARTICLES:
        whole = [one + article]
        headings.add(one + article)
        for number, title, body in clauses:
            clause = [f"{two}{number} {title}", body]
            headings.add(clause[0])
            if number == "1.02":
                clause += [f"Order line {i:05d}: one jar of winter wheat from silo {i:05d}." for i in range(filler)]
            sections.setdefault(number, []).append(tuple(clause))
            whole += clause
        sections[" ".join(article.split()[:2])] = [tuple(whole)]
        lines += whole
    [law], both = sections["9.07"], tuple(sections["2.01"])
    return Document(tuple(lines), frozenset(headings), {
        "all": tuple(lines),
        "9.07 Governing Law": law,
        "Section 9.07": law,
        "9.07": law,
        "ARTICLE IX": sections["ARTICLE IX"][0],
        "ARTICLE I": sections["ARTICLE I"][0],
        "2.01": both[0] + both[1],
        "Section 9.99": (),
    }, {"2.01": both})
