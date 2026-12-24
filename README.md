# halfread

**Checks whether your document reader hands an AI the wrong text without saying so.**

An AI agent asks a tool for part of a document: "all", or "Section 9.07". If the tool returns the wrong part and gives no warning, the AI answers from it anyway, and "not found" may only mean "I was never shown that page".

We found this in IRYS's open-source [Stateful Swarms](https://github.com/dl1683/irys-stateful-swarms). A worker asked for **"all"** of a contract. The lookup compared letters, so "all" matched "sh**all**", and the worker got one clause: 196 of 14,171 characters.

**[Be the AI for 20 seconds](https://adityakuranjekar.github.io/halfread/)**: you get exactly what the AI got, and one question to answer. No sign-up.

[![You asked for all of a contract. This is what came back.](docs/card.png)](https://adityakuranjekar.github.io/halfread/)

## Try it

Python 3.10 or newer. No other packages, no API key.

```
git clone https://github.com/AdityaKuranjekar/halfread
cd halfread
pip install .
halfread examples/swarms_before.py:read
```

```
SILENT  all                      2 of 24 lines, starting at '2.01 Supplier shall deliver the Services'
ok      9.07 Governing Law       exactly what was asked for
...
7 of 10 requests got wrong or partial text with no warning.
```

`examples/swarms_after.py:read` is the same code with our fix, and gets 0 of 10.

## Check your own reader

Write a function that takes the document text and a request, and returns what your AI would see:

```python
# my_reader.py
from my_app import get_section

def read(text, request):
    return get_section(text, request)
```

```
halfread my_reader.py:read
```

If your function takes a file path, write `def read(path, request):` and add `--path`. If it finds sections by `#` headings, add `--markdown`. For a class, create the object inside `read` and call its method there.

| Option | Use it when |
|---|---|
| `--path` | your function takes a file path instead of the text |
| `--markdown` | your reader finds sections by `#` headings |
| `--json` | another program will read the result |

Each request ends in one of three ways:

- **ok**: everything asked for was handed over. Extra text is allowed and counted, so a reader that always returns the whole file is ok until it cuts a long one.
- **told**: it was not, but the reply says so. An error, "not found" or "characters 1 to 24000 of 89403" are all fine.
- **SILENT**: wrong or partial text, and nothing that says so. The command exits with 1, so it can fail a build.

If no request at all gets the right text, it exits with 2. That usually means the function was called the wrong way.

halfread brings its own invented contract. No line in it repeats, so it can see exactly which lines your reader returned.

## What we measured

On [510 public contracts](https://www.atticusprojectai.org/cuad) (CUAD, CC BY 4.0), with no AI involved:

| Request | Wrong or partial, no warning: original | With the fix |
|---|---|---|
| "all" | 228 of 510 | 0 |
| "Section 9.07" style | 7,567 of 8,398 | 0 |
| "ARTICLE IX" style | 458 of 875 | 1 |

In the two full Swarms runs we logged, 41 of 45 requests were for "all". We have not seen the "Section 9.07" fault in a real run.

**Does it change answers?** On 100 contracts picked at random, we gave a small local model what "all" returns and asked which of 10 clauses the contract has:

| | Original | With the fix |
|---|---|---|
| Clause is there, AI said "not found" | 116 of 233 (50%) | 46 of 233 (20%) |
| Clause is not there, AI said "found" | 27 of 526 (5%) | 42 of 526 (8%) |

`python evidence/score.py` recomputes this from the saved answers.

## What we can't claim

- **It does not make full Swarms reports better.** We ran full Swarms on two contracts, with four pass marks written down first. The fix met only two of them, and most long quotes in the reports were still invented. Details are in [evidence](evidence/README.md).
- **It is not a common bug.** We ran 15 other reading tools, chosen by hand. None had this exact fault, and most warn the AI properly.
- **Handed over is not the same as read.** halfread checks what the AI was given, not what it understood.
- **It can misjudge a warning.** To decide that a reply "says so", halfread looks for phrases such as "not found" or "page 1 of 3". It prints the line it matched so you can check.

## The fix for Stateful Swarms

Two separate patches against commit `df49048`, in [patches](patches):

1. `1-section-lookup.patch` returns the section that was asked for, or says it was not found.
2. `2-first-pass-reads-everything.patch` makes the first reading pass cover all the text instead of about half, for 29% more reading calls.

Swarms' own tests still pass: 573 before, 601 with both patches and their 28 new tests ([output](evidence/output/swarms_tests.txt)). They have not been submitted upstream yet.

## Develop

```
python -m unittest discover -s tests
```

The page is plain HTML and JavaScript in `docs/`. It copies the Swarms lookup rules, and `tools/check_parity.py` compares it with the real Python code.

Built for the IRYS Prove & Build challenge. MIT licence. Third-party work is listed in [CREDITS.md](CREDITS.md).
