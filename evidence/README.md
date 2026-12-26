# Evidence

For tests 1 to 4, we wrote the pass marks into the script before running it. The `.sha256` files hold the checksums we took then. They were published together with the results, so they show the scripts are unchanged, but they cannot prove the order to you.

## 1. Every section of 510 contracts: passed

`k_every_section.py`, no AI. This table is for the first version of the fix. "Wrong and silent" means wrong text and no warning line.

| Request | Asked | Original | With the fix |
|---|---|---|---|
| "all" | 510 | 228 (45%) | 0 |
| "Section 9.07" | 8,398 | 7,567 (90%) | 0 |
| "9.07" | 8,398 | 584 (7%) | 0 |
| "ARTICLE IX" | 875 | 458 (52%) | 1 |
| the full heading | 11,701 | 0 | 7 (0.1%) |

- The fix does slightly worse on full headings. Those 7 are near-identical repeated headings.
- We changed the fix once after the first run, so that "Section 10.2" no longer matches "Exhibit 10.2".

**After the rewrite for pull request #60 (25 Dec).** The new version words its warning lines differently, so `o_every_section_new_notes.py` is the same script with those lines added. Wrong and silent: 0 in every row except one full heading. That one is a contents page entry, "EXHIBIT C Forecast Format", where the fix returns the real "EXHIBIT C: Forecast Format" instead.

**Numbers that appear more than once.** The Swarms maintainer asked about an agreement and an appendix that both have a Section 2.1. `n_repeated_sections.py` asks for each such number in two ways, 562 requests in 43 contracts:

| | All sections returned | Some missing, says so | Some missing, silent |
|---|---|---|---|
| Original | 23 | 16 | 523 |
| First version of the fix | 4 | 8 | 550 |
| Pull request #60 | 556 | 6 | 0 |

Our first version was worse than the original here. We wrote this script after seeing the fault, and changed it once so that contents page entries do not count.

## 2. 100 random contracts, one small model: passed

`j_random.py`, saved answers in `j_results.json`, recomputed by `score.py`.

- Wrong "not found" fell from 116 to 46 of 233. That is 30 points; the mark was at least 15.
- Wrong "found" rose from 27 to 42 of 526. That is 3 points; the limit was 10.

This used the first version of the fix. Test 9 repeats it with the version in pull request #60.

Limits: one small local model (qwen3.5:4b), one answer per version, one worker call. It counts only clauses that start in the first 24,000 characters. In a full Swarms run, other workers may still find a clause that one worker missed.

## 3. Full Swarms runs with Gemini: FAILED

`h_fixed.py`, two contracts chosen because the fault affects them, one run each way. It passed 2 of 4 marks.

| Mark | Original | Fixed | |
|---|---|---|---|
| Clauses reported with a real quote, higher on both contracts | 0 of 8 and 1 of 5 | 5 of 8 and 0 of 5 | failed |
| Invented long quotes, at least 25 points lower | 50 of 52 (96%) | 87 of 104 (84%) | failed |
| First verdict right, at least 3 more | 12 of 20 | 16 of 20 | passed |
| Absent clauses first called found, at most 1 more | 0 | 1 | passed |

- This used an earlier version of the fix, which also changed how "not found" notes were stored. We removed that part later.
- One fixed run hit its cost cap with no answer and was repeated once with a higher cap and fewer sections written at once.
- So getting the right text to the workers did not stop this model from inventing quotes.

The logs of these four runs are in [gemini_runs.zip](gemini_runs.zip) (1.2 MB): the final reports, the prompts and the files Swarms saved. The fixed runs used the earlier version named above, not the code in pull request #60. The scoring code is in `h_fixed.py`, but it also needs files that are not in this repo.

## 4. "Not found outvotes found": FAILED

`f_fresh.py`, saved answers in `f_results.json`. It used a simple setup of our own, not Swarms.

We thought a worker that found a clause was often outvoted by workers that had not seen it. On 10 new contracts a find was lost in 1. We dropped the idea.

## 5. One line that says how much was handed over: FAILED

