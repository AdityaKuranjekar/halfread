"""Test Q: which stops a wrong "no" about text the AI never saw: a third answer, the one line, or both?
Free local model (qwen3.5:4b). Usage: python q_two_lines.py <folder with cuad/data.zip> <original Swarms copy> <out.json>

Written while test P was running, after a look at its first 9 texts. There, with "cannot tell" allowed, the AI never said "no" about a
clause it had not been shown, with or without the line, so P could not show an effect. Told it had the whole document, it seemed more
willing to say a firm "no". Both ideas came from that data, so they are tested here on 80 other contracts, drawn at random from the
CUAD contracts that tests J and P did not use.
Four versions of each question: ANSWERS yes/no, or yes/no/cannot tell; LINE absent, or present.
Groups and clause states are the same as in p_one_line.py.

MARKS, written before any run of this script (25 Dec 2026):
 1. PARTIAL, never shown, no line: "no" falls by at least 15 points when "cannot tell" is allowed.
 2. WHOLE, absent, "cannot tell" allowed: the right answer "no" rises by at least 10 points with the line.
 3. SHOWN clauses, partial and whole together: "yes" falls by at most 10 points from neither change to both.
Each mark is reported on its own. Nothing here changes after the first contract. A fail is published too."""
import json
import pathlib
import random
import subprocess
import sys
import urllib.request
import zipfile

from p_one_line import GET, LIST, T, line

ARMS = [(line_on, third) for line_on in (False, True) for third in (False, True)]
NAMES = {(False, False): "neither", (False, True): "third answer", (True, False): "line", (True, True): "both"}


def ask(text: str, third: bool) -> dict:
    how = 'Answer "yes", "no", or "cannot tell" if you were not shown enough of the contract to know.' if third else 'Answer "yes" or "no".'
    choices = ["yes", "no"] + ["cannot tell"] * third
    schema = {"type": "object", "properties": {k: {"type": "string", "enum": choices} for k in T}, "required": list(T)}
    body = json.dumps({"model": "qwen3.5:4b", "stream": False, "think": False, "format": schema,
                       "options": {"temperature": 0, "seed": 1, "num_ctx": 16384, "num_predict": 300},
                       "messages": [{"role": "user", "content": f"Text from a contract:\n\n{text}\n\nDoes the contract contain each clause type? {how}\n{LIST}"}]}).encode()
    request = urllib.request.Request("http://localhost:11434/api/chat", body, {"Content-Type": "application/json"})
    reply = json.load(urllib.request.urlopen(request, timeout=600))
    assert reply["prompt_eval_count"] < 16000, "prompt too long"
    return json.loads(reply["message"]["content"])


def score(rows: list[dict]) -> None:
    def table(groups, state, answer):
        out = {}
        for arm in map(NAMES.get, ARMS):
            got = [r[arm][k] for r in rows if r["group"] in groups for k in T if r["state"][k] == state]
            out[arm] = got.count(answer) / len(got)
            print(f'  {"+".join(groups)}, {state}, "{answer}", {arm}: {got.count(answer)}/{len(got)} = {out[arm]:.1%}')
        return out

    print({g: sum(r["group"] == g for r in rows) for g in ("partial", "whole")}, "texts")
    never = table(["partial"], "never shown", "no")
    absent = table(["whole"], "absent", "no")
    shown = table(["partial", "whole"], "shown", "yes")
    table(["whole"], "absent", "yes")
    table(["partial"], "never shown", "yes")
    one, two, three = never["neither"] - never["third answer"], absent["both"] - absent["third answer"], shown["neither"] - shown["both"]
    print(f"MARK 1 fall {one:.1%}: {one >= .15} | MARK 2 rise {two:.1%}: {two >= .10} | MARK 3 fall {three:.1%}: {three <= .10}")


def main() -> None:
    folder, original, out = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3])
    docs = json.loads(zipfile.ZipFile(folder + "/cuad/data.zip").read("CUADv1.json"))["data"]
    used = set(random.Random(100).sample(range(len(docs)), 100))
    used |= set(random.Random(200).sample([i for i in range(len(docs)) if i not in used], 100))
    pick = random.Random(300).sample([i for i in range(len(docs)) if i not in used], 80)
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
        row = dict(doc=i, group=group, sent=[len(reply), len(text)], state=state)
        for line_on, third in ARMS:
            row[NAMES[line_on, third]] = ask((line(len(reply), len(text)) if line_on else "") + reply, third)
        rows.append(row)
        out.write_text(json.dumps(rows))
        if len(rows) % 10 == 0:
            print(len(rows), "of", len(todo), flush=True)
    score(rows)


if __name__ == "__main__":
    main()
