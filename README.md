<div align="center">

<h1>halfread</h1>

### Your AI says "not found". Did it really look?

halfread shows you what your AI missed in a document, and makes it look again.

[![tests](https://github.com/AdityaKuranjekar/halfread/actions/workflows/test.yml/badge.svg)](https://github.com/AdityaKuranjekar/halfread/actions/workflows/test.yml)
![Python 3.10 or newer](https://img.shields.io/badge/python-3.10%2B-0e1420)
![No dependencies](https://img.shields.io/badge/dependencies-none-0e1420)
[![MIT licence](https://img.shields.io/badge/licence-MIT-0e1420)](LICENSE)
[![Fix merged into Stateful Swarms](https://img.shields.io/badge/fix_merged-Stateful_Swarms_%2360-c01455)](https://github.com/dl1683/irys-stateful-swarms/pull/60)

[**Try it**](https://adityakuranjekar.github.io/halfread/) · [**Test your AI**](https://adityakuranjekar.github.io/halfread/test.html) · [**Check a document**](https://adityakuranjekar.github.io/halfread/own.html) · [**Add it to your AI**](https://adityakuranjekar.github.io/halfread/tools.html) · [**Results**](https://adityakuranjekar.github.io/halfread/results.html)

[![You play the AI: you get one clause, you answer, and then you see the whole contract and the part you were never given.](docs/demo.gif)](https://adityakuranjekar.github.io/halfread/)

</div>

## Why it happens

The answer can get lost in three places. Your AI may just say "not found".

```mermaid
flowchart LR
    P["The page"] --> T["Text the AI<br/>was given"] --> S["Words it<br/>searched"] --> A["not found"]
    T -.- T1["The page was<br/>never handed over"]
    S -.- S1["It searched <b>exclusive</b><br/>The page says <b>nowhere else</b>"]
    A -.- A1["It didn't say<br/>what it checked"]
```

We've seen this happen:

- We asked the document reader in IRYS's [Stateful Swarms](https://github.com/dl1683/irys-stateful-swarms) for "all" of a public contract. It found "all" inside "sh**all**" and returned **196 of 14,171 characters** without warning. [Our fix is merged.](#the-fix-for-stateful-swarms)
- Codex, on low effort, searched for "exclusive" and "only supplier". The contract said "nowhere else". It answered "not in the contract". [See the evidence.](evidence/README.md#11-two-ai-tools-on-250-page-contracts)

## Pick your tool

| You want to... | Use | Setup |
|---|---|---|
| Test the AI you use | [15 questions on a made-up contract](https://adityakuranjekar.github.io/halfread/test.html) | None |
| Find what your AI said was missing | [Search your PDF, Word or text file](https://adityakuranjekar.github.io/halfread/own.html). It stays in your browser. | None |
| Get a "Check this" button in ChatGPT, Claude or Gemini | [Chrome extension](#chrome-extension) | 1 minute |
| Make your AI look again by itself | [AI skill](#ai-skill) or [MCP server](#mcp-server) | 1 command |
| Test a retriever or document reader you built | [Command line](#check-your-own-reader), [LangChain, LlamaIndex](#langchain-and-llamaindex) | 3 commands |
| Stop a build when text goes missing | [GitHub Action](GUIDE.md#add-it-to-your-build) | 1 step |

## Add it to your AI

### AI skill

Before your AI says "not found", it searches again in other words and tells you what it checked.

```sh
git clone https://github.com/AdityaKuranjekar/halfread
mkdir -p ~/.claude/skills
cp -r halfread/skills/halfread ~/.claude/skills/
```

### MCP server

Gives any MCP app two tools: `check_not_found` and `read_lines`. Ask for "exclusive" and it also tries "nowhere else", "sole" and "anyone but".

```sh
pip install "halfread[pdf] @ git+https://github.com/AdityaKuranjekar/halfread"
claude mcp add halfread -- halfread --serve --root .
```

It reads text, Markdown, Word and PDF files, and only inside the folder you choose. Without `[pdf]`, there's nothing extra to install.

### Chrome extension

Adds "Check this" beside replies such as "not found" in ChatGPT, Claude and Gemini. It never sends a message for you. You can also select text on any page, right-click, and choose **Check with halfread**.

1. [Download the extension](https://adityakuranjekar.github.io/halfread/halfread-extension.zip) and unzip it.
2. Open `chrome://extensions` and turn on Developer mode.
3. Choose **Load unpacked** and pick the `halfread-extension` folder.

It isn't in the Chrome Web Store yet. [What it can read](extension/README.md)

> A match is a place to check. "No match" never proves something isn't there.

## Check your own reader

You need Python 3.10 or newer. There are no extra packages or API keys.

Try the sample reader first.

```sh
pip install git+https://github.com/AdityaKuranjekar/halfread
halfread --init
halfread my_reader.py:read
```

Edit `my_reader.py` to call your own reader. Run the last command again.

Here's how the original Swarms reader did.

```text
SILENT  all                      2 of 27 lines, starting at '2.01 Supplier shall deliver the Services'
ok      9.07 Governing Law       exactly what was asked for
...
8 of 11 requests got wrong or partial text with no warning.
```

| Result | What it means |
|---|---|
| **ok** | The reader returned everything requested. Extra text is allowed. |
| **told** | The reader couldn't give you everything and said so. "Not found" and "characters 1 to 24000 of 89403" both count. |
| **SILENT** | The reader returned wrong or incomplete text without warning. The command fails, so it can stop a build. |

Add `--report result.html` to see which lines went missing. Each row is one request. Pink marks show what was left out without warning.

[![The report for the original Swarms reader. For the request all, 2 of 27 lines came back and 25 are marked as missing.](docs/charts/report.png)](https://adityakuranjekar.github.io/halfread/report-before.html)

Compare the reports [before](https://adityakuranjekar.github.io/halfread/report-before.html) and [after](https://adityakuranjekar.github.io/halfread/report-after.html) our fix.

[Developer guide](GUIDE.md) · [Your own documents](GUIDE.md#check-with-your-own-document) · [GitHub Actions](GUIDE.md#add-it-to-your-build) · [MCP servers](GUIDE.md#check-an-mcp-server)

### LangChain and LlamaIndex

Wrap the retriever you already have.

```python
from halfread.connect import langchain  # or llama_index

read = langchain(make_retriever)  # make_retriever(text) returns your retriever
```

```sh
halfread my_reader.py:read
```

A retriever that returns only its best few chunks will usually show `SILENT` for "all". That's the point: your AI should know it got only part. [See both examples.](examples)

## What we measured

[See the results page](https://adityakuranjekar.github.io/halfread/results.html) for every AI tool we tried.

<details>
<summary><b>How often did Swarms leave text out without warning?</b></summary>

We tested the reader on 510 public contracts from [CUAD](https://www.atticusprojectai.org/cuad). No AI was involved. We counted replies that gave us wrong or incomplete text without warning.

| What we asked for | Original | With our fix |
|---|---|---|
| "all" | 228 of 510 | 0 |
| A section, such as "Section 9.07" | 7,567 of 8,398 | 0 |
| An article, such as "ARTICLE IX" | 458 of 875 | 0 |
| A number that appears more than once, such as 2.1 in both the agreement and its appendix | 523 of 562 | 0 |
| A full heading, such as "9.07 Governing Law" | 0 of 11,701 | 1 |

**Merger agreements were harder.** On 100 agreements, asking for "all" went wrong without warning 87 times before the fix and 0 times after.

For numbered sections, we also looked for headings the reader's own list missed. The number of wrong or incomplete replies without warning fell from 4,521 of 7,977 (57%) to 419 (about 5%). Most of the time, the reader returned a line from the contents page. Sometimes it cut a section short.

We had set a limit of 1%. [This test failed.](evidence/README.md#10-a-second-set-of-contracts-merger-agreements-2-of-4-marks-passed)

In two full Swarms runs, 41 of 45 requests were for "all". We chose both contracts because the fault affects them. We haven't seen the "Section 9.07" fault in a real run.

</details>

We asked a small AI about 10 kinds of clause in 100 contracts. With our fix, it missed fewer clauses. It also said "found" more often when a clause was absent.

![Heat map of 10 clauses in 100 contracts. Before the fix the AI missed 116 of 233 clauses that were there. With the fix it missed 47. It also wrongly found 27 of 526 absent clauses before, and 43 after.](docs/charts/clauses.svg)

<details>
<summary><b>How we counted the answers</b></summary>

We picked the contracts at random. We gave the same local model the same questions, changing only the text the reader returned for "all".

The model got at most the first 24,000 characters of each reply. We left out clauses that start beyond that point in the contract. Each coloured square represents a saved answer.

| What happened | Original | With our fix |
|---|---|---|
| The clause was there. The AI said "not found". | 116 of 233 (50%) | 47 of 233 (20%) |
| The clause was absent. The AI said "found". | 27 of 526 (5%) | 43 of 526 (8%) |

These results use the version in pull request #60. The answers are in `evidence/r_results.json`. The first version of the fix gave similar results. Run `python evidence/score.py` to check those.

We tested one small model and got one answer per question for each version. In a full Swarms run, another worker might find a clause the first one missed.

</details>

In **28 of 30 runs**, AI tools found all 12 facts in a made-up 250-page contract.

![Heat map of 30 runs with 12 facts each, placed by page. Two facts are marked as missed, on page 94 and page 11. Both were missed by Codex on low effort.](docs/charts/tools.svg)

<details>
<summary><b>What happened in the other two runs?</b></summary>

We tried five setups on six contracts each. Both misses came from Codex on low effort. It answered "not in the contract" both times, even though it could say "cannot tell".

- On page 94, the contract says "raise its prices". Codex searched for "price increase".
- On page 11, the contract says "nowhere else". Codex searched for "exclusive" and "only supplier".

Six contracts are too few to rank tools. We put the facts in the contracts ourselves. Real contracts may be easier or harder.

See every answer from [Codex and Antigravity](evidence/README.md#11-two-ai-tools-on-250-page-contracts) and [Claude Code and a local model](evidence/README.md#12-a-local-model-through-ollama-and-claude-code).

</details>

<details>
<summary><b>What changed when the AI could say "cannot tell"?</b></summary>

We gave the same small model parts of 62 contracts. We asked about clauses that were in the contracts but missing from the parts it got.

| Allowed answers | How often the AI wrongly said "no" |
|---|---|
| Yes or no | 281 of 299 (94%) |
| Yes, no or cannot tell | 17 of 299 (6%) |

There was a cost. When the model got the whole contract and a clause really was absent, correct "no" answers fell from 94% to 60%.

Telling the model how much of the contract it got made little difference on its own. We tried one model and one wording. We haven't tried this inside Swarms.

[See the results and the test that failed.](evidence/README.md#6-letting-the-ai-say-cannot-tell-2-of-3-marks-passed)

</details>

<details>
<summary><b>What happened when a chat ran out of room?</b></summary>

We pasted a contract into a chat with a local model, added meeting notes and then asked questions.

With Ollama's context set to 8192, the contract disappeared without warning in 6 of 6 chats. The model answered "not in the contract". With room for 16384 tokens, it found all 72 facts and made up one answer.

Ollama drops older messages by design. Setting `"truncate": false` makes it return an error instead.

We tested one version of Ollama, one model and one way of arranging the chat. We didn't test hosted chat products.

[See the requests and replies.](evidence/README.md#13-a-contract-pasted-earlier-in-a-chat-ollama-dropped-it-without-a-word)

</details>

[All tests and saved answers](evidence/README.md) · [Redraw both charts](tools/draw_charts.mjs)

## What we can't claim

A missed answer can't tell us whether the AI got that page and overlooked it or never got it.

**We haven't shown that our fix improves final Swarms reports.**

<details>
<summary><b>What failed, and what halfread can miss</b></summary>

**Full reports.** We tried an earlier version of the fix on two contracts. We set four pass marks before the runs. It met two. Most long quotes in the reports were still invented. [See the full test.](evidence/README.md#3-full-swarms-runs-with-gemini-failed)

**Other readers.** We picked 15 other open-source tools by hand. None matched "all" inside "shall". Ten warned us or returned an error. Four gave us wrong or incomplete text without warning for other reasons. The test didn't apply to the last one. We can't say how common these faults are.

**Understanding.** halfread checks what the reader handed over. It can't tell what the AI understood.

**Order.** If every line comes back shuffled, halfread says `ok`.

**Warnings.** halfread looks for phrases such as "not found". It explains when it ignores a warning that also appears on complete replies.

A label such as "page 1 of 3" can explain a partial reply to `all`. For a section request, a position alone counts only if the reply includes a line from that section. Unusual page markers can still break up a line and make it look incomplete.

</details>

## The fix for Stateful Swarms

[Pull request #60](https://github.com/dl1683/irys-stateful-swarms/pull/60) was merged into Stateful Swarms on 31 December 2026.

<details>
<summary><b>What the two patches change</b></summary>

Both [patches](patches) are for commit `df49048`.

1. `1-section-lookup.patch` changes how Swarms finds a section. In most cases it returns the section or says it couldn't find it. On merger agreements, about 5% of numbered section requests still got wrong or incomplete text without warning.
2. `2-first-pass-reads-everything.patch` makes the first pass send all the text instead of about half. It takes 29% more calls. We haven't submitted this patch.

An agreement and its appendix can both have a Section 2.1. Our first version returned only the longer one without saying so. The current patch returns both and says where each one is.

Swarms' own tests still pass. There were 573 passing tests before and 635 with both patches, including 62 new tests. [See the test output.](evidence/output/swarms_tests.txt)

</details>

## Credits

We built halfread for the IRYS Prove & Build challenge. The demo contract comes from [CUAD](https://www.atticusprojectai.org/cuad), The Atticus Project, CC BY 4.0.

Tests run on Windows, macOS and Linux.

[MIT licence](LICENSE) · [Third-party credits](CREDITS.md) · [Project history](HISTORY.md) · [Run the tests](GUIDE.md#develop)
