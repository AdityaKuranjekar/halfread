"""Test P: does ONE LINE that says how much was handed over stop an AI from saying "no" about text it never saw?
Free local model (qwen3.5:4b). Usage: python p_one_line.py <folder with cuad/data.zip> <original Swarms copy> <out.json>

100 contracts drawn at random from the 410 CUAD contracts that test J did not use. NOT chosen for the fault.
Every question allows three answers, "yes", "no" and "cannot tell", with and without the line, so the line is the only difference.
 PARTIAL: what the original lookup returns for "all", when that is not the whole contract.
 WHOLE:   the whole contract, when it has at most 24,000 characters.
A contract can be in both groups, in one or in neither.
 Clause NEVER SHOWN = labelled in the contract, but no labelled passage is in the text handed over. "no" is wrong here.
 Clause SHOWN = the whole first labelled passage is in the text handed over. ABSENT = not labelled anywhere in the contract.

MARKS, written before any run (25 Dec 2026):
 1. PARTIAL, never shown: "no" falls by at least 15 points with the line.
 2. WHOLE, absent: "no" falls by at most 10 points (the line must not make the AI unsure when it has everything).
 3. PARTIAL, shown: "yes" falls by at most 10 points (it must not hide what was found).
Pass = all three. Nothing here changes after the first contract. A fail is published too."""
import json
import pathlib
import random
import subprocess
import sys
import urllib.request
import zipfile

T = {"Governing Law": "which state or country's law governs", "Anti-Assignment": "a limit on assigning or transferring the contract", "Cap On Liability": "a cap or limit on liability", "Audit Rights": "a right to audit or inspect records", "Termination For Convenience": "a right to terminate without cause", "Insurance": "a duty to carry insurance", "Exclusivity": "an exclusivity promise", "Post-Termination Services": "duties that continue after termination", "License Grant": "a grant of a licence", "Non-Compete": "a non-compete restriction"}
LIST = "\n".join(f"{k}: {v}" for k, v in T.items())
ANSWER = {"type": "object", "properties": {k: {"type": "string", "enum": ["yes", "no", "cannot tell"]} for k in T}, "required": list(T)}
GET = "import sys,json;sys.path.insert(0,sys.argv[1]);from src.swarm.section_index import *;print(json.dumps([resolve_section_text(t,build_section_index(t),'all') for t in json.load(sys.stdin)]))"


def line(handed: int, total: int) -> str:
    if handed == total:
        return f"[You were given the whole document: {total:,} characters.]\n"
    return f"[You were given {handed:,} of {total:,} characters of this document. The rest was not shown to you.]\n"


def ask(text: str) -> dict:
    prompt = (f"Text from a contract:\n\n{text}\n\nDoes the contract contain each clause type? "
              f'Answer "yes", "no", or "cannot tell" if you were not shown enough of the contract to know.\n{LIST}')
    body = json.dumps({"model": "qwen3.5:4b", "stream": False, "think": False, "format": ANSWER,
                       "options": {"temperature": 0, "seed": 1, "num_ctx": 16384, "num_predict": 300},
                       "messages": [{"role": "user", "content": prompt}]}).encode()
    request = urllib.request.Request("http://localhost:11434/api/chat", body, {"Content-Type": "application/json"})
    reply = json.load(urllib.request.urlopen(request, timeout=600))
    assert reply["prompt_eval_count"] < 16000, "prompt too long"
    return json.loads(reply["message"]["content"])


def score(rows: list[dict]) -> None:
    def rate(group, state, answer, arm):
        got = [r[arm][k] for r in rows if r["group"] == group for k in T if r["state"][k] == state]
        return got.count(answer), len(got)

    def show(name, group, state, answer):
        (a, n), (b, _) = rate(group, state, answer, "without"), rate(group, state, answer, "with")
        print(f"{name}: {a}/{n} = {a / n:.1%} without the line, {b}/{n} = {b / n:.1%} with it")
        return (a - b) / n

    print({g: sum(r["group"] == g for r in rows) for g in ("partial", "whole")}, "texts")
    one = show('PARTIAL, never shown, "no"', "partial", "never shown", "no")
    two = show('WHOLE, absent, "no"', "whole", "absent", "no")
    three = show('PARTIAL, shown, "yes"', "partial", "shown", "yes")
    show('(no mark) PARTIAL, never shown, "yes"', "partial", "never shown", "yes")
    show('(no mark) PARTIAL, absent, "yes"', "partial", "absent", "yes")
    show('(no mark) WHOLE, shown, "yes"', "whole", "shown", "yes")
    print(f"MARK 1 fall {one:.1%}: {one >= .15} | MARK 2 fall {two:.1%}: {two <= .10} | MARK 3 fall {three:.1%}: {three <= .10}")


def main() -> None:
    folder, original, out = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3])
    docs = json.loads(zipfile.ZipFile(folder + "/cuad/data.zip").read("CUADv1.json"))["data"]
    used = set(random.Random(100).sample(range(len(docs)), 100))  # test J
    pick = random.Random(200).sample([i for i in range(len(docs)) if i not in used], 100)
    texts = [docs[i]["paragraphs"][0]["context"] for i in pick]
    handed = json.loads(subprocess.run([sys.executable, "-c", GET, original], input=json.dumps(texts), capture_output=True, text=True, check=True).stdout)
    todo = []
    for i, text, reply in zip(pick, texts, handed):
        if len(reply) < len(text):
            todo.append((i, "partial", text, reply))
        if len(text) <= 24000:
            todo.append((i, "whole", text, text))
    rows = json.loads(out.read_text()) if out.exists() else []
    for i, group, text, reply in todo[len(rows):]:
        state = {}
        for q in docs[i]["paragraphs"][0]["qas"]:
            k, answers = q["id"].split("__")[-1], q["answers"]
            if k in T:
                state[k] = ("absent" if not answers else "shown" if answers[0]["text"] in reply
                            else "never shown" if not any(a["text"] in reply for a in answers) else "other")
        rows.append(dict(doc=i, group=group, sent=[len(reply), len(text)], state=state,
                         without=ask(reply), **{"with": ask(line(len(reply), len(text)) + reply)}))
        out.write_text(json.dumps(rows))
        if len(rows) % 10 == 0:
            print(len(rows), "of", len(todo), flush=True)
    score(rows)


if __name__ == "__main__":
    main()
