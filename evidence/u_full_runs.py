"""Test U: full Stateful Swarms runs, original (df49048) against the code in pull request #60 (d2d8fc8). gemini-3.1-flash-lite.
Usage: python u_full_runs.py <CUAD data.zip> <original Swarms copy> <copy with #60> <work folder> plan|dry|run|score
The key comes from the GEMINI_API_KEY environment variable. "run" does one run at a time and picks up where it stopped.

WRITTEN BEFORE ANY OF THESE RUNS (26 Dec 2026)
Contracts: 6, drawn with a fixed seed from the CUAD contracts of 15,000 to 40,000 characters that have at least 4 of the 10 clause types,
at least 2 without, were never used in a full run before (not 87, 260, 266), and where the original lookup returns under 90% of what
"all" should return. So they are contracts the fault can affect, not typical ones. One run per contract and version: 12 runs, 60 clause questions.
MARKS, all 6 contracts pooled:
 1. First verdict for each clause type: at least 6 more right out of 60 with #60.
 2. Clauses that are there, reported FOUND with a long quote that is really in the contract: more with #60.
 3. Safety: absent clauses whose first verdict is FOUND: at most 3 more with #60.
 4. Cost: at most 25% more, counted at list price ($0.25 and $1.50 per million tokens in and out).
Pass = all four. Also reported, with no mark: invented long quotes, calls, seconds, what workers asked for.
Money: at most $0.40 a run and $3.00 in all, failed runs included. A run that ends in an error, at its cap or with no answer is repeated once.
If the second try fails too, that contract is left out for both versions, and we say so. A run stopped by the daily request limit is not a try.
One run each way, so chance plays a part."""
import importlib, json, os, pathlib, random, re, subprocess, sys, threading, time, urllib.error, urllib.request, zipfile

DATA, BEFORE, AFTER, WORK, MODE = sys.argv[1], sys.argv[2], sys.argv[3], pathlib.Path(sys.argv[4]).resolve(), sys.argv[5]
MODEL, PRICE, RUN_CAP, ALL_CAP = "gemini-3.1-flash-lite", (0.25, 1.50), 0.40, 3.00
TYPES = ["Governing Law", "Anti-Assignment", "Cap On Liability", "Audit Rights", "Termination For Convenience", "Insurance", "Exclusivity",
         "Post-Termination Services", "License Grant", "Non-Compete"]
ARMS = {"original": BEFORE, "pr60": AFTER}
DOCS = json.loads(zipfile.ZipFile(DATA).read("CUADv1.json"))["data"]


def contract(i):
    p = DOCS[i]["paragraphs"][0]
    gold = {q["id"].split("__")[-1]: bool(q["answers"]) for q in p["qas"]}
    return p["context"], {t: gold[t] for t in TYPES}


def pick():
    sys.path.insert(0, BEFORE)
    lookup = importlib.import_module("src.swarm.section_index")
    fit = []
    for i in range(len(DOCS)):
        text, gold = contract(i)
        if i in (87, 260, 266) or not 15_000 < len(text) < 40_000 or not 4 <= sum(gold.values()) <= 8:
            continue
        if len(lookup.resolve_section_text(text, lookup.build_section_index(text), "all")) < 0.9 * min(len(text), 24_000):
            fit.append(i)
    return len(fit), random.Random(60).sample(fit, 6)


class Stop(RuntimeError):
    pass


class DailyLimit(BaseException):  # not an Exception, so that Swarms does not catch it and carry on
    pass


