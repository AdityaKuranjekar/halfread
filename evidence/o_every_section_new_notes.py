"""k_every_section.py again, changed only to recognise the warning lines of Swarms pull request #60.
Asks for every section of all 510 CUAD contracts, several ways. No AI calls.
Usage: python o_every_section_new_notes.py <scratchpad with cuad/data.zip> <Swarms copy>
Requests: the full heading; the number alone ("9.07"); "Section 9.07"; the article alone ("ARTICLE IX"); and "all".
RIGHT = the reply holds the wanted section's own text (its first 500 characters after the heading starts, any copy of a repeated heading counts),
and starts with that heading. For an article, the reply must also hold the first numbered clause under it. For "all", at least 90% of what fits.
SILENT WRONG = not right, and no bracketed line warns the worker.
MARKS, written before the first run (24 Dec 2026): new version silent wrong at most 1% for every kind of request; and the original's
silent-wrong share at least 10% for one kind besides "all", else the bug is only about "all" and we say so."""
import sys,json,zipfile,re,collections
sys.path.insert(0,sys.argv[2])
from src.swarm.section_index import build_section_index,resolve_section_text as get
docs=json.loads(zipfile.ZipFile(sys.argv[1]+"/cuad/data.zip").read("CUADv1.json"))["data"]; L=24000
R=collections.defaultdict(lambda:[0,0,0]); ex=collections.defaultdict(list)
def strip(r):
    warn=False
    while re.match(r"\[(.{1,130} appears \d+ times, in|First \d+ of|Ranges|Characters|Closest|Not found|Section .* was not found|There is no|Only the first)",r): r=r.split("\n",1)[1] if "\n" in r else ""; warn=True
    return r,warn
def score(kind,ok,warn,why):
    R[kind][0]+=1; R[kind][1]+=ok; R[kind][2]+=(not ok and not warn)
    if not ok and not warn and len(ex[kind])<4: ex[kind].append(why)
for n,d in enumerate(docs):
    t=d["paragraphs"][0]["context"]; ix=build_section_index(t); S=ix.sections
    r,w=strip(get(t,ix,"all")); score("all",len(r)>=.9*min(len(t),L),w,(n,len(r),len(t)))
    ids=collections.defaultdict(list); heads=collections.defaultdict(list)
    for i,s in enumerate(S):
        heads[s.name.lower().strip()].append(i)
        m=re.match(r"\s*(?:section\s+)?(\d+\.\d+(?:\.\d+)*)",s.name,re.I)
        if m: ids[("num",m[1])].append(i)
        m=re.match(r"\s*(article)\s+([ivxlcdm]+|\d+)\b",s.name,re.I)
        if m: ids[("art",m[2].lower())].append(i)
    own=lambda i:t[S[i].start_char:min(S[i].end_char,S[i].start_char+500)].strip()
    for h,I in heads.items():
        r,w=strip(get(t,ix,h)); score("full heading",any(r.strip().startswith(own(i)) for i in I),w,(n,h[:60],r[:60]))
    for (k,v),I in ids.items():
        for form in ((v,"Section "+v) if k=="num" else ("ARTICLE "+v.upper(),)):
            r,w=strip(get(t,ix,form)); ok=any(r.strip().startswith(own(i)) for i in I)
            if k=="art":
                kids=[own(i+1) for i in I if i+1<len(S) and S[i+1].level==3]
                if kids: ok=ok and any(x in r for x in kids)
            score({"num":"number alone" if form==v else "Section + number","art":"article"}[k],ok,w,(n,form,r[:70]))
for k,(a,b,c) in R.items(): print(f"{k:18} asked {a:6}  right {b/a:6.1%}  wrong and silent {c:5} ({c/a:.1%})"); [print("     ",e) for e in ex[k]]
