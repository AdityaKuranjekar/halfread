<div align="center">

<h1>halfread</h1>

**When an AI says "it's not in your document", did it see the whole document?**<br>
halfread helps you find out.

[![tests](https://github.com/AdityaKuranjekar/halfread/actions/workflows/test.yml/badge.svg)](https://github.com/AdityaKuranjekar/halfread/actions/workflows/test.yml)
![Python 3.10 or newer](https://img.shields.io/badge/python-3.10%2B-0e1420)
![No dependencies](https://img.shields.io/badge/dependencies-none-0e1420)
[![MIT licence](https://img.shields.io/badge/licence-MIT-0e1420)](LICENSE)

[**Be the AI for a minute**](https://adityakuranjekar.github.io/halfread/) · [**Test the AI you use**](https://adityakuranjekar.github.io/halfread/test.html) · [**Check your own document**](https://adityakuranjekar.github.io/halfread/own.html) · [**Developer guide**](GUIDE.md)

[![You play the AI: you get one clause, you answer, and then you see the whole contract and the part you were never given.](docs/demo.gif)](https://adityakuranjekar.github.io/halfread/)

</div>

## What goes wrong

An AI often doesn't open your file itself. It asks a small program, a document reader, for the part it wants. If the reader hands back only a piece and gives no warning, the AI answers from that piece as if it were everything.

```mermaid
flowchart LR
    Q["You ask:<br/>can they check our books?"] --> A["The AI asks the reader<br/>for <b>all</b> of the contract"]
    A --> R["The reader finds the letters <b>all</b><br/>inside the word sh<b>all</b>"]
    R -->|"1 clause of 36, no warning"| N["The AI says:<br/>it is not in the contract"]
```

This is a real fault. We found it in IRYS's open-source [Stateful Swarms](https://github.com/dl1683/irys-stateful-swarms): asked for "all" of a public contract, it returned 196 of 14,171 characters. Our fix is [open for review](https://github.com/dl1683/irys-stateful-swarms/pull/60).

## What it looks like

We asked a small AI model whether 10 kinds of clause are in 100 real contracts, picked at random. We asked twice: once with the text the original reader handed over, and once with the text it hands over after our fix. **Every square is one saved answer.**

![Heat map of 10 clauses in 100 contracts. Before the fix the AI missed 116 of 233 clauses that were there. With the fix it missed 47. It also wrongly found 27 of 526 absent clauses before, and 43 after.](docs/charts/clauses.svg)

The fix also has a cost, and you can see it: the AI wrongly "found" a few more clauses that are not there.

Tools that read the whole file do much better. We gave five setups a made-up 250-page contract with 12 facts in it, six times each. In 28 of 30 runs the AI found every fact. In the other two, it said "not in the contract" about a fact that was there.

![Heat map of 30 runs with 12 facts each, placed by page. Two facts are marked as missed, on page 94 and page 11. Both were missed by Codex on low effort.](docs/charts/tools.svg)

Both pictures are drawn from the answers in [evidence](evidence/README.md) by [one script](tools/draw_charts.mjs), so you can redraw them.

## Start here

| You | What to do | What you get |
|---|---|---|
| **are curious** | [Be the AI for a minute](https://adityakuranjekar.github.io/halfread/) | You get what the AI got, answer one question, and then see the whole contract |
| **use an AI to read documents** | [Give it our made-up contract](https://adityakuranjekar.github.io/halfread/test.html) and paste back its answers | A map of which facts it found, and on which pages |
| **were told "it's not in there"** | [Open your PDF, Word or text file](https://adityakuranjekar.github.io/halfread/own.html) and search it | Every place the words appear. The file stays in your browser |
| **build tools that read documents** | Run one command on your reader | A list of requests that got wrong or partial text with no warning |

The web pages need no sign-up and no code.

## Check your own reader

You need Python 3.10 or newer. There is nothing else to install and no API key.

```
pip install git+https://github.com/AdityaKuranjekar/halfread
halfread --init
halfread my_reader.py:read
```

`--init` writes a small working `my_reader.py`. Put a call to your own function in it and run the last command again. This is what the original Swarms reader gets:

```
SILENT  all                      2 of 27 lines, starting at '2.01 Supplier shall deliver the Services'
ok      9.07 Governing Law       exactly what was asked for
...
8 of 11 requests got wrong or partial text with no warning.
```

| Result | What it means |
|---|---|
| **ok** | Everything that was asked for was handed over |
| **told** | It was not, and the reply says so. "Not found" and "characters 1 to 24000 of 89403" are both fine |
| **SILENT** | The text is wrong or cut short, and nothing says so. The command fails, so it can stop a build |

Add `--report result.html` to get a picture of it. Each row is one request, and each mark is a line of the document. Pink lines were left out with no warning.

[![The report for the original Swarms reader. For the request all, 2 of 27 lines came back and 25 are marked as missing.](docs/charts/report.png)](https://adityakuranjekar.github.io/halfread/report-before.html)

See the full report [before](https://adityakuranjekar.github.io/halfread/report-before.html) and [after](https://adityakuranjekar.github.io/halfread/report-after.html) our fix.

The [developer guide](GUIDE.md) covers [your own documents](GUIDE.md#check-with-your-own-document), [GitHub Actions](GUIDE.md#add-it-to-your-build) and [MCP servers](GUIDE.md#check-an-mcp-server).

## What we measured

On [510 public contracts](https://www.atticusprojectai.org/cuad) (CUAD, CC BY 4.0), with no AI involved:

| Request | Wrong or partial, no warning: original | With the fix |
|---|---|---|
| "all" | 228 of 510 | 0 |
| "Section 9.07" style | 7,567 of 8,398 | 0 |
| "ARTICLE IX" style | 458 of 875 | 0 |
| A number that appears more than once, such as 2.1 in an agreement and in its appendix | 523 of 562 | 0 |

<details>
<summary><b>A harder set of contracts, and what we saw in real runs</b></summary>

On 100 merger agreements, a harder set, "all" went from 87 silent faults to 0, but "Section N" requests only from 4,521 of 7,977 (57%) to 419 (5%). Mostly the fix returns a line of the contents page. We had set a mark of 1%, so [this test failed](evidence/README.md#10-a-second-set-of-contracts-merger-agreements-2-of-4-marks-passed).

In the two full Swarms runs we logged, 41 of 45 requests were for "all". We chose both contracts because the fault affects them. We have not seen the "Section 9.07" fault in a real run.

</details>

<details>
<summary><b>Does it change what the AI answers?</b></summary>

**Does it change answers?** This is the first heat map in numbers. On 100 contracts picked at random, we gave a small local model the first 24,000 characters of what "all" returns and asked which of 10 clauses the contract has. We count only clauses that start inside those characters:

| | Original | With the fix |
|---|---|---|
| Clause is there, AI said "not found" | 116 of 233 (50%) | 47 of 233 (20%) |
| Clause is not there, AI said "found" | 27 of 526 (5%) | 43 of 526 (8%) |

This is the fix as it stands in pull request #60; the saved answers are in `evidence/r_results.json`. The first version of the fix gave almost the same result (`python evidence/score.py`).

</details>

<details>
<summary><b>What happens when the AI may say &quot;cannot tell&quot;?</b></summary>

We showed the same model parts of 62 contracts, and asked about clauses that were not in those parts:

| Allowed answers | Wrongly said "no" |
|---|---|
| yes, no | 281 of 299 (94%) |
| yes, no, cannot tell | 17 of 299 (6%) |

It is not free: with a whole contract in front of it, the AI gave a correct "no" for 60% of absent clauses instead of 94%. Telling it how much of the contract it had been given did not help. [Marks, failures and limits](evidence/README.md#6-letting-the-ai-say-cannot-tell-2-of-3-marks-passed).

</details>

### What we saw in AI tools

**Long chats can lose the contract.** We pasted one into a chat with a local model (Ollama, context 8192), added some notes, then asked. In 6 of 6 chats it had been dropped with no warning, and the model said "not in the contract". This is a known design choice in Ollama; `"truncate": false` turns it into an error. [Details](evidence/README.md#13-a-contract-pasted-earlier-in-a-chat-ollama-dropped-it-without-a-word).

In one of the two Codex misses, Codex searched the file for "price increase". The contract says "raise its prices". It was allowed to answer "cannot tell", and did not. Six contracts are too few to rank tools. Every answer is saved: [Codex and Antigravity](evidence/README.md#11-two-ai-tools-on-250-page-contracts), [Claude Code and a local model](evidence/README.md#12-a-local-model-through-ollama-and-claude-code).

A miss can mean the AI was never shown that page, or that it was shown it and overlooked it. This test cannot tell which.


## What we can't claim

- **We have not shown that full Swarms reports get better.** We tried an earlier version of the fix on two contracts, with four pass marks written down first. It met two of them, and most long quotes in the reports were still invented. [Details](evidence/README.md#3-full-swarms-runs-with-gemini-failed).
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

## About

halfread was built for the IRYS Prove & Build challenge. The [history](HISTORY.md) lists what we tried and when. Tests run on Windows, macOS and Linux, and the [developer guide](GUIDE.md#develop) says how to run them yourself.

The licence is MIT. Third-party work is listed in [CREDITS.md](CREDITS.md).
