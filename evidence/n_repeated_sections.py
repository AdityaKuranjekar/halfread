"""Ask for every section number that appears more than once, in 510 CUAD contracts. No AI calls.
Usage: python n_repeated_sections.py <folder with cuad/data.zip> <Swarms copy>
A number counts as repeated when two or more of its sections have different text of 40 characters or more after the number.
A table of contents line is left out: its title, without dots and page number, starts another copy.
FULL = every one of them is in the reply. TOLD = not all, but a bracketed line says so. SILENT = not all, and no such line."""
import collections, json, re, sys, zipfile
sys.path.insert(0, sys.argv[2])
from src.swarm.section_index import build_section_index, resolve_section_text
docs = json.loads(zipfile.ZipFile(sys.argv[1] + "/cuad/data.zip").read("CUADv1.json"))["data"]
flat = lambda s: " ".join(s.split())
letters = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())


def real(copies):
    title = lambda x: letters(re.sub(r"[\s.]*\d+$", "", x))
    return {x for x in copies if not any(y != x and len(y) > len(x) and letters(y).startswith(title(x)) for y in copies)}


count, contracts = collections.Counter(), set()
for n, doc in enumerate(docs):
    text = doc["paragraphs"][0]["context"]
    index, copies = build_section_index(text), collections.defaultdict(set)
    for s in index.sections:
        m = re.match(r"\s*(?:section\s+)?(\d+(?:\.\d+)+)\b(.*)", text[s.start_char:min(s.end_char, s.start_char + 300)], re.I | re.S)
        if m and len(flat(m[2])) >= 40:
            copies[m[1]].add(flat(m[0]))
    for number, found in ((k, real(v)) for k, v in copies.items()):
        if len(found) > 1:
            contracts.add(n)
            for request in (number, "Section " + number):
                reply = resolve_section_text(text, index, request)
                full = all(x in flat(reply) for x in found)
                count["full" if full else "told" if reply.startswith("[") else "silent"] += 1
print(f"{len(contracts)} contracts, {sum(count.values())} requests:", dict(count))
