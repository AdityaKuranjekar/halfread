"""Test F: when a contract is split between readers, is a clause that one reader found lost, and does the rule fix it?
New contracts, free local model (qwen3.5:4b). Usage: python f_fresh.py <scratchpad> <out.json> [pilot]

This is a GENERAL split-reader setup, NOT Swarms. The first design used Swarms' own reading prompt, but a pilot on contract 266 showed
this model never writes FOUND / NOT FOUND notes there, so there was nothing to test. Changed before any new contract was run.
1. Readers: every part of the contract is read once. Each reader says, for its part, found or not, with an exact quote.
2. Writer: the same model gets all the readers' notes, labelled by part, and gives a verdict for the whole contract.
3. Rule (code only): FOUND if any reader said FOUND with a quote (5+ words) that is really in the contract.

MARKS, written before any new contract was run (24 Dec 2026), 10 contracts:
 1. Clauses that are there: the rule's wrong "not found" rate is at least 15 points lower than the writer's.
 2. Clauses that are not there: the rule's wrong "found" rate is at most 10 points higher than the writer's.
 3. In at least 5 of 10 contracts, one or more present clauses were found with a real quote by one reader, called "not found" by
    another reader, and called "not found" by the writer.
All three must hold to pass. Contracts used in earlier tests are excluded. No changes after the first new contract is run."""
import sys,json,random,zipfile,time,re,urllib.request,pathlib
S=pathlib.Path(sys.argv[1]); OUT=pathlib.Path(sys.argv[2]); PILOT="pilot" in sys.argv; HERE=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(S/"repos"/"irys-stateful-swarms"))
from src.swarm.section_index import build_section_index
T={"Governing Law":"which state or country's law governs","Anti-Assignment":"a limit on assigning or transferring the contract","Cap On Liability":"a cap or limit on liability","Audit Rights":"a right to audit or inspect records","Termination For Convenience":"a right to terminate without cause","Insurance":"a duty to carry insurance","Exclusivity":"an exclusivity promise","Post-Termination Services":"duties that continue after termination","License Grant":"a grant of a licence","Non-Compete":"a non-compete restriction"}
n=lambda s:" ".join(re.findall(r"[a-z0-9]+",s.lower())); LIST="\n".join(f"{k}: {v}" for k,v in T.items())
def llm(q,fmt,most):
    b=json.dumps({"model":"qwen3.5:4b","stream":False,"think":False,"format":fmt,"options":{"temperature":0,"seed":1,"num_ctx":16384,"num_predict":most},"messages":[{"role":"user","content":q}]}).encode()
    r=json.load(urllib.request.urlopen(urllib.request.Request("http://localhost:11434/api/chat",b,{"Content-Type":"application/json"}),timeout=300))
    try: return json.loads(r["message"]["content"])
    except ValueError: return None
def parts(t):
    ss=build_section_index(t).sections; out=[]
    if ss and ss[0].start_char>0: out.append(["Opening text",0,ss[0].start_char])
    for x in ss:
        if x.level<=2 or not out: out.append([x.name,x.start_char,x.end_char])
        else: out[-1][2]=x.end_char
    return [x for x in out if len(t[x[1]:x[2]].strip())>=50]
docs=json.loads(zipfile.ZipFile(S/"cuad"/"data.zip").read("CUADv1.json"))["data"]
used={266}|{r["doc"] for f in("a_results.json","a_results_fresh.json","b_results.json","c_results.json") for r in json.load(open(HERE/f))}
cand=[i for i,d in enumerate(docs) if i not in used and 15000<len(d["paragraphs"][0]["context"])<40000 and 5<=len(parts(d["paragraphs"][0]["context"]))<=14]
pick=[266] if PILOT else random.Random(2024).sample(cand,10); print("candidates",len(cand),"picked",pick,flush=True)
item={"type":"object","properties":{"found":{"type":"boolean"},"quote":{"type":"string"}},"required":["found","quote"]}
F1={"type":"object","properties":{k:item for k in T},"required":list(T)}; F2={"type":"object","properties":{k:{"type":"boolean"} for k in T},"required":list(T)}
out=json.load(open(OUT,encoding="utf8")) if OUT.exists() else []
for i in pick:
    if i in {r["doc"] for r in out}: continue
    t0=time.time(); p=docs[i]["paragraphs"][0]; t=p["context"]; C=n(t); gold={q["id"].split("__")[-1]:bool(q["answers"]) for q in p["qas"]}
    reads=[]
    for name,a,b in parts(t):
        r=llm(f"This is one part of a contract, called \"{name}\":\n\n{t[a:b]}\n\nFor each clause type, say if this part contains it. If found, copy an exact quote of at most 30 words. If not, leave the quote empty.\n{LIST}",F1,1500)
        reads.append(dict(part=name,share=(b-a)/len(t),r=r))
    good=[x for x in reads if x["r"]]
    notes="\n".join(f"[{x['part']}] {k}: "+(f"FOUND, '{x['r'][k]['quote']}'" if x["r"][k]["found"] else "NOT FOUND") for x in good for k in T)
    w=llm("These notes were taken by readers who each read one part of the same contract.\n\n"+notes+"\n\nUsing the notes, does the contract contain each clause type? Answer true or false.\n"+LIST,F2,300)
    def ok(q):
        # Readers shorten quotes with "...": every piece of 4+ words must be in the contract, and one piece must have 5+ words.
        x=[n(y) for y in re.split(r"\.\.\.|…",q)]; return any(len(y.split())>=5 for y in x) and all(y in C for y in x if len(y.split())>=4)
    out.append(dict(doc=i,parts=len(reads),failed_reads=len(reads)-len(good),secs=round(time.time()-t0),gold={k:gold[k] for k in T},writer=w,real={k:sum(x["r"][k]["found"] and ok(x["r"][k]["quote"]) for x in good) for k in T},fake={k:sum(x["r"][k]["found"] and not ok(x["r"][k]["quote"]) for x in good) for k in T},notfound={k:sum(not x["r"][k]["found"] for x in good) for k in T},reads=reads))
    json.dump(out,open(OUT,"w",encoding="utf8")); print({k:v for k,v in out[-1].items() if k!="reads"},flush=True)
P=[(r,k) for r in out for k in T]; res={}
for name,f in(("writer",lambda r,k:r["writer"][k]),("rule",lambda r,k:r["real"][k]>0),("any reader said found",lambda r,k:r["real"][k]+r["fake"][k]>0)):
    a=[f(r,k) for r,k in P if r["gold"][k]]; z=[f(r,k) for r,k in P if not r["gold"][k]]; res[name]=(a.count(False)/len(a),z.count(True)/len(z))
    print(f"{name}: wrongly 'not found' {a.count(False)}/{len(a)} = {res[name][0]:.0%}; wrongly 'found' {z.count(True)}/{len(z)} = {res[name][1]:.0%}")
hit=[r["doc"] for r in out if any(r["gold"][k] and r["real"][k] and r["notfound"][k] and not r["writer"][k] for k in T)]
print("contracts where a real find was lost:",len(hit),"of",len(out),hit)
print("MARK 1",res["writer"][0]-res["rule"][0]>=.15,"| MARK 2",res["rule"][1]-res["writer"][1]<=.10,"| MARK 3",len(hit)>=5)
