"""Test S: does the fault, and the fix, hold on a second set of contracts? Merger agreements instead of CUAD. No AI calls.
Usage: python s_merger_agreements.py <folder with the contract_*.txt files> <original Swarms copy> <fixed Swarms copy> <out.json>
Data: the 100 full agreement files of MAUD v1 (The Atticus Project, CC BY 4.0), not stored in this repo:
https://huggingface.co/datasets/theatticusproject/maud/tree/37d5c3b95d18dcd8404cc5ce3fd5069be062392f/MAUD_v1/contracts
Two ways of deciding what to ask for and what the right answer is:
 A. "swarms headings": the code of o_every_section_new_notes.py and n_repeated_sections.py, run as it is. It asks only for
    headings that Swarms' own index found.
 B. "own headings": every "Section N.M" and "ARTICLE N" that our own pattern below finds, whether or not Swarms' index sees it.
    These files often hold several headings on one line, which a line-by-line index cannot see.
For B, a reply is FULL if it holds the whole section (only its first 200 characters when we cannot tell where it ends: the next
heading we found is not the next number), PARTIAL if it holds the first 200 characters but not the rest, else WRONG. Any copy of a
number that appears twice counts. An article must show its heading and first section.
TOLD = not full, and a bracketed line says so. SILENT = not full, and no such line.
MARKS, written before the first run (26 Dec 2026), for the fix of pull request #60:
 1. "all": silent wrong or partial in 0 agreements.
 2. A: silent wrong at most 1% for every kind of request.
 3. B: silent wrong or partial at most 1% for "Section N.M" and for "ARTICLE N".
 4. The fault holds outside CUAD: the original is silent wrong or partial at least 10% of the time for "all" and for one other kind.
Before this run we read parts of the files and checked our heading pattern on them, without calling either lookup."""
import collections, concurrent.futures, hashlib, json, os, pathlib, re, sys

HERE = pathlib.Path(__file__).resolve().parent
TITLE = r"[A-Z][^.\d\n]{2,100}?\.(?![A-Za-z\d])"
BODY = r"[ \t]*\s*(?!Section\b|SECTION\b|ARTICLE\b|Article\b|\d)(?=[A-Z(“\"])"
SEC = re.compile(r"(?<![\w.])(?:(?:Section|SECTION)[ \t\xa0]+(\d+\.\d+)\.?|(?m:^)[ \t\xa0]*(\d+\.\d+)\.?)[ \t\xa0]+" + TITLE + BODY)
ART = re.compile(r"(?<![\w.])(?:ARTICLE|Article)[ \t\xa0]+([IVXL]+|\d{1,2})\b")
flat = lambda s: " ".join(s.split())


def number(s):
    if s.isdigit():
        return int(s)
    v = {"I": 1, "V": 5, "X": 10, "L": 50}
    return sum(-v[c] if i + 1 < len(s) and v[c] < v[s[i + 1]] else v[c] for i, c in enumerate(s))


def headings(t):
    """Body headings. A contents page entry has a page number where a heading has a full stop and then text."""
    secs = []
    for m in SEC.finditer(t):
        start = m.start() + len(m[0]) - len(m[0].lstrip())
        before = t[max(0, start - 200):start]
        line, prev = before.rsplit("\n", 1)[-1], before.rstrip()
        word = prev.split()[-1] if prev else ""
        # a heading starts a line, or follows the end of a sentence, a title in capitals or a page number
        if not line.strip() or prev[-1] in ".;:”\")]_" or word.isdigit() or (word.isupper() and len(word) > 1):
            secs.append((start, m[1] or m[2]))
    arts = []
    for m in ART.finditer(t):
        n = number(m[1])
        child = next((s for s, x in secs if m.end() <= s <= m.end() + 250 and int(x.split(".")[0]) == n), None)
        if child is not None:
            arts.append((m.start(), m[1], n, child))
    return secs, arts


def wanted(t):
    """{request: [(start, characters that must show at least, end of section or None)]}"""
    secs, arts = headings(t)
    asks = collections.defaultdict(list)
    for i, (start, x) in enumerate(secs):
        end = None
        if i + 1 < len(secs):
            nxt, y = secs[i + 1]
            (a, b), (c, d) = map(int, x.split(".")), map(int, y.split("."))
            if (c, d) == (a, b + 1) or (c, d) == (a + 1, 1):
                end = min([nxt] + [s for s, *_ in arts if start < s < nxt])
        asks["Section " + x].append((start, min(end or start + 200, start + 200), end))
    for i, (start, written, n, child) in enumerate(arts):
        end = arts[i + 1][0] if i + 1 < len(arts) and arts[i + 1][2] == n + 1 else None
        asks["ARTICLE " + written].append((start, child + 120, end))
    return asks