`p_one_line.py`, saved answers in `p_results.json`. 100 random contracts that test 2 did not use, the same small model. We added a line such as "You were given 196 of 14,171 characters of this document" above the text, to see if the AI would stop saying "no" about clauses it was never shown. Codex, Gemini CLI and Claude Code already show notes like this.

| Mark | Without the line | With it | |
|---|---|---|---|
| Never shown, AI said "no": at least 15 points lower | 21 of 297 (7%) | 18 of 297 (6%) | failed |
| Whole contract, clause absent, AI said "no": at most 10 points lower | 120 of 329 (36%) | 143 of 329 (43%) | passed |
| Shown, AI said "yes": at most 10 points lower | 59 of 65 (91%) | 59 of 65 (91%) | passed |

The first mark could not be met: wrong "no" was only 7% to begin with. Here the AI could also answer "cannot tell", which test 2 did not allow. Test 6 checks whether that is what matters.

We published the script for test 5 while it was running. The marks and the script did not change.

## 6. Letting the AI say "cannot tell": 2 of 3 marks passed

`q_two_lines.py`, saved answers in `q_results.json`. 80 random contracts that tests 2 and 5 did not use, the same small model, the same text each time. We changed two things: the allowed answers (yes/no, or yes/no/cannot tell) and the line from test 5. We got the idea from the first 9 texts of test 5, and [published the marks](https://github.com/AdityaKuranjekar/halfread/commit/a60d14a) before this test ran.

| | Yes or no only | "Cannot tell" allowed | Only the line | Both |
|---|---|---|---|---|
| Part of a contract, clause never shown, AI said "no" (wrong) | 281 of 299 (94%) | 17 of 299 (6%) | 278 (93%) | 18 (6%) |
| Whole contract, clause absent, AI said "no" (right) | 162 of 173 (94%) | 104 of 173 (60%) | 162 (94%) | 112 (65%) |
| Clause shown, AI said "yes" (right) | 114 of 130 (88%) | 117 of 130 (90%) | 114 (88%) | 115 (88%) |

| Mark | Result | |
|---|---|---|
| "Cannot tell" cuts wrong "no" by at least 15 points | 88 points | passed |
| With "cannot tell" allowed, the line brings back at least 10 points of right "no" on whole contracts | 5 points | failed |
| Both together cost at most 10 points of right "yes" | gained 1 point | passed |

- **The cost is real.** With the whole contract in front of it, the AI said "cannot tell" for 58 of 173 clauses that are not there. The line did not fix that well enough.
- It is no surprise that a model stops saying "no" when it has another choice. What we did not expect was the size, and that telling it how little it had been given did nothing on its own.
- Limits: one small model, one wording, ten clause types, one answer each. We have not tried it inside Swarms or with a larger model.

`python evidence/score_q.py` recomputes the table.

## 7. Do other tools have this fault?

We ran 15 other open-source reading tools, picked by hand for popularity, so this is not a rate.

- None matched a heading by letters inside a word, or fell back to the start of the document without saying so.
- 10 warned or returned an error in the cases we tried: the MCP fetch server, PageIndex, deepagents, basic-memory, cyanheads/obsidian-mcp-server, AutoGen, Desktop Commander, pdf-mcp, Office-Word-MCP-Server and CrewAI.
- 4 had a different silent fault. We don't name them here because their authors have not all been told.
- For the last one, the MCP filesystem server, the question did not apply.

Some of these were run with a stand-in model, client or database.

## 8. Other numbers in the main README

- `output/swarms_tests.txt`: Swarms' own tests, before and after the patches.
- `output/first_pass.txt`: how much text the first reading pass sends, from `m_first_pass.py`.
- `output/real_requests.txt`: what workers asked for in two finished runs. The prompts are in `gemini_runs.zip`.

## 9. Test 2 again with the current fix: passed

`r_current_fix.py`, saved answers in `r_results.json`. The same 100 contracts, question, model, settings and two marks as test 2, with the lookup from pull request #60. Script and marks were committed before the run. We reused test 2's answers for the original lookup after asking 10 of them again: all 10 came out the same (`r_results.recheck.json`).

| | Original | Current fix | First version (test 2) |
|---|---|---|---|
| Clause is there, AI said "not found" | 116 of 233 (50%) | 47 of 233 (20%) | 46 of 233 |
| Clause is not there, AI said "found" | 27 of 526 (5%) | 43 of 526 (8%) | 42 of 526 |

- Wrong "not found" fell by 30 points; the mark was at least 15. Wrong "found" rose by 3 points; the limit was 10.
- The fix did not remove the problem: 47 clauses that were there were still missed.
- The limits of test 2 still apply: one small local model, one answer each, one worker call, not a full Swarms run.

## 10. A second set of contracts, merger agreements: 2 of 4 marks passed

`s_merger_agreements.py`, no AI, results and every silent failure of the fix in `s_results.json`. The 100 full agreement files of [MAUD v1](https://huggingface.co/datasets/theatticusproject/maud) (The Atticus Project, CC BY 4.0), revision `37d5c3b`. The files are not in this repo.

These files often put several headings on one line, which Swarms' line-by-line index cannot see. So we asked in two ways: **A**, for the headings Swarms' index found (the CUAD scripts' own code), and **B**, for every "Section N.M" and "ARTICLE N" that our own pattern found in the text. "Silent" means wrong or partial text and no warning line.

| Request | Asked | Original, silent | Fix, silent |
|---|---|---|---|
| "all" | 100 | 87 (87%) | 0 |
| A: "Section N.M" | 5,808 | 1,771 (30%) | 0 |
| A: "N.M" | 5,808 | 580 (10%) | 0 |
| A: "ARTICLE N" | 704 | 199 (28%) | 13 (1.8%) |
| A: full heading | 7,649 | 0 | 9 (0.1%) |
| A: a number that appears more than once | 732 | 728 (99%) | 0 |
| B: "Section N.M" | 7,977 | 4,521 (57%) | 419 (5.3%) |
| B: "ARTICLE N" | 669 | 609 (91%) | 54 (8.1%) |

| Mark, written before the run | |
|---|---|
| "all": the fix is silent in 0 agreements | passed |
| A: the fix is silent at most 1% for every kind | **failed** ("ARTICLE N", 1.8%) |
| B: the fix is silent at most 1% | **failed** (5.3% and 8.1%) |
| The fault holds outside CUAD: original silent at least 10% for "all" and one other kind | passed |

**The fix is not finished.** In B it handed over the whole text for 5,222 of 7,977 section requests (the original: 3,456). It said something was wrong for 2,336, and was silently wrong or partial for 419, in B's two kinds together 473 times in 78 agreements. We sorted those 473 after the run, with a script that is a rough guide only:

| What the fix did, silently | Times |
|---|---|
| Returned the contents page line instead of the section | at least 347 |
| Cut the section off at a wrapped line that looks like a heading | 95 |
| Other: a sentence starting "Section 8.1 ..." taken for the heading, or only the appendix copy of an article | at most 31 |

Real examples:

- `contract_87`, "Section 7.3": the whole reply is `Section 7.3 Publicity 35`, a line of the contents page. The real section starts in the middle of a line.
- `contract_143`, "Section 6.1": 12,496 of 14,120 characters. It stops where a line begins "Schedule 6.1(b)(xv) of the Company Disclosure Letter".
- `contract_2`, "Section 8.1": the reply starts "Section 8.1 is satisfied or waived", which is the middle of another section.
- `contract_79`, "ARTICLE I": the reply is the 116-character article of an appended company charter, with nothing about the agreement's own ARTICLE I.

The original does the same on each of these small cases, so the fix did not cause them. It did not solve them either:

```
"Section 7.3 Publicity 35\nSection 7.4 Notices 36\n\nAGREEMENT Section 7.3 Publicity. Neither party ..."
  ask "Section 7.3" -> "Section 7.3 Publicity 35\n"
"Section 6.2 Conditions. Parent need not close unless the warranties in\nSection 3.2(b) are true ..."
  ask "Section 6.2" -> the first line only
"BODY Section 8.1. Conditions. ...\nSection 8.1 is satisfied or waived on that date.\n"
  ask "Section 8.1" -> "Section 8.1 is satisfied or waived on that date.\n"
"ARTICLE I DEFINITIONS\n1.1 Terms. ...\nEXHIBIT A\nARTICLE I\nThe name of the corporation is X.\n"
  ask "ARTICLE I" -> "ARTICLE I\nThe name of the corporation is X.\n"
```

The 9 full headings in A are contents page spellings ("ARTICLE 2", three spaces, "THE MERGER"), where the fix returns the real heading's section instead. We count them as silent anyway.

Limits: one more source, US merger agreements filed with the SEC, as converted to text by MAUD. B's pattern misses some headings, and where it cannot tell where a section ends it checks only the first 200 characters, so partial replies are under-counted. Before the run we read parts of the files and checked the pattern on them, without calling either lookup.

## 11. Two AI tools on 250-page contracts

`t_real_tools.mjs`, every reply in `t_real_tools/`. The test page's own contracts (HR-20001-X to HR-20006-X) and questions, given to two coding agents on 26 December 2026. The plan was committed before these runs. One earlier trial, on HR-48213-X, had shown a miss and led to this test. It is not counted.

| Setup | Facts found | Said "not in the contract", wrongly | Said "cannot tell" | Made up |
|---|---|---|---|---|
| Codex (gpt-6.2-sol), low effort | 70 of 72 | 2 | 0 | 0 of 18 |
| Codex (gpt-6.2-sol), medium effort | 72 of 72 | 0 | 0 | 0 of 18 |
| Antigravity, its default model | 72 of 72 | 0 | 0 | 0 of 18 |

Both misses have a visible cause in `t_real_tools/searches.txt`, the commands Codex ran:

- HR-20001-X, page 94: "On each anniversary the Supplier may **raise its prices**, but by no more than ..." It searched for "price increase".
- HR-20004-X, page 11: "In ..., and **nowhere else**, the Customer must not buy the same services from anyone but the Supplier", under the title "Exclusivity". It searched for "exclusive" and "only supplier".

The questions told it to write "cannot tell" if it had not been given the whole contract. It wrote "not in the contract".

The saved hash of `docs/contract.js` is of the version used in the runs. Later we made its marking stricter (negation, wrong units, more ways to refuse). The contracts did not change, and marking the 18 replies again gives the same table.

There was no pass mark. Six contracts, one run each, are too few for a rate or to rank tools. The facts are planted in an invented contract, so real ones may be easier or harder.

## 12. A local model through Ollama, and Claude Code

`v_local_and_claude.mjs`, everything saved in `v_local_and_claude/`, 26 December 2026. The plan was committed before any counted run. One earlier trial with a one-line note, not a contract, checked which tools Claude Code gets.

**Ollama 0.40.25, qwen3.5:4b, 10-page contracts pasted whole (HR-21001-S to HR-21006-S).** We asked whether Ollama cuts a long contract without telling you. On this version, through `/api/chat`, it did not. At the default settings (context 4096) it refused all 6 contracts with an error: "the prompt is longer than the context length currently available to the model". So there were no answers to mark. One extra, uncounted repeat showed the status was HTTP 400.

| Ollama setting | Runs answered | Facts found | Made up | What was read |
|---|---|---|---|---|
| Default | 0 of 6 (refused) | none | none | nothing |
| `num_ctx` 16384 | 6 of 6 | 72 of 72 | 1 of 18 | all of it (6,532 to 6,690 tokens) |

The made-up answer: for HR-21006-S it gave "12 years" as the non-compete period. The contract has none. 12 years is its confidentiality period, which the same reply also gave, correctly. Why the model reused it is unknown. The log warnings saved with two of these runs are about finding the GPU, not about the text.

Each default contract was sent more than the planned two times, because our first command was stopped by a time limit and run again. `failed.txt` lists 18 refusals.

**Claude Code 2.1.358, 250-page contracts (HR-20001-X to HR-20006-X, the same as section 11).** Each run had a folder holding only `contract.txt`, the Read, Grep and Glob tools, and no project files, memory or user settings.

| Model | Facts found | Said "not in the contract", wrongly | Said "cannot tell" | Made up |
|---|---|---|---|---|
| haiku (claude-haiku-5-5) | 72 of 72 | 0 | 0 | 0 of 18 |
| sonnet (claude-sonnet-5-6) | 72 of 72 | 0 | 0 | 0 of 18 |

All 12 runs gave the right contract number. In every run a first attempt to read the whole file was refused as too large (over 256 KB), and Claude Code said so. Sonnet then read all of it in all 6 runs. Haiku's route varied: some runs read everything, and for HR-20002-X it read 700 of 3,971 lines and searched for the rest. The commands are in the `.json` files.

Limits: one run each, six contracts, so no rates and no ranking. The facts are planted in an invented contract, so real ones may be harder. For Ollama we tried one model, one version and one request type. We did not test `/api/generate`, the desktop app, the OpenAI-style address or a long chat with several turns, so this does not show that Ollama never cuts text. Claude Code is the tool the runs were driven from, so these two rows are not an outside check.

## 13. A contract pasted earlier in a chat: Ollama dropped it without a word

`w_ollama_other_ways.mjs`, every reply saved in `w_ollama_other_ways/`, 27 December 2026. The plan was committed before the first run. Ollama 0.40.25, qwen3.5:4b, six invented 10-page contracts, one run each.

| How the contract was given | What happened | Facts found | Made up |
|---|---|---|---|
| One message, `/v1/chat/completions`, default settings | Refused with an error, 6 of 6 | none | none |
| One message, `/api/generate`, default settings | Refused with an error, 6 of 6 | none | none |
| **Chat: contract, then meeting notes, then the questions. Context 8192** | **Contract silently dropped, 6 of 6** | **0 of 72** | 0 of 18 |
| The same chat, context 16384 | Everything read, 6 of 6 | 72 of 72 | 1 of 18 |

In the third row the contract fits by itself, but not together with the notes. Every request succeeded (HTTP 200, `done_reason: "stop"`) and no field mentioned a cut. All six replies said only "not in the contract", once or 15 times. Our marker does not count those as answers, because they have no question numbers.

A check afterwards (`w_which_message.mjs`) on one contract: leaving the contract out of the request gives the same 2,123 tokens, against 8,499 for the whole chat. So the contract was what went missing. With `"truncate": false` in the request, Ollama refuses with a clear error instead. Asked which contract it had been given, the model said it had no access to one.

**This is not our discovery.** Ollama does it on purpose: a comment in its [source](https://github.com/ollama/ollama/blob/main/server/prompt.go) says it "truncates any messages that exceed the context window of the model", always keeping the latest message and system messages. Others have [written about it](https://baeseokjae.github.io/posts/ollama-silent-context-truncation-2026/). What we add is what a user sees: a confident "not in the contract" about a contract the model no longer has.

What to do: set `"truncate": false`, raise `num_ctx`, or compare `prompt_eval_count` with what you sent.

Limits: one small model, one version, one chat shape with a chosen context size. Apps built on Ollama may set these options themselves. We tested none of them, nor hosted chat products.

## 14. Fourteen more lines for the contents-page and cut-section cases

`x_follow_up.py`, results in `x_follow_up/`, 27 December 2026. No AI calls. The change is in `x_follow_up.diff`. **It is not in pull request #60**: it is a possible next step, compared with the code of #60. It does two things: a wrapped line such as "Section 3.2(b) are true" is no longer taken for a heading, and a reply that is only a contents page line says so.

| Requests | Silently wrong or partial, #60 | With the extra lines | Right that became wrong |
|---|---|---|---|
| Merger agreements, half used to write it | 257 of 4,569 | 83 | 0 |
| Merger agreements, other half | 216 of 4,077 | 97 | 0 |
| 510 CUAD contracts | 1 of 29,882 | 1 | 0 |

- It mostly turns silent faults into warned ones. It finds only 10 more sections. Where a section starts in the middle of a line, the reply is still not the section, but now it says so.
- On CUAD 486 more replies carry a warning. We read 14 of them: all were contents page lines that our older test had counted as right.
- One reply that was already partial lost its warning, which was about something else.
- 16 right replies got shorter. In those we read, the lost text was an unrelated sentence starting with that section number, or one line break.
- No goals were written before this one. The other half was not fully unseen: an earlier, larger version of ours had been run on it once. We dropped that version because 1,565 of its 4,077 replies there were right but carried a warning.
