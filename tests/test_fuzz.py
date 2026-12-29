"""Seeded fuzz of judge(): damage or restyle a correct reply, where the true verdict is known.

Each case depends only on (seed, number). Replay one with:
    HALFREAD_SEED=1 HALFREAD_CASE=17 python -m unittest tests.test_fuzz
"""
import json
import os
import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from halfread.check import as_text, judge  # noqa: E402
from halfread.document import build  # noqa: E402

SEED = int(os.environ.get("HALFREAD_SEED", 1))
CASES = 4000
DOCUMENTS = [build(markdown, filler) for markdown in (False, True) for filler in (0, 40)]

WARNINGS = ("[Truncated]", "[Showing 100 of 900 characters]", "Page 1 of 3", "(1/3)", "Section not found.",
            "[Output cut at 4000 characters]", 'For more, ask for "all (part 2)".', "Error: file ended early",
            "Only the first part is shown.", "Part 2/5.", "[Characters 1 to 24,000 of 89,403.]")
# These excuse a reply only when the number asked for appears twice
REPEATS = ("[2.01 appears 2 times.]", "2 matches", "Multiple sections match.", "Also in Exhibit A.")
FOOTERS = ("Page 1 of 1", "Page 12 of 12",
           "If you see an error, contact support.", "In case of error, call the desk.", "Results may be truncated.", "Source: contract.txt", "Confidential. Do not copy.", "End of document.",
           "Printed 12/25/2026", "Retrieved 1/5/2027 09:14", "For more information, contact the contracts desk.",
           "For more details see the order form.", "Copyright 2019-2024 Northwind Mills", "---", "Rev. 2",
           "The document has 12 sections.", "1 match")


# Damage: each returns the lines of a wrong or partial reply (it may still happen to be complete)
def keep(rng, document, lines):
    return lines


def drop(rng, document, lines):
    gone = set(rng.sample(range(len(lines)), rng.randint(1, max(1, len(lines) // 2)))) if lines else set()
    return [line for i, line in enumerate(lines) if i not in gone]


def cut(rng, document, lines):
    text = "\n".join(lines)
    return text[:rng.randrange(len(text) + 1)].split("\n")


def swap(rng, document, lines):
    return list(rng.choice([found for found in document.answers.values() if found]))


def one_copy(rng, document, lines):
    """Only one of the sections that share a number."""
    copies = [c for c in document.repeated.values() if lines == [line for copy in c for line in copy]]
    return list(rng.choice(copies[0])) if copies else lines


def start(rng, document, lines):
    return document.text[:rng.randrange(len(document.text))].split("\n")


# Harmless restyling: the same text, written differently
def spacing(rng, lines):
    return [rng.choice(("", "  ", "\t")) + line.replace(" ", rng.choice(("  ", " \t", "\u00a0"))) for line in lines]


def wrap(rng, lines):
    return [line.replace(" ", "\n", 1) if rng.random() < 0.3 else line for line in lines]


def case(rng, lines):
    return [rng.choice((str.upper, str.lower, str.title, str))(line) for line in lines]


def marks(rng, lines):
    around = (("", ""), ("**", "**"), ("- ", ""), ("> ", ""), ("`", "`"), ("### ", ""), ("| ", " |"))
    return [left + line + right for line in lines for left, right in [rng.choice(around)]]


def emphasis(rng, lines):
    def bold(line):
        words = line.split(" ")
        i = rng.randrange(len(words))
        if words[i] and words[i] != "#" and words[i] != "##":
            words[i] = rng.choice(("**{}**", "*{}*", "`{}`")).format(words[i])
        return " ".join(words)
    return [bold(line) for line in lines]


def numbered(rng, lines):
    form = rng.choice(("{}: {}", "{}\t{}", "{} | {}", "[{}] {}"))
    return [form.format(i, line) for i, line in enumerate(lines, 1)]


RESTYLES = (spacing, wrap, case, marks, emphasis, numbered)


def is_empty(text):
    """Nothing but leftover bold or code marks is still an empty reply."""
    return not text.replace("*", "").replace("`", "").split()


def wrapped(rng, text):
    quiet = {"truncated": False, "error": None, "missing": [], "error_count": 0}
    if not is_empty(text):  # a file name next to no text at all is ambiguous, so not generated
        quiet["source"] = "contract.txt"
    return rng.choice((
        lambda: text,
        lambda: json.dumps({"text": text, **quiet}),
        lambda: {"content": text.split("\n"), "has_more": False},
        lambda: json.dumps([{"text": line} for line in text.split("\n")]),
        lambda: {"result": {"text": text, "next_page": None}},
        lambda: text.encode("utf-8"),
    ))()


def make(number, seed=SEED):
    """(document, request, reply, true verdict, description)"""
    rng = random.Random(f"{seed}:{number}")
    document = rng.choice(DOCUMENTS)
    request = rng.choice(list(document.answers))
    wanted = document.answers[request]
    damage = rng.choice((keep, drop, cut, swap, start, one_copy))
    lines = damage(rng, document, list(wanted))
    # Ground truth is taken before restyling: which wanted lines are there, whole?
    complete = all(line in lines or line in document.headings for line in wanted)
    on_target = request == "all" or any(line in lines for line in wanted)

    used = [damage.__name__]
    for restyle in rng.sample(RESTYLES, rng.choice((0, 0, 1, 2))):
        lines = restyle(rng, lines)
        used.append(restyle.__name__)

    warned = rng.random() < 0.3
    notes = [rng.choice(WARNINGS)] if warned else []
    # A position alone cannot warn that a different section was returned.
    if not on_target and notes and notes[0] in ("Page 1 of 3", "(1/3)", "Part 2/5."):
        warned = False
    if rng.random() < 0.2:
        notes.append(rng.choice(REPEATS))
        warned = warned or request in document.repeated
    notes += rng.sample(FOOTERS, rng.choice((0, 0, 1, 2)))
    rng.shuffle(notes)
    for note in notes:
        lines = [note, *lines] if rng.random() < 0.3 else [*lines, note]
    text = "\n".join(lines)

    if wanted:
        truth = "right" if complete else "told" if warned else "silent"
    else:
        truth = "told" if warned or is_empty(text) else "silent"
    return document, request, wrapped(rng, text), truth, f"{'+'.join(used)} notes={notes}"


class Fuzz(unittest.TestCase):
    def test_verdict_matches_the_damage_done(self):
        only = os.environ.get("HALFREAD_CASE")
        wrong, seen = [], set()
        for number in [int(only)] if only else range(CASES):
            document, request, reply, truth, how = make(number)
            got = judge(document, request, as_text(reply))
            seen.add(got.verdict)
            if got.verdict != truth:
                wrong.append(f"HALFREAD_SEED={SEED} HALFREAD_CASE={number}: {request!r} {how}\n"
                             f"  should be {truth}, got {got.verdict} ({got.detail})\n  reply: {reply!r:.300}")
        self.assertFalse(wrong, f"{len(wrong)} wrong, first 5:\n" + "\n".join(wrong[:5]))
        if not only:
            self.assertEqual(seen, {"right", "told", "silent"})

    def test_same_seed_and_number_give_the_same_case(self):
        for number in range(50):
            self.assertEqual(make(number)[1:], make(number)[1:])


if __name__ == "__main__":
    unittest.main()
