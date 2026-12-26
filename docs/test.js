import { build, prompt, identify, mark, summary, gone } from "./contract.js";
import { mascot } from "./mascot.js";
import { toDocx } from "./docx.js";

const $ = (id) => document.getElementById(id);
const fresh = () => 10000 + Math.floor(Math.random() * 90000);
let contract = build(fresh(), "L");

function use(next) {
  contract = next;
  $("prompt").textContent = prompt(contract);
  $("which").textContent = `${contract.pages} pages, contract ${contract.id}`;
}
for (const radio of document.querySelectorAll("[name=size]")) {
  radio.addEventListener("change", () => use(build(fresh(), radio.value)));
}
function save(data, type, ending) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = `contract-${contract.id}.${ending}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
$("download").addEventListener("click", () => save(toDocx(contract.text), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"));
$("text").addEventListener("click", () => save(contract.text, "text/plain", "txt"));

async function copy(text, status, done) {
  try {
    await navigator.clipboard.writeText(text);
    $(status).textContent = done;
  } catch {
    $(status).textContent = "Your browser blocked copying. Select the text and copy it by hand.";
    if (status === "copied") $("prompt").parentElement.open = true;
  }
}
$("copy").addEventListener("click", () => copy(prompt(contract), "copied", `Copied, for contract ${contract.id}.`));

const VERDICT = { right: "Right", denied: "Said it isn’t there", wrong: "Wrong", unsure: "Said it can’t tell", blank: "No answer" };
const times = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function headline(s, marks) {
  if (s.found === s.total) return s.invented
    ? ["It read to the end, then made something up", `It found all ${s.total} facts, but gave an answer to ${times(s.invented, "question", "questions")} the contract does not answer.`, "fooled"]
    : ["It read to the end", `It found all ${s.total} facts, from the first page to the last, and made nothing up.`, "proud"];
  const wrongNo = s.denied ? `${s.denied === 1 ? "Once" : `${s.denied} times`} it said something isn’t in the contract, and it is.` : "";
  const honest = s.unsure && !s.denied && !s.wrong ? "It said so instead of guessing, which is what you want." : "";
  if (s.cutAfter) return [`Nothing after page ${s.cutAfter}`, `It found ${s.found} of ${s.total} facts, and every miss comes after that page. ${wrongNo}${honest}`, s.denied || s.wrong ? "shocked" : "calm"];
  const one = s.denied === 1 && s.found === s.total - 1 && marks.find((m) => m.verdict === "denied");
  if (one) return [`It said “not there”. It was on page ${one.page}.`, `It found the other ${s.found} facts. Had this been your contract, would you have checked that one?`, "shocked"];
  return [`It found ${s.found} of ${s.total} facts`, `${wrongNo}${honest}${s.wrong ? ` It gave ${times(s.wrong, "wrong answer", "wrong answers")}.` : ""}`.trim(), s.denied || s.wrong ? "shocked" : "calm"];
}

let result = "";
function show(reply, target, from = "", why = "") {
  const marks = mark(target, reply);
  const s = summary(marks);
  const [title, meaning, mood] = headline(s, marks);
  mascot($("half"), mood);
  $("headline").textContent = title;
  $("meaning").textContent = meaning;
  $("from").textContent = from;
  $("from").hidden = !from;
  $("why").textContent = why;
  $("why").hidden = !why;
  $("next").hidden = !marks.some((m) => m.verdict === "denied" || m.verdict === "wrong");
  $("last").textContent = `Page ${target.pages}`;
  const real = marks.filter((m) => m.answer).sort((a, b) => a.at - b.at);
  $("track").setAttribute("aria-label", real.map((m) => `Page ${m.page}: ${VERDICT[m.verdict]}`).join(". "));
  $("track").replaceChildren(...real.map((m) => {
    const i = document.createElement("i");
    i.className = m.verdict;
    i.style.left = `${m.at * 100}%`;
    i.title = `Page ${m.page}, ${m.name}: ${VERDICT[m.verdict]}`;
    return i;
  }));
  $("rows").replaceChildren(...[...real, ...marks.filter((m) => !m.answer)].map((m) => {
    const row = document.createElement("tr");
    const cell = (tag, text, className = "") => {
      const c = document.createElement(tag);
      c.textContent = text;
      c.className = className;
      row.append(c);
    };
    cell("td", m.page ?? "None");
    cell("th", m.name);
    row.lastChild.scope = "row";
    cell("td", m.answer ?? "Not there");
    const said = m.said.length > 90 ? `${m.said.slice(0, 90)}…` : m.said;
    cell("td", m.verdict === "right" ? said : `${VERDICT[m.verdict]}${said ? `: ${said}` : ""}`, m.verdict === "right" ? "ok" : m.verdict === "unsure" || m.verdict === "blank" ? "" : "bad");
    return row;
  }));
  result = `I gave an AI a ${target.pages}-page contract and asked about 12 facts in it.\nFound: ${s.found} of ${s.total}. Said "not in the contract" about things that are there: ${s.denied}.${s.cutAfter ? `\nNothing after page ${s.cutAfter}.` : ""}\nTry yours: https://adityakuranjekar.github.io/halfread/test.html`;
  $("shared").textContent = "";
  $("outcome").hidden = false;
  $("outcome").focus({ preventScroll: true });
  $("outcome").scrollIntoView({ block: "start" });
}

$("mark").addEventListener("click", () => {
  const reply = $("reply").value;
  const id = identify(reply);
  const target = id ? build(id.number, id.size) : contract;
  const marks = mark(target, reply);
  const problem = !reply.trim() ? "Paste the AI’s answer first."
    : marks.every((m) => m.verdict === "blank") && gone(reply) ? "It says the facts are not there, or that it has no contract. The contract holds 12 of them, so it may never have received the contract, or may have dropped it from a long chat. Ask it which contract it was given."
    : marks.every((m) => m.verdict === "blank") ? "No numbered answers found. Paste the whole reply, with lines such as “1. Oregon”."
    : !id && !marks.some((m) => m.answer && m.verdict === "right") ? `The contract number is missing from the answer, and nothing in it fits contract ${contract.id}. Add the number from the first page (such as HR-48213-L) on a line above the answers.`
    : "";
  $("trouble").textContent = problem;
  $("trouble").hidden = !problem;
  $("outcome").hidden = true;
  if (!problem) show(reply, target);
});
$("share").addEventListener("click", () => copy(result, "shared", "Copied. Add the name of the AI before you post it."));
$("again").addEventListener("click", () => {
  $("reply").value = "";
  $("outcome").hidden = true;
  use(build(fresh(), contract.size));
  $("download").focus();
  scrollTo({ top: 0 });
});

async function example() {
  const r = await fetch("example-run.json").catch(() => null);
  if (!r?.ok) {
    $("trouble").textContent = "The example did not load. Reload the page to try again.";
    $("trouble").hidden = false;
    return;
  }
  const run = await r.json();
  const id = identify(run.contract);
  $("trouble").hidden = true;
  show(run.reply, build(id.number, id.size), run.from, run.why);
}
$("example").addEventListener("click", example);
use(contract);
if (location.hash === "#example") example();
