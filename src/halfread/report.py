"""A standalone, printable map of the lines matched by the checker."""
from __future__ import annotations

from collections import Counter
from html import escape

from .check import FILLER, RIGHT, SILENT, TOLD, Result
from .document import Document, build

KEY = {
    "got": "The reader returned the requested text.",
    "silent": "The reader left text out without warning.",
    "told": "The reader warned that text was missing.",
    "extra": "The reader returned extra text.",
}
LABEL = {RIGHT: "ok", SILENT: "SILENT", TOLD: "told"}
LIMIT = 30

STYLE = """
* {box-sizing:border-box}
body {margin:0; background:#ffffff; color:#0e1420; font:17px/1.4 system-ui,'Segoe UI',Helvetica,Arial,sans-serif}
main {max-width:70rem; margin:auto; padding:clamp(1rem,4vw,3.5rem); overflow-wrap:anywhere}
header, h2 {border-bottom:2px solid; padding-bottom:.4rem}
header {font-weight:800; font-size:1.4rem; letter-spacing:-.04em}
header span {font-weight:300}
h1 {font-size:clamp(2.1rem,5vw,4.2rem); line-height:1.02; letter-spacing:-.04em; max-width:25ch; margin:.55em 0}
h2 {font-size:1.3rem; margin:2rem 0 0}
.key {display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,23rem),1fr)); gap:.5rem 1rem}
.key span {display:flex; align-items:center; gap:.6rem}
.key i {width:1rem; height:1rem; flex:none}
.got {background:#0e1420}
.silent {background:#c01455; clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}
.told {border:1px solid; background:repeating-linear-gradient(135deg,transparent 0 3px,#0e1420 3px 4px)}
.extra {background:#c3cbda; border-radius:1rem; height:60%; align-self:center}
.blank {border-bottom:1px solid #cfd6e3}
article {padding:1rem 0; border-bottom:1px solid #cfd6e3; break-inside:avoid}
summary {cursor:pointer; padding-left:1.2rem; position:relative; display:grid; align-items:baseline;
         grid-template-columns:minmax(9rem,1fr) 5rem 3fr; gap:.5rem}
summary::before {content:"+"; position:absolute; font-weight:bold}
details[open] summary::before {content:"−"}
summary::-webkit-details-marker {display:none}
b {font-size:1.1rem}
strong {font-size:.9rem; letter-spacing:.04em}
strong.fault {text-decoration:underline 3px #c01455; text-underline-offset:3px}
details p, ol {margin:.65rem 0 .65rem 1.2rem}
ol {padding:0; list-style:none}
li {padding:.3rem 0; border-top:1px dotted #cfd6e3}
.map {position:relative; margin-top:.65rem}
.scroll {overflow-x:auto}
.track {display:grid; grid-auto-flow:column; grid-auto-columns:minmax(6px,1fr); gap:2px; padding:3px}
.cell {display:block; height:1.15rem}
.cell.extra {height:.65rem}
.cell:focus, summary:focus-visible {outline:2px solid; outline-offset:1px}
.cell:is(:focus,:hover) {clip-path:none; cursor:help}
.cell:is(:focus,:hover)::after {content:attr(aria-label); position:absolute; bottom:100%; right:0; z-index:1;
       max-width:100%; padding:.35rem .6rem; background:#0e1420; color:white; pointer-events:none; font-size:1rem}
@media(max-width:44rem) {
  summary {grid-template-columns:1fr auto}
  summary span {grid-column:1/-1}
  .track {grid-auto-columns:minmax(8px,1fr)}
}
@media print {
  * {print-color-adjust:exact; -webkit-print-color-adjust:exact}
  main {padding:0} body {font-size:10pt; background:white} h1 {font-size:24pt}
  .track {grid-auto-columns:1fr; gap:1px} .scroll {overflow:visible}
  .cell::after {display:none} h2 {break-after:avoid}
}
"""