class Recorder:
    """Sends every call to Gemini, keeps the prompts, and stops the run before it can pass its cap."""
    def __init__(self, cap, dry):
        self.cap, self.dry, self.prompts, self.lock = cap, dry, [], threading.Lock()
        self.usd = self.held = self.tokens_in = self.tokens_out = 0
        self.stopped = self.daily = False

    def complete(self, prompt, *, max_tokens=8192, temperature=0.05, json_mode=True):
        from src.swarm.models import ModelResult
        worst = (len(prompt) / 3 * PRICE[0] + max_tokens * PRICE[1]) / 1e6
        with self.lock:
            if self.daily:
                raise DailyLimit
            if self.stopped or self.usd + self.held + worst > self.cap:
                self.stopped = True
                raise Stop("money cap reached")
            self.held += worst
            self.prompts.append(prompt)
        tokens, text, start = (0, 0), '{"findings": []}', time.time()
        try:
            if not self.dry:
                tokens, text = self.send(prompt, max_tokens, temperature, json_mode)
        finally:
            with self.lock:
                self.held -= worst
                self.tokens_in += tokens[0]
                self.tokens_out += tokens[1]
                self.usd += (tokens[0] * PRICE[0] + tokens[1] * PRICE[1]) / 1e6
        return ModelResult(text, *tokens, sum(tokens), MODEL, int((time.time() - start) * 1000))

    def send(self, prompt, max_tokens, temperature, json_mode):
        config = {"temperature": temperature, "maxOutputTokens": max_tokens}
        if json_mode:
            config["responseMimeType"] = "application/json"
        body = json.dumps({"contents": [{"parts": [{"text": prompt}]}], "generationConfig": config}).encode()
        for attempt in range(6):
            try:
                r = json.load(urllib.request.urlopen(urllib.request.Request(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent", body,
                    {"Content-Type": "application/json", "x-goog-api-key": os.environ["GEMINI_API_KEY"].strip()}), timeout=120))
                break
            except urllib.error.HTTPError as e:
                said = e.read().decode(errors="replace")
                if e.code == 429 and "PerDay" in said:
                    self.daily = True
                    raise DailyLimit
                if e.code not in (429, 500, 502, 503, 504) or attempt == 5:
                    raise RuntimeError(f"Gemini {e.code}")
                time.sleep(30 if e.code == 429 else 5 * 2 ** attempt)
            except (urllib.error.URLError, TimeoutError, ConnectionError):
                if attempt == 5:
                    raise
                time.sleep(5 * 2 ** attempt)
        used = r.get("usageMetadata", {})
        parts = (r.get("candidates") or [{}])[0].get("content", {}).get("parts", [])
        return ((used.get("promptTokenCount", 0), used.get("candidatesTokenCount", 0) + used.get("thoughtsTokenCount", 0)),
                "".join(p.get("text", "") for p in parts))


def one(i, arm, cap, dry):
    """One full run, in its own process, so that each version of Swarms is loaded on its own."""
    sys.path.insert(0, ARMS[arm])
    import src.swarm as swarm
    from src.swarm.models import Document, Task
    text, gold = contract(i)
    out = WORK / f"{i}_{arm}{'_dry' if dry else ''}"
    out.mkdir(parents=True, exist_ok=True)
    ask = ("Review contract.txt. For each of these clause types, say whether the contract contains it. Give one line per type in the form "
           "'TYPE: FOUND' or 'TYPE: NOT FOUND', then the section number and an exact quote if found. Types: " + "; ".join(TYPES) + ".")
    rec, start, error, answer = Recorder(cap, dry), time.time(), None, ""
    try:
        answer, _ = swarm.run_swarm(Task(instruction=ask, documents=[Document("d", "contract.txt", text)], metadata={}, output_dir=str(out)),
                                    rec, reviewer_caller=rec)
    except DailyLimit:
        error = "daily limit"
    except Exception as e:
        error = f"{type(e).__name__}: {e}"[:300]
    if rec.daily:
        error = "daily limit"
    answer = answer if isinstance(answer, str) else json.dumps(answer)
    result = dict(doc=i, arm=arm, model=MODEL, calls=len(rec.prompts), usd=round(rec.usd, 4), tokens_in=rec.tokens_in,
                  tokens_out=rec.tokens_out, secs=round(time.time() - start), capped=rec.stopped, error=error, chars=len(text), gold=gold)
    (out / "prompts.json").write_text(json.dumps(rec.prompts), encoding="utf8")
    (out / "answer.md").write_text(answer, encoding="utf8")
    (out / "result.json").write_text(json.dumps(result, indent=1), encoding="utf8")


def finished(folder):
    try:
        r = json.loads((folder / "result.json").read_text(encoding="utf8"))
        return r if not r["error"] and not r["capped"] and (folder / "answer.md").stat().st_size > 200 else None
    except FileNotFoundError:
        return None


