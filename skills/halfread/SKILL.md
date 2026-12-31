---
name: halfread
description: Check a whole document with related phrasings before saying something is not there. Use whenever you are about to answer "not found" or "not mentioned" about a contract, policy, report, or other file.
---

# Check before saying "not found"

A missing word does not mean the topic is absent. Documents often use plain or different phrasing for the same idea. A match is a place to read, never proof by itself. No match never proves something is absent.

Follow these steps before you say something is not in a document:

1. **List at least 3 other ways the document could word it.**
   Think of plain phrases, not just legal labels. For example, instead of only "exclusive", also try "sole", "nowhere else", "anyone but", and "no one else".

2. **Search the whole document for all of them.**
   - If the `halfread` MCP server is available, call `check_not_found(file, words)` with your words. It searches your phrases and related words across the whole file.
   - If the MCP server is not available, search the full file with `grep`, `rg`, or `Select-String` (case-insensitive, whole words) using your original term and your 3+ other phrasings.

3. **Open and read the places found.**
   - With the MCP server, call `read_lines(file, start, count)` around each match.
   - Without the MCP server, read the surrounding lines directly from the file.
   Check what the text actually says before you draw a conclusion.

4. **Say what you checked and what you couldn't read.**
   Tell the user which pages or lines you checked, and call out any pages or parts that had no readable text (such as scanned PDF pages or skipped attachments).

5. **If nothing matches, say what you searched, not that it isn't there.**
   Say: `I couldn't find it. I searched for <terms> across <pages/lines checked>.`
   Never say "it isn't there" or "this document has no such clause" just because your search had no matches.
