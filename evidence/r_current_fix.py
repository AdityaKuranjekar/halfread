"""Test R: test J again, with the CURRENT version of the fix (pull request #60). J used the first version.
Usage: python r_current_fix.py <scratchpad with cuad/data.zip> <original Swarms copy> <fixed Swarms copy> <out.json>
Same 100 contracts, same request ("all"), same question, same model and settings, same two marks as j_random.py: they are read from that file.
The original lookup has not changed, so J's saved answers for it (j_results.json) are used again, but only if 10 of them, chosen at random
(seed 10) and asked again first, come out exactly the same. If any one differs, the original arm is asked again for all 100.
The check is saved in <out>.recheck.json. Where both lookups return the same text, one answer is used for both, as in J.
MARKS, written before this run (26 Dec 2026), the same as test J:
 1. Wrong "not found" on present clauses falls by at least 15 points with the fix.
 2. Wrong "found" on absent clauses rises by at most 10 points.
Pass = both. If mark 1 falls by under 5 points, the fault does not matter for answers here and we say so. No changes after the first contract."""
import sys,json,random,zipfile,subprocess,pathlib,hashlib,urllib.request
S,A,B,OUT=sys.argv[1:5]; OUT=pathlib.Path(OUT); HERE=pathlib.Path(__file__).parent
FIX="c5f0a87fb4fcc9c543a25946c59c922fa0d76962202c9719e1c566a8fa632848"  # sha256 of the fixed section_index.py, LF line ends
assert hashlib.sha256(pathlib.Path(B,"src/swarm/section_index.py").read_bytes().replace(b"\r\n",b"\n")).hexdigest()==FIX,"not the fix this test is for"
# T, F, LIST, ask(), GET and rate() are run from j_random.py's own lines, so they cannot drift
J=(HERE/"j_random.py").read_text(encoding="utf-8")
assert hashlib.sha256((HERE/"j_random.py").read_bytes()).hexdigest()==(HERE/"j_random.sha256").read_text().split()[0]
def block(start,end): i=J.index(start); return J[i:J.index(end,i)]
exec(block("T={","docs=json.loads")+block("GET=","texts=json.dumps")+block("F={",'out=json.load(open(OUT))')+block("def rate(","for name,rows in"))
docs=json.loads(zipfile.ZipFile(S+"/cuad/data.zip").read("CUADv1.json"))["data"]; pick=random.Random(100).sample(range(len(docs)),100)
texts=json.dumps([docs[i]["paragraphs"][0]["context"] for i in pick]); give=[json.loads(subprocess.run([sys.executable,"-c",GET,r],input=texts,capture_output=True,text=True,check=True).stdout) for r in(A,B)]
old=json.loads((HERE/"j_results.json").read_text(encoding="utf-8"))
assert [r["doc"] for r in old]==pick and [r["sent"][0] for r in old]==[len(x) for x in give[0]],"the original arm no longer sends what J sent"
CHECK=OUT.with_suffix(".recheck.json")
if not CHECK.exists():
    tag=json.load(urllib.request.urlopen("http://localhost:11434/api/tags"))["models"]
    rows=[]
    for n in sorted(random.Random(10).sample(range(100),10)):
        now=ask(give[0][n]); rows.append(dict(doc=pick[n],same=now==old[n]["a"],again=now)); print("recheck",len(rows),rows[-1]["same"],flush=True)
    CHECK.write_text(json.dumps(dict(model=[m for m in tag if m["name"]=="qwen3.5:4b"][0]["digest"],matched=sum(r["same"] for r in rows),rows=rows)))
reuse=json.loads(CHECK.read_text())["matched"]==10
print("original arm:","saved answers reused" if reuse else "asked again",flush=True)
out=json.loads(OUT.read_text()) if OUT.exists() else []
for n,i in enumerate(pick):
    if n<len(out): continue
    a,b=give[0][n],give[1][n]; ra=old[n]["a"] if reuse else ask(a); rb=ra if a==b else ask(b)
    out.append(dict(doc=i,same=a==b,sent=[len(a),len(b)],gold=old[n]["gold"],a=ra,b=rb)); OUT.write_text(json.dumps(out))
    if n%10==9: print(n+1,"done",flush=True)
for name,rows in(("ALL 100",out),("only where the text differed",[r for r in out if not r["same"]])):
    print(name,len(rows))
    for arm in"ab": w,p,f,z=rate(rows,arm); print("  ",{"a":"original","b":"fixed   "}[arm],f"wrong 'not found' {w}/{p} = {w/p:.1%} | wrong 'found' {f}/{z} = {f/z:.1%}")
a,b=rate(out,"a"),rate(out,"b"); d=a[0]/a[1]-b[0]/b[1]; u=b[2]/b[3]-a[2]/a[3]; print(f"MARK 1 fall {d:.1%}: {d>=.15} | MARK 2 rise {u:.1%}: {u<=.10}")