def spent():
    return sum(json.loads(f.read_text(encoding="utf8"))["usd"] for f in WORK.glob("*/result.json"))


def run(dry=False):
    for i in pick()[1]:
        for arm in ARMS:
            folder = WORK / f"{i}_{arm}{'_dry' if dry else ''}"
            while not finished(folder) and len(list(WORK.glob(f"{folder.name}_failed_*"))) < 2:
                if (folder / "result.json").exists():  # left by a daily stop
                    folder.rename(WORK / f"{folder.name}_stopped_{int(time.time())}")
                cap = min(RUN_CAP, ALL_CAP - spent())
                if cap < 0.2:
                    return print("stopped: total money cap", flush=True)
                subprocess.run([sys.executable, __file__, *sys.argv[1:5], "one", str(i), arm, str(cap), str(int(dry))], stdout=subprocess.DEVNULL)
                r = json.loads((folder / "result.json").read_text(encoding="utf8"))
                print({k: r[k] for k in ("doc", "arm", "calls", "usd", "secs", "capped", "error")}, "spent", round(spent(), 3), flush=True)
                if dry:
                    break
                if r["error"] == "daily limit":
                    return print("stopped: daily request limit. Run again after it resets.", flush=True)
                if not finished(folder):
                    folder.rename(WORK / f"{folder.name}_failed_{int(time.time())}")
    print("all runs done", flush=True)


def score():
    plain = lambda s: " ".join(re.findall(r"[a-z0-9]+", s.lower()))
    long_quote = r"[\"'“‘]([^\"“”\n]{40,}?)[\"'”’](?=[\s.,;)*]|$)"
    total, kept = {}, [i for i in pick()[1] if all(finished(WORK / f"{i}_{arm}") for arm in ARMS)]
    print("contracts with both runs:", kept)
    for arm in ARMS:
        t = total[arm] = dict(right=0, asked=0, proven=0, present=0, false_found=0, absent=0, quotes=0, invented=0, usd=0, calls=0, secs=0)
        for i in kept:
            folder, (text, gold) = WORK / f"{i}_{arm}", contract(i)
            answer, r, source = (folder / "answer.md").read_text(encoding="utf8"), finished(folder), plain(text)
            real = lambda q: all(plain(x) in source for x in re.split(r"\.\.\.|…|\[.*?\]", q) if len(plain(x).split()) > 3)
            quotes, one = [real(q) for q in re.findall(long_quote, answer)], dict.fromkeys(t, 0)
            for name, there in gold.items():
                m = re.search(re.escape(name) + r"\W{0,8}(NOT FOUND|FOUND)", answer, re.I)
                said = bool(m) and m[1].upper() == "FOUND"
                one["right"] += bool(m) and said == there
                one["false_found"] += said and not there
                one["proven"] += there and any(real(q) for x in re.findall(re.escape(name) + r"\W{0,8}FOUND([^\n]*)", answer, re.I)
                                               for q in re.findall(long_quote, x))
            one.update(asked=len(gold), present=sum(gold.values()), absent=len(gold) - sum(gold.values()), quotes=len(quotes),
                       invented=quotes.count(False), usd=r["usd"], calls=r["calls"], secs=r["secs"])
            print(" ", i, arm, one)
            for k in t:
                t[k] = round(t[k] + one[k], 4)
        print(arm, t)
    a, b = total["original"], total["pr60"]
    if kept:
        print("MARK 1", b["right"] - a["right"] >= 6, "| MARK 2", b["proven"] > a["proven"], "| MARK 3", b["false_found"] - a["false_found"] <= 3,
              "| MARK 4", b["usd"] <= 1.25 * a["usd"], "" if len(kept) == 6 else f"| ONLY {len(kept)} OF 6 CONTRACTS, NOT THE FINAL RESULT")


if __name__ == "__main__":
    WORK.mkdir(parents=True, exist_ok=True)
    if MODE == "plan":
        print("fit, picked:", pick())
    elif MODE == "one":
        one(int(sys.argv[6]), sys.argv[7], float(sys.argv[8]), sys.argv[9] == "1")
    elif MODE == "score":
        score()
    else:
        run(dry=MODE == "dry")
