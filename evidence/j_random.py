"""Test J: does the section-lookup fault alone change answers, on RANDOM contracts? Free local model (qwen3.5:4b).
Usage: python j_random.py <scratchpad> <original Swarms copy> <fixed Swarms copy> <out.json>
100 contracts drawn at random from all 510 CUAD contracts, NOT chosen for the bug. A worker asks for "all" of the contract. The model gets exactly
what the original lookup returns, then what the fixed lookup returns, with the same question. Where both return the same text, one answer
is used for both. This is one worker call, NOT a full Swarms run.
Present = a labelled clause that starts inside the first 24,000 characters, which is the most a correct "all" can return. Absent = no label
anywhere in the contract. Clauses that start later are left out.
MARKS, written before any run (24 Dec 2026):
 1. Wrong "not found" on present clauses falls by at least 15 points with the fix.
 2. Wrong "found" on absent clauses rises by at most 10 points.
Pass = both. If mark 1 falls by under 5 points, the fault does not matter for answers here and we say so. No changes after the first contract."""
import sys,json,random,zipfile,time,re,urllib.request,pathlib,subprocess
S,A,B,OUT=sys.argv[1:5]; OUT=pathlib.Path(OUT)
T={"Governing Law":"which state or country's law governs","Anti-Assignment":"a limit on assigning or transferring the contract","Cap On Liability":"a cap or limit on liability","Audit Rights":"a right to audit or inspect records","Termination For Convenience":"a right to terminate without cause","Insurance":"a duty to carry insurance","Exclusivity":"an exclusivity promise","Post-Termination Services":"duties that continue after termination","License Grant":"a grant of a licence","Non-Compete":"a non-compete restriction"}
docs=json.loads(zipfile.ZipFile(S+"/cuad/data.zip").read("CUADv1.json"))["data"]; pick=random.Random(100).sample(range(len(docs)),100)
GET="import sys,json;sys.path.insert(0,sys.argv[1]);from src.swarm.section_index import *;print(json.dumps([resolve_section_text(t,build_section_index(t),'all') for t in json.load(sys.stdin)]))"
texts=json.dumps([docs[i]["paragraphs"][0]["context"] for i in pick]); give=[json.loads(subprocess.run([sys.executable,"-c",GET,r],input=texts,capture_output=True,text=True,check=True).stdout) for r in(A,B)]
F={"type":"object","properties":{k:{"type":"boolean"} for k in T},"required":list(T)}; LIST="\n".join(f"{k}: {v}" for k,v in T.items())
def ask(x):
    b=json.dumps({"model":"qwen3.5:4b","stream":False,"think":False,"format":F,"options":{"temperature":0,"seed":1,"num_ctx":16384,"num_predict":200},"messages":[{"role":"user","content":f"A contract:\n\n{x}\n\nDoes this contract contain each clause type? Answer true or false.\n{LIST}"}]}).encode()
    r=json.load(urllib.request.urlopen(urllib.request.Request("http://localhost:11434/api/chat",b,{"Content-Type":"application/json"}),timeout=300))
    assert r["prompt_eval_count"]<16000,"prompt too long"
    return json.loads(r["message"]["content"])
out=json.load(open(OUT)) if OUT.exists() else []
for n,i in enumerate(pick):
    if n<len(out): continue
    a,b=give[0][n],give[1][n]; qs=docs[i]["paragraphs"][0]["qas"]
    gold={q["id"].split("__")[-1]:(None if not q["answers"] else min(x["answer_start"] for x in q["answers"])<24000) for q in qs}
    ra=ask(a); rb=ra if a==b else ask(b); out.append(dict(doc=i,same=a==b,sent=[len(a),len(b)],gold={k:gold[k] for k in T},a=ra,b=rb)); json.dump(out,open(OUT,"w"))
    if n%10==9: print(n+1,"done",flush=True)
def rate(rows,arm):
    p=[r[arm][k] for r in rows for k in T if r["gold"][k] is True]; z=[r[arm][k] for r in rows for k in T if r["gold"][k] is None]
    return p.count(False),len(p),z.count(True),len(z)
for name,rows in(("ALL 100",out),("only where the text differed",[r for r in out if not r["same"]])):
    print(name,len(rows))
    for arm in"ab": w,p,f,z=rate(rows,arm); print("  ",{"a":"original","b":"fixed   "}[arm],f"wrong 'not found' {w}/{p} = {w/p:.1%} | wrong 'found' {f}/{z} = {f/z:.1%}")
a,b=rate(out,"a"),rate(out,"b"); d=a[0]/a[1]-b[0]/b[1]; u=b[2]/b[3]-a[2]/a[3]; print(f"MARK 1 fall {d:.1%}: {d>=.15} | MARK 2 rise {u:.1%}: {u<=.10}")
