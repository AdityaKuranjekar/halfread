# halfread

[![test](https://github.com/AdityaKuranjekar/halfread/actions/workflows/test.yml/badge.svg)](https://github.com/AdityaKuranjekar/halfread/actions/workflows/test.yml)

**Checks whether a document tool hands an AI everything it asked for, or only part of it with no warning. For the AI you use, it shows which facts it found, and what page each one is on.**

[![Be the AI: you get one clause, answer, and see what you were never shown. Then a real AI run that said "not in the contract" about page 94.](docs/demo.gif)](https://adityakuranjekar.github.io/halfread/)

| What we tested | Result |
|---|---|
| Asking IRYS's Stateful Swarms for "all" of 510 public contracts | **228 came back wrong or partial, with no warning.** With [our fix](https://github.com/dl1683/irys-stateful-swarms/pull/60), waiting for review: 0 |
| A contract pasted earlier in a chat with a small local AI that ran out of room | [Dropped without a word in 6 of 6 chats](evidence/README.md#13-a-contract-pasted-earlier-in-a-chat-ollama-dropped-it-without-a-word) |
| Three AI coding tools on 250-page contracts | [28 of 30 runs found everything](#test-an-ai-without-code). Two said "not in the contract" about a clause that was there |
| Do full Swarms reports get better with the fix? | Not shown. An early version [missed 2 of our 4 goals](evidence/README.md) |

| You are | Start here |
|---|---|
| Curious | **[Be the AI for 20 seconds](https://adityakuranjekar.github.io/halfread/)**: you get exactly what the AI got, and one question to answer |
| Using an AI to read documents | **[Test the AI you use](https://adityakuranjekar.github.io/halfread/test.html)**: give it our made-up contract, paste its answers, see which facts it found and which it missed. Or [use your own document](https://adityakuranjekar.github.io/halfread/own.html). No code, no sign-up |
| Building a tool that reads documents | [Check your own reader](#check-your-own-reader) with one command, on our contract or [yours](#check-with-your-own-document) |

## How it goes wrong

An AI agent asks a tool for part of a document: "all", or "Section 9.07". If the tool returns the wrong part and gives no warning, the AI answers from it anyway, and "not found" may only mean "I was never shown that page".

We found this in IRYS's open-source [Stateful Swarms](https://github.com/dl1683/irys-stateful-swarms). Its lookup compared letters. Ask it for **"all"** of [this public contract](https://adityakuranjekar.github.io/halfread/) and "all" matches "sh**all**", so one clause comes back: 196 of 14,171 characters. In a full run we logged on another contract, its AI workers asked for "all" 21 times and got 193 of 25,647 characters each time.

## Try it

Python 3.10 or newer. No other packages, no API key.

```
git clone https://github.com/AdityaKuranjekar/halfread
cd halfread
pip install .
halfread examples/swarms_before.py:read
```

```
SILENT  all                      2 of 27 lines, starting at '2.01 Supplier shall deliver the Services'
ok      9.07 Governing Law       exactly what was asked for
...
8 of 11 requests got wrong or partial text with no warning.
```

`examples/swarms_after.py:read` is the same code with our fix, and gets 0 of 11.

## Check your own reader

Start with a working sample. The first command creates `my_reader.py` and leaves any existing file untouched.

```
halfread --init
halfread my_reader.py:read
```

The sample returns the whole document for `all` and explains that it cannot look up sections. Replace the sample call with your own function and run the second command again. Return what your AI would see. For example, your file could look like this.

```python
# my_reader.py
from my_app import get_section

def read(text, request):
    return get_section(text, request)
```

If your function takes a file path, write `def read(path, request):` and add `--path`. If it finds sections by `#` headings, add `--markdown`. For a class, create the object inside `read` and call its method there.

| Option | Use it when |
|---|---|
| `--path` | your function takes a file path instead of the text |
| `--markdown` | your reader finds sections by `#` headings |
| `--json` | another program will read the result |
| `--document FILE` | you want to check with your own .txt or .md file |

Each request ends in one of three ways:

- **ok**: everything asked for was handed over. Extra text is allowed and counted, so a reader that always returns the whole file is ok until it cuts a long one.
- **told**: it was not, but the reply says so. A raised error, "not found" or "characters 1 to 24000 of 89403" are all fine.
- **SILENT**: wrong or partial text, and nothing that says so. The command exits with 1, so it can fail a build.

If no request at all gets the right text, it exits with 2. That usually means the function was called the wrong way. It also exits with 2 if your function cannot be loaded.

halfread brings its own invented contract. No line in it repeats, so it can see exactly which lines your reader returned. One section number does: 2.01 is in an article and again in an exhibit at the end. A reader that returns only one of the two, and does not say there is another, is SILENT.

## Check with your own document

```
halfread my_reader.py:read --document contract.txt
```

halfread looks for numbered (5. or 5.2), ARTICLE and `#` headings. It asks for "all", up to 10 sections, and one section that does not exist. A reader that returns the whole file for that last one, with no "not found", is SILENT. It only picks a section when it can tell where it starts and ends, and says how many headings it skipped. If fewer than two are certain, it exits with 2.

The file must be UTF-8 and under 1,000,000 characters. This works with `--path`, `--markdown`, `--json` and `--mcp`. Your reader gets your text. With `--path` or `--mcp` it is written to a temporary file, which is deleted afterwards.

## Test an AI without code

The [test page](https://adityakuranjekar.github.io/halfread/test.html) makes a contract of 10, 100 or 250 pages, with 12 facts spread from the first page to the last. You give it to an AI that takes files, ask our 15 questions (three have no answer in the contract), and paste back what it said. Everything is marked in your browser.

We ran it 30 times with three coding tools on 250-page contracts:

| Tool | Facts found | Said "not in the contract" about a fact that was there |
|---|---|---|
| Codex, low effort | 70 of 72 | 2 |
| Codex, medium effort | 72 of 72 | 0 |
| Antigravity | 72 of 72 | 0 |
| Claude Code, Haiku | 72 of 72 | 0 |
| Claude Code, Sonnet | 72 of 72 | 0 |

**Long chats can lose the contract.** We pasted one into a chat with a local model (Ollama, context 8192), added some notes, then asked. In 6 of 6 chats it had been dropped with no warning, and the model said "not in the contract". This is a known design choice in Ollama; `"truncate": false` turns it into an error. [Details](evidence/README.md#13-a-contract-pasted-earlier-in-a-chat-ollama-dropped-it-without-a-word).

In one of the two Codex misses, Codex searched the file for "price increase". The contract says "raise its prices". It was allowed to answer "cannot tell", and did not. Six contracts are too few to rank tools. Every answer is saved: [Codex and Antigravity](evidence/README.md#11-two-ai-tools-on-250-page-contracts), [Claude Code and a local model](evidence/README.md#12-a-local-model-through-ollama-and-claude-code).

A miss can mean the AI was never shown that page, or that it was shown it and overlooked it. This test cannot tell which.

**Your AI says something isn't in your document?** Open the file on [this page](https://adityakuranjekar.github.io/halfread/own.html) and type the words. It shows whether they are there, how far through, and the text around them. Whole words only, so "all" does not match "shall". If they aren't there, the idea may still be, in other words. The file stays in your browser.

**With your own document:** the [second page](https://adityakuranjekar.github.io/halfread/own.html) puts up to 12 small marks in a copy of your Word or text file, and your AI lists the marks it sees. For each one it leaves out, you get the page and the words that follow, so you know where to look. Your file stays in your browser until you give the copy to your AI. A full list proves little, because a tool can search for the marks. A missing one is worth a look.

## Add it to your build

On GitHub Actions, add these steps to a workflow:

```yaml
- uses: actions/checkout@v7
- uses: actions/setup-python@v7
  with:
    python-version: "3.14"
# install your own project here, if your reader imports it
- uses: AdityaKuranjekar/halfread@v0.4.0
  with:
    reader: my_reader.py:read
    options: --markdown   # leave out if you need no options
```

The step fails when halfread exits with 1 or 2, and the results appear in the run's summary. It uses the `python` that is already set up, so your reader can import your own packages.

Anywhere else, install it without cloning and run the same command:

```
pip install git+https://github.com/AdityaKuranjekar/halfread
```

## Check an MCP server

If your AI reads documents through an [MCP](https://modelcontextprotocol.io) server, you can check it without writing any code. Install halfread as above, then give it the command that starts your server, the tool to call, and the tool's arguments. `some-server` and `read_section` stand for yours:

```
halfread --mcp "npx -y some-server@1.0.0 {dir}" --tool read_section --arg "path={file}" --arg "section={request}"
```

halfread writes its invented contract into a temporary folder, starts your server, calls the tool once for each request, then stops the server and deletes the folder. It fills in three placeholders, so type them as they are:

| Placeholder | halfread puts in |
|---|---|
| `{dir}` | the temporary folder, for servers that must be told which folder they may read |
| `{file}` | the contract inside that folder |
| `{request}` | what is asked for, such as `all` or `Section 9.07` |

Give one `--arg name=value` for each argument of the tool. The value is sent as text. For a number, `true` or a list, write `:=` and JSON, such as `--arg limit:=100`. If you do not know the tool's name, type any name and halfread lists the tools your server offers.

Results read as above. An error from the tool counts as **told**. halfread exits with 2, and no verdict, if the server does not start, stops, or takes more than 60 seconds to answer (`--timeout` changes that). Add `--markdown` if your tool finds sections by `#` headings.

It only works with servers that run on your computer and talk over stdio, not ones reached by a web address. It runs the command you give it, with your permissions. A tool that has no argument for choosing a section can only be asked for the same thing every time, so most of the requests say little about it.

## What we measured

On [510 public contracts](https://www.atticusprojectai.org/cuad) (CUAD, CC BY 4.0), with no AI involved:

| Request | Wrong or partial, no warning: original | With the fix |
|---|---|---|
| "all" | 228 of 510 | 0 |
| "Section 9.07" style | 7,567 of 8,398 | 0 |
| "ARTICLE IX" style | 458 of 875 | 0 |
| A number that appears more than once, such as 2.1 in an agreement and in its appendix | 523 of 562 | 0 |

On 100 merger agreements, a harder set, "all" went from 87 silent faults to 0, but "Section N" requests only from 4,521 of 7,977 (57%) to 419 (5%). Mostly the fix returns a line of the contents page. We had set a mark of 1%, so [this test failed](evidence/README.md#10-a-second-set-of-contracts-merger-agreements-2-of-4-marks-passed).

In the two full Swarms runs we logged, 41 of 45 requests were for "all". We chose both contracts because the fault affects them. We have not seen the "Section 9.07" fault in a real run.

**Does it change answers?** On 100 contracts picked at random, we gave a small local model the first 24,000 characters of what "all" returns and asked which of 10 clauses the contract has. We count only clauses that start inside those characters:

| | Original | With the fix |
|---|---|---|
| Clause is there, AI said "not found" | 116 of 233 (50%) | 47 of 233 (20%) |
| Clause is not there, AI said "found" | 27 of 526 (5%) | 43 of 526 (8%) |

This is the fix as it stands in pull request #60; the saved answers are in `evidence/r_results.json`. The first version of the fix gave almost the same result (`python evidence/score.py`).

**Give your AI a third answer.** We showed the same model parts of 62 contracts, and asked about clauses that were not in those parts:

| Allowed answers | Wrongly said "no" |
|---|---|
| yes, no | 281 of 299 (94%) |
| yes, no, cannot tell | 17 of 299 (6%) |

It is not free: with a whole contract in front of it, the AI gave a correct "no" for 60% of absent clauses instead of 94%. Telling it how much of the contract it had been given did not help. [Marks, failures and limits](evidence/README.md#6-letting-the-ai-say-cannot-tell-2-of-3-marks-passed).

## What we can't claim

- **It does not make full Swarms reports better.** We ran full Swarms on two contracts, with four pass marks written down first. The fix met only two of them, and most long quotes in the reports were still invented. Details are in [evidence](evidence/README.md).
- **The "all" in "shall" bug is not common.** We ran 15 other reading tools, chosen by hand. None had this exact fault, and 10 warned the AI or returned an error. Four had a different silent fault.
- **Handed over is not the same as read.** halfread checks what the AI was given, not what it understood.
- **It does not check order.** If every line comes back, but shuffled, halfread says ok.
- **It can misjudge a warning.** halfread looks for phrases such as "not found" and explains when it ignores a warning that also appears on complete replies. A label such as "page 1 of 3" can explain a partial reply to `all`. On a section request, a position alone counts only if the reply includes a line from that section. Unusual page markers can still interrupt a line and make it look incomplete.

## The fix for Stateful Swarms

Two separate patches against commit `df49048`, in [patches](patches):

1. `1-section-lookup.patch` returns the section that was asked for, or says it was not found, in most cases. On merger agreements it was still silently wrong for 5% of "Section N" requests: mostly a contents page line, sometimes a section cut short.
2. `2-first-pass-reads-everything.patch` makes the first reading pass cover all the text instead of about half, for 29% more reading calls.

Swarms' own tests still pass: 573 before, 635 with both patches and their 62 new tests ([output](evidence/output/swarms_tests.txt)).

The first patch is open upstream as [pull request #60](https://github.com/dl1683/irys-stateful-swarms/pull/60). The second has not been submitted.

An agreement and its appendix can both have a Section 2.1. Our first version returned only the longer one, without saying so. The patch now returns both and says where each one is.

## Develop

```
python -m unittest discover -s tests
node --test tests/test_page.mjs tests/test_own_page.mjs
```

The checker is tested too. `tests/test_fuzz.py` damages or restyles correct replies in 4,000 random ways where the right verdict is known. If one fails, it prints the seed so you can replay it. A full check must also finish within 2 seconds.

The pages are plain HTML and JavaScript in `docs/`. The first one copies the Swarms lookup rules, and `tools/check_parity.py` compares it with the real Python code.

Built for the IRYS Prove & Build challenge. MIT licence. Third-party work is listed in [CREDITS.md](CREDITS.md).
