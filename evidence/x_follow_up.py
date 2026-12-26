"""Test X: 14 more lines on top of pull request #60 (x_follow_up.diff), compared reply by reply. No AI calls.
Usage: python x_follow_up.py <maud 0|maud 1|cuad> <MAUD folder or CUAD data.zip> <#60 Swarms copy> <copy with the extra lines> <out.json>
maud 0 is the half used to write the change, maud 1 the other half. Requests and right answers are those of test S and test O.
"""
import sys, re, json, pathlib, collections, concurrent.futures, zipfile
sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import s_merger_agreements as S
def notes(reply):  # every leading bracketed line
    n = []
    while reply.startswith("["):
        line, _, reply = reply.partition("\n"); n.append(line)
    return n, reply
def maud(path):
    from src.swarm.section_index import build_section_index, resolve_section_text as get
    t = pathlib.Path(path).read_text(encoding="utf-8-sig"); ix = build_section_index(t); out = {}
    for req, copies in S.wanted(t).items():
        reply = get(t, ix, req); n, body = notes(reply); got = S.flat(body); state, at = "wrong", copies[0]
        for start, need, end in copies:
            if S.flat(t[start:need]) in got:
                whole = S.flat(re.sub(r"(?:\s|_|\b\d{1,3}\b)+$", "", t[start:end])) if end else ""
                state = "full" if whole in got else "partial"
                if state == "full": break
        out[f"{pathlib.Path(path).name}|{req}"] = (state, bool(n), len(body), n, body[:150], body[-100:], S.flat(t[copies[0][0]:copies[0][0]+100]))
    return out
def cuad(job):
    num, t = job
    from src.swarm.section_index import build_section_index, resolve_section_text as get
    ix = build_section_index(t); S_ = ix.sections; out = {}
    own = lambda i: t[S_[i].start_char:min(S_[i].end_char, S_[i].start_char + 500)].strip()
    ids, heads = collections.defaultdict(list), collections.defaultdict(list)
    for i, s in enumerate(S_):
        heads[s.name.lower().strip()].append(i)
        m = re.match(r"\s*(?:section\s+)?(\d+\.\d+(?:\.\d+)*)", s.name, re.I)
        if m: ids["num", m[1]].append(i)
        m = re.match(r"\s*(article)\s+([ivxlcdm]+|\d+)\b", s.name, re.I)
        if m: ids["art", m[2].lower()].append(i)
    asks = [("all", "all", None)] + [("head", h, I) for h, I in heads.items()]
    for (k, v), I in ids.items():
        asks += [(k, f, I) for f in ((v, "Section " + v) if k == "num" else ("ARTICLE " + v.upper(),))]
    for k, req, I in asks:
        n, body = notes(get(t, ix, req))
        ok = True if I is None else any(body.strip().startswith(own(i)) for i in I)
        if ok and k == "art":
            kids = [own(i + 1) for i in I if i + 1 < len(S_) and S_[i + 1].level == 3]
            if kids: ok = any(x in body for x in kids)
        out[f"{num}|{k}|{req}"] = (ok, bool(n), len(body), n, body[:150], body[-100:], body)
    return out
def run(repo, fn, jobs):
    with concurrent.futures.ProcessPoolExecutor(5, initializer=S.init, initargs=(repo,)) as pool:
        r = {}
        for o in pool.map(fn, jobs): r.update(o)
    return r
if __name__ == "__main__":
    which, args = sys.argv[1], sys.argv[2:]
    half = int(args.pop(0)) if which == "maud" else 0
    data, before, after, out = args
    if which == "maud":
        jobs = sorted(str(p) for p in pathlib.Path(data).glob("contract_*.txt"))[half::2]; fn = maud
    else:
        d = json.loads(zipfile.ZipFile(data).read("CUADv1.json"))["data"]
        jobs = [(n, x["paragraphs"][0]["context"]) for n, x in enumerate(d)]; fn = cuad
    A, B = run(before, fn, jobs), run(after, fn, jobs)
    if which == "maud":
        good = lambda v: v[0] == "full"
    else:
        good = lambda v: v[0]
    for name, R in (("base", A), ("new", B)):
        print(name, "asked", len(R), "right", sum(good(v) for v in R.values()), "right+warned", sum(good(v) and v[1] for v in R.values()),
              "silent", sum(not good(v) and not v[1] for v in R.values()), "warned", sum(v[1] for v in R.values()))
    lost = [k for k in A if good(A[k]) and not good(B[k])]
    short = [k for k in A if good(A[k]) and good(B[k]) and (B[k][2] < A[k][2] if which == "maud" else not A[k][6] in B[k][6])]
    newsil = [k for k in A if not good(B[k]) and not B[k][1] and (good(A[k]) or A[k][1])]
    print("right->not right", len(lost), "| right but text lost", len(short), "| newly silent", len(newsil))
    show = lambda k: {"before": A[k][:6], "after": B[k][:6]}
    json.dump({name: {k: show(k) for k in keys} for name, keys in (("right to wrong", lost), ("text lost", short), ("newly silent", newsil),
        ("still silent", [k for k in B if not good(B[k]) and not B[k][1]]))}, open(out, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
