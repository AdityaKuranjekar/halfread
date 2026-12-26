// Test V: the same invented contract, given to a local model through Ollama and to Claude Code.
// Usage: node v_local_and_claude.mjs <work folder> <ollama|claude|report>   (resumes from saved replies)
// Needs Ollama on localhost:11434 with qwen3.5:4b, and `claude`, signed in. No API key is used.
//
// WRITTEN BEFORE ANY COUNTED RUN (26 Dec 2026). One trial came first: `claude -p` with the options below, on a one-line
// note (not a contract), to check which tools it gets. It is not counted. No contract had been sent to either.
//
// Part 1, local model. Question: when a contract is longer than Ollama's context setting, does Ollama cut it without
// telling the user, and what does the model then answer?
// Contracts HR-21001-S to HR-21006-S, about 10 pages each, pasted whole before the questions, in one /api/chat message.
// qwen3.5:4b, think off, temperature 0, seed 1, one request at a time. Two arms:
//   default  num_ctx is not sent
//   large    num_ctx = 16384
// 12 runs, one each. For each we report: prompt_eval_count, the context size in use (GET /api/ps), every field of the API
// reply apart from the text (to see whether anything warns the user), new warning lines in Ollama's own server log, the
// marks, and whether the reply gave the right contract number. In the large arm, prompt_eval_count above the default arm's
// and below 16384 is what shows that all of it was read. If the default does not cut on this version, we say so. We will not
// look for another setting that makes it fail.
//
// Part 2, Claude Code. Contracts HR-20001-X to HR-20006-X, about 250 pages, the same as test T. `claude -p` with haiku and
// with sonnet, default effort: 12 runs, 3 at a time. Each run is in its own folder that holds only contract.txt, with only
// the Read, Grep and Glob tools, and with --safe-mode (no CLAUDE.md, skills, plugins, hooks or MCP servers), --restricted
// (no user or project settings; file tools confined to the folder), auto-memory off and no CLAUDE variables inherited.
// For each model: facts found of 72, "not in the contract" about a fact that is there, "cannot tell", other misses, answers
// made up for the 18 questions that have none. The searches and reads it made are kept, with folder paths removed.
//
// A run that fails, or (Claude) passes 5 minutes, is repeated once, then listed as failed. Every reply that arrives is saved
// and counted, whatever it says. No pass mark: this describes what happened. Six contracts and one run each are too few for
// a rate, or to rank models or tools. A miss gets a cause only if the saved logs show one; otherwise "unknown".
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { build, prompt, mark, summary, identify } = await import(pathToFileURL(join(here, "../docs/contract.js")));
const work = resolve(process.argv[2]), part = process.argv[3], out = join(here, "v_local_and_claude");
mkdirSync(out, { recursive: true });
const clean = (s) => [work, homedir()].reduce((t, p) => [p.replaceAll("\\", "\\\\"), p, p.replaceAll("\\", "/")]
  .reduce((u, form) => u.replaceAll(form + "\\\\", "").replaceAll(form + "\\", "").replaceAll(form + "/", "").replaceAll(form, "."), t), s);
const save = (name, data) => writeFileSync(join(out, name), clean(typeof data === "string" ? data : JSON.stringify(data, null, 1) + "\n"));
const failed = (what) => { console.log("failed", what); appendFileSync(join(out, "failed.txt"), clean(`${what}\n`)); };

const LOCAL = [21001, 21002, 21003, 21004, 21005, 21006], ARMS = { default: undefined, large: 16384 };
const BIG = [20001, 20002, 20003, 20004, 20005, 20006], MODELS = ["haiku", "sonnet"];
const HOST = "http://localhost:11434";
const serverLog = join(process.env.LOCALAPPDATA ?? "", "Ollama", "server.log");
const readLog = () => (existsSync(serverLog) ? readFileSync(serverLog, "utf8") : "");

async function local(n, arm) {
  const name = `ollama-${n}-${arm}.json`;
  if (existsSync(join(out, name))) return;
  const contract = build(n, "S"), ask = `${contract.text}\n\n${prompt(contract)}`;
  const options = { temperature: 0, seed: 1, ...(ARMS[arm] && { num_ctx: ARMS[arm] }) };
  const before = readLog().length;
  try {
    const response = await fetch(`${HOST}/api/chat`, { method: "POST", signal: AbortSignal.timeout(290_000),
      body: JSON.stringify({ model: "qwen3.5:4b", think: false, stream: false, options, messages: [{ role: "user", content: ask }] }) });
    const reply = await response.json();
    if (!response.ok || !reply.message?.content) throw new Error(JSON.stringify(reply).slice(0, 300));
    const ps = await (await fetch(`${HOST}/api/ps`)).json();
    const version = (await (await fetch(`${HOST}/api/version`)).json()).version;
    await new Promise((done) => setTimeout(done, 1000));
    const log = readLog().slice(before).split(/\r?\n/).filter((l) => /level=WARN|truncat(?!ed = 0)/i.test(l));
    const { message, ...rest } = reply;
    save(name, { ollama: version, options, characters: ask.length, context_length: ps.models?.[0]?.context_length,
      api_fields: rest, message_fields: Object.keys(message), server_log: log, reply: message.content });
    console.log("saved", name, reply.prompt_eval_count, ps.models?.[0]?.context_length);
  } catch (error) { failed(`ollama ${n} ${arm}: ${error.message}`); }
}

