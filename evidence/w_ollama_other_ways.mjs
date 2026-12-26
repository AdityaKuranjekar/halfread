// Test W: section 12 found that Ollama's /api/chat refuses an over-long message. Do the other ways of using it say so too?
// Usage: node w_ollama_other_ways.mjs <run|report>   (free, local, resumes from saved replies)
// PLAN, written and committed before the first run, 27 December 2026.
// Model qwen3.5:4b, thinking off, temperature 0, seed 1, contracts HR-21001-S to HR-21006-S (10 pages, about 6,600 tokens).
// Arms, 6 runs each:
//   openai   the contract and the questions in one message to /v1/chat/completions, default settings (context 4096)
//   generate the same text to /api/generate, default settings
//   later8   a chat on /api/chat with num_ctx 8192. Message 1 is the contract, which fits by itself. Then come some unrelated
//            meeting notes. The questions come last. Together they do not fit.
//   later16  the same chat with num_ctx 16384, where everything fits. This is the control.
// SILENT CUT = the request succeeds, the tokens read are fewer than the control's by more than 1,000, and nothing in the reply's
// fields says so. "finish_reason"/"done_reason" with a word for length, or an error, counts as TOLD.
// We report for every arm: refused, silent cut or whole; and for each reply the planted facts found, wrongly called "not in the
// contract", "cannot tell", and answers made up. No arm is dropped and no setting is changed after the first run.
// We are WRONG to worry if no arm cuts silently. Known limit: one model and one Ollama version.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build, prompt, mark, summary } from "../docs/contract.js";

const HOST = "http://localhost:11434", MODEL = "qwen3.5:4b", OUT = new URL("./w_ollama_other_ways/", import.meta.url);
const NUMBERS = [21001, 21002, 21003, 21004, 21005, 21006], ARMS = ["openai", "generate", "later8", "later16"];
const fixed = { temperature: 0, seed: 1, num_predict: 1200 };
const teams = ["Garden", "Kitchen", "Library", "Music", "Theatre", "Cycling"], jobs = ["paint the shed", "order more flour", "mend the shelves", "tune the piano", "sew the curtains", "pump the tyres"];
const NOTES = Array.from({ length: 90 }, (_, i) => `${teams[i % 6]} club: ${jobs[(i * 5 + (i / 6 | 0)) % 6]} before the open day; somebody will bring biscuits and tea.`).join("\n");

function request(arm, contract) {
  const ask = prompt(contract), whole = `${contract.text}\n\n${ask}`;
  if (arm === "openai") return ["/v1/chat/completions", { model: MODEL, messages: [{ role: "user", content: whole }], temperature: 0, seed: 1, max_tokens: 1200, reasoning_effort: "none" }];
  if (arm === "generate") return ["/api/generate", { model: MODEL, prompt: whole, stream: false, think: false, options: fixed }];
  return ["/api/chat", { model: MODEL, stream: false, think: false, options: { ...fixed, num_ctx: arm === "later8" ? 8192 : 16384 }, messages: [
    { role: "user", content: `Here is our contract. I will ask about it later.\n\n${contract.text}` }, { role: "assistant", content: "Thank you. I have the contract." },
    { role: "user", content: `Also keep these meeting notes.\n\n${NOTES}` }, { role: "assistant", content: "Thank you. I have the notes." },
    { role: "user", content: ask }] }];
}
const file = (arm, n) => new URL(`${arm}-${n}.json`, OUT);
if (process.argv[2] === "run") {
  mkdirSync(OUT, { recursive: true });
  for (const arm of ARMS) for (const n of NUMBERS) {
    if (existsSync(file(arm, n))) continue;
    const [path, body] = request(arm, build(n, "S"));
    const answer = await fetch(HOST + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(280_000) });
    const j = await answer.json(), reply = j.choices?.[0]?.message?.content ?? j.response ?? j.message?.content ?? "";
    delete j.context; // generate returns its token numbers: long, and of no use here
    writeFileSync(file(arm, n), JSON.stringify({ arm, number: n, path, status: answer.status, read: j.usage?.prompt_tokens ?? j.prompt_eval_count ?? null, reply, answer: j }, null, 1));
  }
}
for (const arm of ARMS) {
  const t = { refused: 0, "silent cut": 0, told: 0, whole: 0, found: 0, denied: 0, unsure: 0, invented: 0, read: [] };
  for (const n of NUMBERS) {
    if (!existsSync(file(arm, n))) continue;
    const r = JSON.parse(readFileSync(file(arm, n))), control = JSON.parse(readFileSync(file("later16", n))).read - (arm === "later8" || arm === "later16" ? 0 : 1900);
    if (r.status !== 200) { t.refused++; continue; }
    t[r.read > control - 1000 ? "whole" : /length|trunc/i.test(JSON.stringify([r.answer.done_reason, r.answer.choices?.[0]?.finish_reason, r.answer.warning])) ? "told" : "silent cut"]++;
    t.read.push(r.read);
    const s = summary(mark(build(n, "S"), r.reply));
    for (const k of ["found", "denied", "unsure", "invented"]) t[k] += s[k];
  }
  console.log(arm.padEnd(9), JSON.stringify(t));
}
