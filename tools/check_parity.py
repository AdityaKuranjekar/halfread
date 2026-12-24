"""Does docs/lookup.js hand over exactly the same text as the real Python code? 510 CUAD contracts, no AI calls.
Usage: python check_parity.py <CUAD data.zip> <original Swarms copy> <Swarms copy with pull request #60>
Needs Node 18+. For each contract it asks for "all", a missing section, and up to 12 real sections in up to eight ways."""
import json, pathlib, re, subprocess, sys, tempfile, zipfile
from concurrent.futures import ThreadPoolExecutor

HERE = pathlib.Path(__file__).resolve().parent
PY = """import sys, json, hashlib
sys.path.insert(0, sys.argv[1])
from src.swarm.section_index import build_section_index, resolve_section_text
out = []
for text, asks in json.load(open(sys.argv[2], encoding="utf8")):
    index = build_section_index(text)
    out.append([hashlib.sha256(resolve_section_text(text, index, a).encode()).hexdigest() for a in asks])
print(json.dumps(out))"""
JS = """import { readFileSync } from "node:fs"; import { createHash } from "node:crypto";
import * as L from %s;
const out = JSON.parse(readFileSync(process.argv[2], "utf8")).map(([text, asks]) => {
  const index = L.buildIndex(text);
  return asks.map((a) => createHash("sha256").update(L.handed(text, L[process.argv[3]](text, index, a))).digest("hex"));
});
console.log(JSON.stringify(out));""" % json.dumps((HERE.parent / "docs" / "lookup.js").as_uri())


def requests(text):
    asks = ["all", "All", "Document", "Section 2", "Articles I and IX", "Definition", "Schedule ZZ", "Governing Law"]
    heads = [x.strip() for x in text.split("\n") if re.match(r"\s*(\d+\.\d+\s+[A-Z]|(ARTICLE|Article|Section|SECTION)\s+[\dIVX]+)", x)]
    for h in heads[:: max(1, len(heads) // 12)][:12]:
        asks.append(h[:120])
        m = re.match(r"(\d+\.\d+)", h)
        if m:
            asks += [m[1], "Section " + m[1], f"Sections {m[1]} and 1.01",
                     f"Sections {m[1]}-9.9", f"{m[1]} and Termination", f"{m[1]} / Term (a)"]
        else:
            asks += [" ".join(h.split()[:2]), " ".join(h.split()[:2]) + " and ARTICLE II"]
    return asks


docs = json.loads(zipfile.ZipFile(sys.argv[1]).read("CUADv1.json"))["data"]
cases = [[t, requests(t)] for t in (d["paragraphs"][0]["context"] for d in docs)]
failed = False
with tempfile.TemporaryDirectory() as tmp:
    data, js = pathlib.Path(tmp, "cases.json"), pathlib.Path(tmp, "run.mjs")
    data.write_text(json.dumps(cases), encoding="utf8")
    js.write_text(JS, encoding="utf8")
    run = lambda cmd: json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
    arms = (("original", sys.argv[2]), ("fixed", sys.argv[3]))
    with ThreadPoolExecutor(4) as pool:
        jobs = [(name, pool.submit(run, [sys.executable, "-c", PY, repo, str(data)]),
                 pool.submit(run, ["node", str(js), str(data), name])) for name, repo in arms]
    for name, a, b in jobs:
        a, b = a.result(), b.result()
        bad = [(i, cases[i][1][k]) for i in range(len(cases)) for k in range(len(a[i])) if a[i][k] != b[i][k]]
        print(f"{name}: {sum(map(len, a))} requests on {len(cases)} contracts, {len(bad)} differ", bad[:8])
        failed |= bool(bad)
sys.exit(failed)
