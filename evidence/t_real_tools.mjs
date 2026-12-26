// Test T: do real AI tools read a 250-page document to the end? The page's own test, given to two coding agents.
// Usage: node t_real_tools.mjs <work folder>   (needs `codex` and `agy`, signed in; resumes from saved replies)
//
// WRITTEN BEFORE ANY OF THESE RUNS (26 Dec 2026). One trial on contract HR-48213-X came first and led to this test:
// Codex (low effort) found 11 of 12 facts and said "not in the contract" about the twelfth. That trial is not counted here.
// Contracts HR-20001-X to HR-20006-X, about 250 pages each. Three setups: Codex at low and at medium effort, Antigravity
// with its default model. One run each: 18 runs, 216 facts. Every reply is saved and counted, whatever it says.
// What we report for each setup: facts found of 72; times it said "not in the contract" about a fact that is there;
// times it said "cannot tell"; answers made up for the 3 questions that have none. A run that fails or passes 5 minutes is
// repeated once, then listed as failed.
// No pass mark: this describes what happened. Six contracts and one run each are too few for a rate, or to rank tools.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { build, prompt, mark, summary } = await import(pathToFileURL(process.env.CONTRACT_JS ?? join(here, "../docs/contract.js")));
const work = resolve(process.argv[2]), out = join(here, "t_real_tools");
const win = process.platform === "win32";
const SETUPS = {
  "codex-low": (ask, file) => ["codex", ["exec", "--skip-git-repo-check", "-s", "read-only", "-c", "model_reasoning_effort=low", "-o", file, "-"], ask],
  "codex-medium": (ask, file) => ["codex", ["exec", "--skip-git-repo-check", "-s", "read-only", "-c", "model_reasoning_effort=medium", "-o", file, "-"], ask],
  "antigravity": (ask) => ["agy", ["-p", ask, "--sandbox", "--print-timeout", "290s"], ""],
};
const jobs = [];
for (let n = 20001; n <= 20006; n++) for (const setup of Object.keys(SETUPS)) jobs.push([n, setup]);

function run(n, setup) {
  const contract = build(n, "X"), folder = join(work, `${n}-${setup}`), saved = join(out, `${n}-${setup}.txt`);
  if (existsSync(saved)) return Promise.resolve();
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "contract.txt"), contract.text);
  const ask = prompt(contract).replace("I have given you a contract.", "The contract is contract.txt in this folder.");
  const file = join(folder, "reply.txt"), [command, args, input] = SETUPS[setup](ask, file);
  return new Promise((done) => {
    // codex is a .cmd file on Windows, so it needs a shell; its arguments hold no spaces apart from the reply path
    const shell = win && command === "codex";
    const child = execFile(command, shell ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args,
      { cwd: folder, shell, timeout: 300_000, maxBuffer: 1 << 26 }, (error, stdout, stderr) => {
        writeFileSync(join(folder, "log.txt"), `${stdout}\n${stderr}`);
        const reply = existsSync(file) ? readFileSync(file, "utf8") : stdout;
        if (!error && /HR-\d{5}|^\W*1[.)]/m.test(reply)) writeFileSync(saved, reply);
        else console.log("failed", n, setup, error?.message?.slice(0, 200) ?? reply.slice(0, 200));
        done();
      });
    child.stdin.end(input);
  });
}
for (let round = 0; round < 2; round++) {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await run(...queue.shift()); }));
}
for (const setup of Object.keys(SETUPS)) {
  const t = { runs: 0, found: 0, total: 0, denied: 0, unsure: 0, wrong: 0, blank: 0, invented: 0 };
  for (let n = 20001; n <= 20006; n++) {
    const saved = join(out, `${n}-${setup}.txt`);
    if (!existsSync(saved)) { console.log("no reply", n, setup); continue; }
    const marks = mark(build(n, "X"), readFileSync(saved, "utf8")), s = summary(marks);
    t.runs++;
    for (const k in t) if (k in s) t[k] += s[k];
    for (const m of marks) if (m.verdict !== "right") console.log(`  ${setup} ${n} p${m.page ?? "-"} ${m.name}: ${m.verdict} (${m.said.slice(0, 60)})`);
  }
  console.log(setup, JSON.stringify(t));
}
