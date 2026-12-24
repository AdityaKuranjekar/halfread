"""Test H: original Swarms against our fixed branch, full runs, 2 new contracts, gemini-3.1-flash-lite.
Usage: python h_fixed.py <scratchpad> run|score

Contracts: picked by a fixed random seed from contracts not used in any earlier test, 15,000 to 40,000 characters, at least 5 of the 10
clause types present, and AFFECTED BY THE BUGS (first pass skips 30% or more, and asking for "all" gives under 90%). So this
measures the fix on affected contracts, not on typical ones.

MARKS, written before any of these runs (24 Dec 2026). Both contracts pooled, 20 clause questions:
 1. Present clauses reported FOUND with a long quote that is really in the contract: higher with the fix on BOTH contracts.
 2. Share of long quotes that are invented: at least 25 points lower with the fix.
 3. First verdict given for each clause type: at least 3 more right out of 20 with the fix.
 4. Safety: absent clauses whose first verdict is FOUND: at most 1 more with the fix.
Pass = all four. One run each way, so chance plays a part. Total money cap $1.00 over all four runs, at most $0.45 in one run."""
import sys,json,re,random,zipfile,pathlib,subprocess
H=pathlib.Path(__file__).resolve().parent; S=pathlib.Path(sys.argv[1]); sys.path.insert(0,str(S/"repos"/"irys-stateful-swarms"))
from src.swarm.section_index import build_section_index,resolve_section_text
T=["Governing Law","Anti-Assignment","Cap On Liability","Audit Rights","Termination For Convenience","Insurance","Exclusivity","Post-Termination Services","License Grant","Non-Compete"]
docs=json.loads(zipfile.ZipFile(S/"cuad"/"data.zip").read("CUADv1.json"))["data"]
used={266}|{r["doc"] for f in("a_results.json","a_results_fresh.json","b_results.json","c_results.json","f_results.json") for r in json.load(open(H/f,encoding="utf8"))}
def good(i):
    p=docs[i]["paragraphs"][0]; t=p["context"]
    if i in used or not 15000<len(t)<40000: return False
    ix=build_section_index(t); sent=sum(s.end_char-s.start_char for s in ix.sections if s.level<=2 and len(t[s.start_char:s.end_char].strip())>=50)
    return sent<=.7*len(t) and len(resolve_section_text(t,ix,"all"))<.9*min(len(t),24000) and sum(bool(q["answers"]) for q in p["qas"] if q["id"].split("__")[-1] in T)>=5
cand=[i for i in range(len(docs)) if good(i)]; pick=random.Random(7).sample(cand,2); print("candidates",len(cand),"picked",pick,flush=True)
if sys.argv[2]=="run":
    spent=0
    for i in pick:
        for arm in("before","fixed"):
            cap=min(.45,round(1.0-spent,3)); print("start",i,arm,"cap",cap,flush=True)
            subprocess.run([sys.executable,str(H/"d_real.py"),str(S),str(i),arm,str(cap)],stdout=subprocess.DEVNULL)
            r=json.load(open(H/"d_runs"/f"{i}_{arm}"/"result.json")); spent+=r["usd"]; print({k:r[k] for k in("doc","arm","calls","usd","secs","capped","error","sent_any_pass")},"spent",round(spent,3),flush=True)
n=lambda s:" ".join(re.findall(r"[a-z0-9]+",s.lower())); tot={}
for arm in("before","fixed"):
    q_all=q_real=right=falsef=0; per=[]
    for i in pick:
        C=n(docs[i]["paragraphs"][0]["context"]); f=H/"d_runs"/f"{i}_{arm}"; a=(f/"answer.md").read_text(encoding="utf8"); g=json.load(open(f/"result.json"))["gold"]
        real=lambda q:all(n(x) in C for x in re.split(r"\.\.\.|…|\[.*?\]",q) if len(n(x).split())>3)
        qs=re.findall(r"[\"'“‘]([^\"“”\n]{40,}?)[\"'”’](?=[\s.,;)*]|$)",a); q_all+=len(qs); q_real+=sum(map(real,qs)); hit=0
        for t in T:
            m=re.search(re.escape(t)+r"\W{0,8}(NOT FOUND|FOUND)",a,re.I); v=bool(m) and m[1].upper()=="FOUND"; right+=bool(m) and v==g[t]; falsef+=v and not g[t]
            proof=any(any(real(q) for q in re.findall(r"[\"'“‘]([^\"“”\n]{40,}?)[\"'”’](?=[\s.,;)*]|$)",x)) for x in re.findall(re.escape(t)+r"\W{0,8}FOUND([^\n]*)",a,re.I)); hit+=proof and g[t]
        per.append((hit,sum(g[t] for t in T)))
    tot[arm]=(per,1-q_real/max(1,q_all),right,falsef); print(arm,"| present clauses with a real quote",per,"| long quotes",q_all,"invented",q_all-q_real,f"{tot[arm][1]:.0%}","| first verdict right",right,"/20 | absent called found",falsef)
b,f=tot["before"],tot["fixed"]; print("MARK 1",all(y[0]>x[0] for x,y in zip(b[0],f[0])),"| MARK 2",b[1]-f[1]>=.25,"| MARK 3",f[2]-b[2]>=3,"| MARK 4",f[3]-b[3]<=1)