def init(repo):
    sys.path.insert(0, repo)


def one(path):
    from src.swarm.section_index import build_section_index, resolve_section_text as get
    t = pathlib.Path(path).read_text(encoding="utf-8-sig")
    name, out, fails = pathlib.Path(path).name, collections.Counter(), []

    # A: the CUAD scripts' own code
    code = (HERE / "o_every_section_new_notes.py").read_text(encoding="utf-8")
    code = code[code.index("def strip"):code.index("for k,(a,b,c) in R.items()")]
    g = dict(re=re, collections=collections, build_section_index=build_section_index, get=get, L=24000,
             docs=[{"paragraphs": [{"context": t}]}], R=collections.defaultdict(lambda: [0, 0, 0]), ex={})
    defs, loop = code.split("for n,d in enumerate(docs):")
    exec(defs, g)

    def score(kind, ok, warn, why):
        state = "full" if ok else "told" if warn else "silent"
        out["A", kind, state] += 1
        if state == "silent":
            fails.append(["A", kind, name, str(why[1]), str(why[2])[:80]])
    g["score"] = score
    exec("for n,d in enumerate(docs):" + loop, g)

    code = (HERE / "n_repeated_sections.py").read_text(encoding="utf-8")
    code = code[code.index("flat = lambda"):code.index('print(f"{len(contracts)}')]
    g = dict(re=re, collections=collections, build_section_index=build_section_index, resolve_section_text=get,
             docs=[{"paragraphs": [{"context": t}]}])
    exec(code, g)
    for state, count in g["count"].items():
        out["A", "repeated number", state] += count

    # B: our own headings
    index, strip = build_section_index(t), None
    s = dict(re=re)
    source = (HERE / "o_every_section_new_notes.py").read_text(encoding="utf-8")
    exec(source[source.index("def strip"):source.index("def score")], s)
    for request, copies in wanted(t).items():
        reply, warned = s["strip"](get(t, index, request))
        got, state, at = flat(reply), "wrong", copies[0]
        for start, need, end in copies:
            if flat(t[start:need]) in got:
                whole = flat(re.sub(r"(?:\s|_|\b\d{1,3}\b)+$", "", t[start:end])) if end else ""
                state = "full" if whole in got else "partial"
                at = (start, need, end)
                if state == "full":
                    break
        kind = request.split()[0]
        if state != "full" and warned:
            out["B", kind, "told"] += 1
        else:
            out["B", kind, "full" if state == "full" else "silent " + state] += 1
        if state != "full" and not warned:
            start, _, end = at
            fails.append(["B", kind, name, request, state, len(reply), (end - start) if end else None,
                          flat(reply)[:100], flat(reply)[-100:], flat(t[start:start + 100])])
    return [[*k, v] for k, v in out.items()], fails


if __name__ == "__main__":
    folder, A, B, OUT = sys.argv[1:5]
    files = sorted(str(p) for p in pathlib.Path(folder).glob("contract_*.txt"))
    digest = hashlib.sha256(b"".join(pathlib.Path(p).read_bytes() for p in files)).hexdigest()
    workers = max(1, os.cpu_count() // 2)
    print(len(files), "agreements, files sha256", digest, "| workers", workers)
    result = {"files": len(files), "files_sha256": digest}
    for arm, repo in (("original", A), ("fixed", B)):
        total, fails = collections.Counter(), []
        with concurrent.futures.ProcessPoolExecutor(workers, initializer=init, initargs=(repo,)) as pool:
            for counts, f in pool.map(one, files):
                fails += f
                for method, kind, state, v in counts:
                    total[method, kind, state] += v
        table = collections.defaultdict(dict)
        for (method, kind, state), v in total.items():
            table[f"{method} {kind}"][state] = v
        print("\n" + arm.upper())
        for key in sorted(table):
            row = table[key]
            n, silent = sum(row.values()), sum(v for k, v in row.items() if k.startswith("silent"))
            print(f"  {key:22} asked {n:5}  silent {silent:5} ({silent / n:.1%})  {dict(sorted(row.items()))}")
        # every silent failure of the fix is kept; of the original, only the count
        result[arm] = {"counts": table, "silent": fails if arm == "fixed" else len(fails)}
    pathlib.Path(OUT).write_text(json.dumps(result, ensure_ascii=False, indent=0), encoding="utf-8")
