# How this was built

Before this repo was made public on 24 December 2026, the work lived in a private folder. The first commits hold finished files, so this page gives the real order. Times are in IST, from file and commit dates in that folder.

| When | What we did | What happened |
|---|---|---|
| 23 Dec, afternoon | Read the Swarms code. Built a first idea, a page called Unquoted | Set aside for a problem we could measure |
| 24 Dec, 01:00 | "Receipt": compare a file with everything an AI was sent. Also a check with codes planted in a file | Receipt passed after one fix. The planted codes gave too many false alarms (12%, limit 5%), so we dropped them |
| 24 Dec, 02:40 | Studied full Swarms runs on one contract | Sending all the text did not fix the final answer |
| 24 Dec, 03:10 | Tested whether "not found" outvotes "found", on 10 new contracts | Failed. Dropped |
| 24 Dec, 04:10 | Asked why workers saw so little text | Found the cause: "all" matched "shall". Wrote the first fix |
| 24 Dec, 15:00 | Split the fix into two patches and removed a risky part. Tested every section of 510 contracts, then 100 random contracts | Both passed |
| 24 Dec, 15:20 | Built the before and after page | The page matches the Python code |
| 24 Dec, 15:46 | Finished the full runs with Gemini | Failed 2 of 4 marks |
| 24 Dec, 16:25 | Ran 15 other reading tools | None had this exact fault |
| 24 Dec, evening | Wrote the `halfread` command and made the repo public | |
| 24 Dec, later | Fed broken readers to `halfread` | It passed some of them. Fixed, with a test for each |
| 25 Dec, 01:30 | Added random tests, and a way to check MCP servers | The random tests found four more wrong verdicts. Fixed |
| 25 Dec, 02:01 | The Swarms maintainer reproduced the fault and asked about a repeated Section 2.1 | Our fix got it wrong. Rewrote it |
| 25 Dec | Opened [pull request #60](https://github.com/dl1683/irys-stateful-swarms/pull/60) | Waiting for review |
| 25 Dec, later | Added a repeated section number to `halfread` | It fails the original Swarms lookup and our own first fix. It passes the rewritten one |
| 25 Dec, later | Tested one line that tells the AI how much it was given | Failed. Not added to `halfread` |
| 25 Dec, later | Tested letting the AI answer "cannot tell" | Wrong "no" fell from 94% to 6%, and right "no" on whole contracts fell too |
| 26 Dec | Forgot `--path` while testing `halfread`, and a crashing reader passed | Fixed, with tests. Fixed footers that mention errors no longer count as warnings |
| 26 Dec | Asked the small model again with the fix in pull request #60 | Same result as the first version |
| 26 Dec | Tried 100 merger agreements | Failed 2 of 4 marks. Contents pages still fool our fix |
| 26 Dec | Made a test anyone can give to their own AI, and ran it 18 times with two tools | 16 perfect runs, 2 wrong "not in the contract" |
| 26 Dec | Ran the no-code test on Claude Code, and on a local model through Ollama | Claude Code found everything. We expected Ollama to cut long contracts silently. It did not: it refused them with an error |
| 26 Dec | Added a test for your own document, and Word files | |
| 27 Dec | Tried the other ways of using Ollama | Single messages are refused with an error. In a longer chat, the contract was dropped silently, 6 of 6 times. Others had reported this before us |
| 31 Dec | IRYS merged [pull request #60](https://github.com/dl1683/irys-stateful-swarms/pull/60) into Stateful Swarms | Final reports are still not shown to be better |

Results are in [evidence](evidence/README.md). Later changes are in the commit log.

## 0.6.0

- Every page now has the same top bar, with settings for a light or dark theme and for the document search.
- The home page opens with the contract's 36 sections as a wall of pages. Phones show a simpler version.
- Added "Show me how": three short steps on the home, test and document pages. It never opens by itself.
- Added "Try a sample" to the document page, with a made-up contract.
- The Chrome extension has its own small download, and a right-click item that opens the words you selected in the document search. It hasn't been tested on the live ChatGPT, Claude and Gemini sites.
- Added short questions and answers to the home page.

## 0.5.0

- Added an MCP server, `halfread --serve`. It searches a document for your words and related words, and says what it tried and couldn't read. It opens only files inside the folder you choose.
- Added an AI skill that asks an AI to search again in other words before it says "not found".
- Added a Chrome extension with a "Check this" button. It was tested on a local copy of a chat page, not on the live ChatGPT, Claude and Gemini sites.
- Added connectors for LangChain and LlamaIndex. Both examples ran with langchain-core 1.9.8 and llama-index-core 0.14.26.
- The document search also tries related words, with settings to turn this off. The test page sorts mistakes by harm and shows where a fact got lost.
- Added pages for results and tools.

## 0.4.0

- Fixed three false passes. The checker keeps standalone amounts, rates and dates, rejects matches inside longer numbers or words, and counts repeated lines. Sections with identical bodies need their own headings.
- Added `--report FILE.html`. The offline map shows what each request returned and lists up to 30 missing lines. The Swarms examples still had [8 of 11 silent failures before the fix](docs/report-before.html) and [0 of 11 after it](docs/report-after.html).
- All 92 Python tests passed. The checker passed 40,000 fuzz cases across seeds 1 to 10 and stayed within the two-second speed limit. All 73 page tests passed on a rerun. The 2 MB search test sometimes exceeded its 1.5-second limit.
- Added `halfread --init`, help for reader errors and SILENT results, and a results table in the GitHub Actions summary. Fixed the wording for one skipped heading.
- The checker recognises common page breaks inside lines, explains ignored warnings and checks whether a position label refers to the requested section. It also recognises "no matching section" and `"complete": false`. The hanging server test allows more time for startup.
- Added a contract question to the home page and kept the earlier demo at `classic.html`. The question works while the page loads. Updated the phone layout, README, evidence and advice after a miss.
- Added local document search, reading marks and Word support. The answer checker accepts tables pasted with tabs and amounts written with k.
- Planned full Swarms runs and tested more contents entries and wrapped references against pull request #60. Recorded more tool runs, including Claude Code and Ollama. Ollama refused an oversized message but silently dropped the earlier contract in all six longer chats.