def _cells(states: list[str]) -> str:
    # Keep even a single omission visible in a mixed bin.
    width = (len(states) + 119) // 120
    cells = []
    for start in range(0, len(states), width):
        group = states[start:start + width]
        counts = Counter(group)
        kind = next(k for k in ("silent", "told", "got", "extra", "blank") if counts[k])
        label = f"Line {start + 1}" if len(group) == 1 else f"Lines {start + 1} to {start + len(group)}"
        for key, sentence in KEY.items():
            if counts[key]:
                label += ". " + sentence.rstrip(".")
                if len(group) > 1:
                    label += f" ({counts[key]} of {len(group)} lines)"
        if kind == "blank":
            label += ". No text was requested or returned here"
        cells.append(f'<span class="cell {kind}" tabindex="0" role="img" aria-label="{label}."></span>')
    return "".join(cells)


def _detail(result: Result) -> str:
    text = result.detail
    if text == "exactly what was asked for":
        return "The reader returned exactly what was requested."
    if text.startswith(("all ", "no full line")) or text.partition(" ")[0].isdigit():
        text = "The reader returned " + text
    elif text.startswith("missing "):
        text = "The reply is " + text
    elif text.startswith("returned "):
        text = "The reader " + text
    elif text.startswith("no such section"):
        text = "There was " + text
    return text[0].upper() + text[1:] + ("" if text.endswith((".", "!", "?")) else ".")


def _row(doc: Document, result: Result, count: int) -> str:
    states = ["blank"] * count
    asked = set(doc.indices(result.request))
    found = set(result.handed_lines)
    missing = []
    for i in sorted(asked | found):
        number = doc.numbers[i] if doc.numbers else i + 1
        if i in found:
            states[number - 1] = "got" if i in asked else "extra"
        elif result.verdict != RIGHT:  # omitting only optional headings is still ok
            states[number - 1] = result.verdict
            missing.append((number, doc.lines[i]))
    if missing:
        noun = "line was" if len(missing) == 1 else "lines were"
        note = f"{len(missing)} requested {noun} missing."
        if len(missing) > LIMIT:
            note += f" The first {LIMIT} are listed below."
    elif asked:
        note = "No required lines were missing."
    else:
        note = "This section does not exist in the document."
    items = "".join(f"<li><b>Line {n}</b> &nbsp; {escape(line)}</li>" for n, line in missing[:LIMIT])
    fault = "fault" if result.verdict == SILENT else ""
    return f"""<article>
<details><summary><b>{escape(result.request)}</b><strong class="{fault}">{LABEL[result.verdict]}</strong>
<span>{escape(_detail(result))}</span></summary>
<p>{note}</p><ol>{items}</ol></details>
<div class="map"><div class="scroll"><div class="track">{_cells(states)}</div></div></div>
</article>"""


def render(headline: str, results: list[Result], document: Document | None, markdown: bool) -> str:
    key = "".join(f'<span><i class="{k}"></i>{sentence}</span>' for k, sentence in KEY.items())
    parts = [f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>halfread | {escape(headline)}</title>
<style>{STYLE}</style>
<main><header>half<span>read</span></header>
<h1>{escape(headline)}</h1>
<div class="key">{key}</div>
<p>Lines run from left to right. Hover over a cell or focus it to see the line numbers.
Open a request to see which lines were missing.</p>"""]
    for long in (False, True):
        rows = [r for r in results if r.long_document == long]
        if not rows:
            continue
        doc = document or build(markdown, FILLER if long else 0)
        count = len(doc.source.splitlines()) if document else len(doc.lines)
        name = "Your document" if document else "The long contract" if long else "The short contract"
        parts.append(f"<h2>{name} has {count:,} lines.</h2>")
        if count > 120:
            parts.append("<p>Each cell covers several lines. Missing text takes priority in a group.</p>")
        parts.extend(_row(doc, r, count) for r in rows)
    return "\n".join(parts + ["</main></html>\n"])
