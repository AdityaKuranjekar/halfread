"""Test M: first reading pass, original rule against first_pass_ranges, all 510 CUAD contracts. No AI calls.
Usage: python m_first_pass.py <scratchpad with cuad/data.zip> <fixed Swarms copy>"""
import sys,json,zipfile
sys.path.insert(0,sys.argv[2])
from src.swarm.section_index import build_section_index,first_pass_ranges
C,O=24000,2000
def calls(n):
    k=o=0
    if n<=C: return 1
    while o<n: k+=1; o+=C-O
    return k
docs=json.loads(zipfile.ZipFile(sys.argv[1]+"/cuad/data.zip").read("CUADv1.json"))["data"]; tot=a=b=ca=cb=gap=0
for d in docs:
    t=d["paragraphs"][0]["context"]; ix=build_section_index(t); r=first_pass_ranges(t,ix); tot+=len(t)
    for s in ix.sections:
        if s.level<=2 and len(t[s.start_char:s.end_char].strip())>=50: n=min(s.end_char,len(t))-s.start_char; a+=n; ca+=calls(n)
    for s in r: b+=s.end_char-s.start_char; cb+=calls(s.end_char-s.start_char)
    gap+=not(r[0].start_char==0 and r[-1].end_char==len(t) and all(x.end_char==y.start_char for x,y in zip(r,r[1:])))
print(f"text sent: original {a/tot:.1%}, fixed {b/tot:.1%} | reading calls {ca} -> {cb} (+{cb/ca-1:.0%}) | contracts with a gap {gap} of {len(docs)}")