function claude(n, model) {
  const name = `claude-${n}-${model}`, saved = join(out, `${name}.txt`);
  if (existsSync(saved)) return Promise.resolve();
  const contract = build(n, "X"), folder = join(work, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "contract.txt"), contract.text);
  const ask = prompt(contract).replace("I have given you a contract.", "The contract is contract.txt in this folder.");
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|AI_AGENT)/i.test(k)));
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1";
  const args = ["-p", "--safe-mode", "--restricted", "--strict-mcp-config", "--setting-sources", "", "--tools", "Read,Grep,Glob",
    "--no-session-persistence", "--permission-prompts", "none", "--model", model, "--output-format", "stream-json", "--verbose"];
  const started = Date.now();
  return new Promise((done) => {
    const child = execFile("claude", args, { cwd: folder, env, timeout: 300_000, maxBuffer: 1 << 27 }, (error, stdout, stderr) => {
      writeFileSync(join(folder, "log.jsonl"), `${stdout}\n${stderr}`);
      const events = stdout.split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      const init = events.find((e) => e.subtype === "init"), result = events.find((e) => e.type === "result");
      const reply = result?.result ?? "";
      if (!error && result?.subtype === "success" && !result.is_error && /HR-\d{5}|^\W*1[.)]/m.test(reply)) {
        const calls = events.filter((e) => e.type === "assistant").flatMap((e) => e.message.content)
          .filter((c) => c.type === "tool_use").map((c) => ({ tool: c.name, input: c.input }));
        save(`${name}.json`, { version: init?.claude_code_version, model: init?.model, tools: init?.tools,
          mcp_servers: init?.mcp_servers, memory_paths: init?.memory_paths ?? null, seconds: Math.round((Date.now() - started) / 1000),
          turns: result.num_turns, permission_denials: result.permission_denials?.length, calls });
        save(`${name}.txt`, reply);
        console.log("saved", name);
      } else failed(`${name}: ${error?.killed ? "passed 5 minutes" : (result?.result ?? error?.message ?? "no reply").slice(0, 300)}`);
      done();
    });
    child.stdin.end(ask);
  });
}

async function all(jobs, width, run) {
  for (let round = 0; round < 2; round++) {
    const queue = [...jobs];
    await Promise.all(Array.from({ length: width }, async () => { while (queue.length) await run(...queue.shift()); }));
  }
}

function table(label, runs) {
  const t = { runs: 0, found: 0, total: 0, denied: 0, unsure: 0, wrong: 0, blank: 0, invented: 0, number: 0 };
  for (const [n, size, reply, note] of runs) {
    const contract = build(n, size), marks = mark(contract, reply), s = summary(marks), id = identify(reply);
    t.runs++;
    if (id?.number === n) t.number++;
    for (const k in t) if (k in s) t[k] += s[k];
    console.log(`${label} ${n}: found ${s.found}/${s.total}, made up ${s.invented}, number ${id ? id.number : "none"} ${note}`);
    for (const m of marks) if (m.verdict !== "right") console.log(`    p${m.page ?? "-"} of ${contract.pages} ${m.name}: ${m.verdict} (${m.said.slice(0, 80)})`);
  }
  console.log(label, JSON.stringify(t));
}

if (part === "ollama") await all(Object.keys(ARMS).flatMap((arm) => LOCAL.map((n) => [n, arm])), 1, local);
if (part === "claude") await all(BIG.flatMap((n) => MODELS.map((m) => [n, m])), 3, claude);
if (part === "report") {
  for (const arm of Object.keys(ARMS)) table(`ollama ${arm}`, LOCAL.filter((n) => existsSync(join(out, `ollama-${n}-${arm}.json`))).map((n) => {
    const r = JSON.parse(readFileSync(join(out, `ollama-${n}-${arm}.json`), "utf8"));
    return [n, "S", r.reply, `| chars ${r.characters} prompt_eval_count ${r.api_fields.prompt_eval_count} context ${r.context_length} done ${r.api_fields.done_reason} log lines ${r.server_log.length}`];
  }));
  for (const model of MODELS) table(`claude ${model}`, BIG.filter((n) => existsSync(join(out, `claude-${n}-${model}.txt`))).map((n) => {
    const r = JSON.parse(readFileSync(join(out, `claude-${n}-${model}.json`), "utf8"));
    return [n, "X", readFileSync(join(out, `claude-${n}-${model}.txt`), "utf8"), `| ${r.model} ${r.seconds}s turns ${r.turns} calls ${r.calls.length}`];
  }));
}
