import { build, prompt, identify, mark, summary, gone } from "./contract.js";
import { mascot } from "./mascot.js";
import { toDocx } from "./docx.js";

const $ = (id) => document.getElementById(id);
const fresh = () => 10000 + Math.floor(Math.random() * 90000);
const SITE = "https://adityakuranjekar.github.io/halfread/test.html";
const KEEP = "halfread-contract";
// The number is kept so that a tab the phone reloaded still shows and marks the same contract.
function kept() {
  try {
    const m = /^(\d{5})-([SLX])$/.exec(localStorage.getItem(KEEP));
    return m && build(Number(m[1]), m[2]);
  } catch { return null; }
}
let contract = kept() ?? build(fresh(), "L");

function use(next) {
  contract = next;
  try { localStorage.setItem(KEEP, contract.id.slice(3)); } catch { /* private window: it lasts until a reload */ }
  for (const radio of document.querySelectorAll("[name=size]")) radio.checked = radio.value === contract.size;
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
  $("which").textContent = `Downloading ${link.download}. Now attach it in your AI chat.`;
}
$("download").addEventListener("click", () => save(toDocx(contract.text), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"));
$("text").addEventListener("click", () => save(contract.text, "text/plain", "txt"));

// On a phone the share sheet can hand the file straight to the AI's app
const textFile = () => new File([contract.text], `contract-${contract.id}.txt`, { type: "text/plain" });
if (globalThis.matchMedia?.("(pointer: coarse)").matches && navigator.canShare?.({ files: [textFile()] })) $("file").hidden = false;
$("file").addEventListener("click", () => navigator.share({ files: [textFile()] }).catch((e) => {
  if (e.name !== "AbortError") $("which").textContent = "Sharing did not work here. Use a download button instead.";
}));

async function copy(text, status, done) {
  try {
    await navigator.clipboard.writeText(text);
    $(status).textContent = done;
  } catch {
    $(status).textContent = "Your browser blocked copying. Select the text and copy it by hand.";
    if (status === "copied") $("prompt").parentElement.open = true;
  }
}
$("copy").addEventListener("click", () => copy(prompt(contract), "copied", "Copied. Paste them into the chat with the file, and send."));
if (navigator.clipboard?.readText) $("clip").hidden = false;
$("clip").addEventListener("click", async () => {
  const text = await navigator.clipboard.readText().catch(() => "");
  if (text) $("reply").value = text;
  $("trouble").textContent = text ? "" : "Nothing was pasted. Press and hold in the box, or press Ctrl+V.";
  $("trouble").hidden = !!text;
  $(text ? "mark" : "reply").focus();
});

const VERDICT = { right: "Right", denied: "Said it isn’t there", wrong: "Wrong", unsure: "Said it can’t tell", blank: "No answer" };
const times = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function headline(s, marks) {
  const made = s.invented ? `It also gave an answer to ${times(s.invented, "question", "questions")} the contract does not answer.` : "";
  if (s.found === s.total) return s.invented
    ? ["Your AI found every fact, then made something up", `It found all ${s.total} facts, but gave an answer to ${times(s.invented, "question", "questions")} the contract does not answer.`, "fooled"]
    : ["Your AI found every fact", `It found all ${s.total} facts, which are spread across the whole contract${s.skipped ? `. It left ${times(s.skipped, "question", "questions")} without an answer.` : ", and made nothing up."}`, "proud"];
  const wrongNo = s.denied ? `${s.denied === 1 ? "Once" : `${s.denied} times`} it said something isn’t in the contract, and it is.` : "";
  const honest = s.unsure && !s.denied && !s.wrong ? "It said so instead of guessing, which is what you want." : "";
  const join = (...parts) => parts.filter(Boolean).join(" ");
  const mood = s.denied || s.wrong || s.invented ? "shocked" : "calm";
  if (s.cutAfter) return [`Your AI found nothing after page ${s.cutAfter}`, join(`It found ${s.found} of ${s.total} facts, and every miss comes after that page.`, wrongNo, honest, made), mood];
  const one = s.denied === 1 && s.found === s.total - 1 && marks.find((m) => m.verdict === "denied");
  if (one) return [`It said “not there”. It was on page ${one.page}.`, join(`It found the other ${s.found} facts. Had this been your contract, would you have checked that one?`, made), "shocked"];
  return [`Your AI found ${s.found} of ${s.total} facts`, join(wrongNo, honest, s.wrong ? `It gave ${times(s.wrong, "wrong answer", "wrong answers")}.` : "", made), mood];
}

function advice(s) {
  if (s.denied || s.wrong || s.invented) return [
    s.denied ? "Before you rely on a “not found”, open the document and search for the clause yourself, in more than one wording." : "Check every number and name that matters against the document itself.",
    "Ask the AI again about one section at a time, and ask it to quote the words it relied on.",
    "Ask whoever sells or runs the tool: “Does it read the whole file? If not, does it say so?”",
  ];
  if (s.found < s.total) return ["Ask the AI again about one section at a time.", "Try the 10-page contract too, and see whether it does better."];
  return ["Try the 250-page contract, or talk about something else first and then send the questions.", "Test the other AI you use."];
}

// What gets pasted into a chat or a post: a filled square for each fact found, in page order
function shareText({ s, marks, pages }) {
  const name = $("ai").value.replace(/\s+/g, " ").trim().slice(0, 40);
  return [
    `I tested ${name || "my AI"} with halfread, using a made-up ${pages}-page contract with ${s.total} facts in it.`,
    marks.map((m) => (m.verdict === "right" ? "■" : "□")).join(""),
    [`It found ${s.found} of ${s.total}.`,
      s.cutAfter ? `Nothing after page ${s.cutAfter}.` : "",
      s.denied ? `It said “not in the contract” about ${times(s.denied, "fact", "facts")} that ${s.denied === 1 ? "is" : "are"} there.` : "",
      s.invented ? `It made up ${times(s.invented, "answer", "answers")}.` : ""].filter(Boolean).join(" "),
    "A filled square is a fact it found, from the first page to the last.",
    `Try yours: ${SITE}`,
  ].join("\n");
}

let result = null;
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
  $("advice").replaceChildren(...advice(s).map((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    return li;
  }));
  $("last").textContent = `Page ${target.pages}`;
  const real = marks.filter((m) => m.answer).sort((a, b) => a.at - b.at);
  $("track").setAttribute("aria-label", real.map((m) => `Page ${m.page}: ${VERDICT[m.verdict]}`).join(". "));
  // one square for each page; when two facts share a page, the worse verdict is drawn
  const rank = ["right", "blank", "unsure", "wrong", "denied"];
  const squares = Array.from({ length: target.pages }, () => document.createElement("i"));
  for (const m of real) {
    const i = squares[m.page - 1], words = `Page ${m.page}, ${m.name}: ${VERDICT[m.verdict]}`;
    i.title = i.title ? `${i.title}. ${words}` : words;
    if (rank.indexOf(m.verdict) > rank.indexOf(i.className)) i.className = m.verdict;
  }
  $("track").setAttribute("style", `--cols: ${Math.ceil(target.pages / (target.pages > 200 ? 9 : target.pages > 50 ? 5 : 1))}`);
  $("track").replaceChildren(...squares);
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
    cell("td", m.verdict === "right" ? said : `${VERDICT[m.verdict]}${said && m.verdict !== "denied" ? `: ${said}` : ""}`, m.verdict === "right" ? "ok" : m.verdict === "unsure" || m.verdict === "blank" ? "" : "bad");
    return row;
  }));
  result = { s, marks: real, pages: target.pages };
  $("preview").textContent = shareText(result);
  $("sharing").hidden = !!from; // the example is not the visitor's own result, so it is not theirs to share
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
  if (problem) {
    $("reply").setAttribute("aria-invalid", "true");
    $("reply").focus();
  } else {
    $("reply").removeAttribute("aria-invalid");
    show(reply, target);
  }
});
const copyResult = () => copy(shareText(result), "shared", "Copied. Paste it wherever you like.");
$("ai").addEventListener("input", () => { if (result) $("preview").textContent = shareText(result); });
$("share").addEventListener("click", copyResult);
if (navigator.share) $("send").hidden = false;
$("send").addEventListener("click", async () => {
  try {
    await navigator.share({ text: shareText(result) });
  } catch (e) {
    if (e.name !== "AbortError") await copyResult();
  }
});

const note = () => $("confused").value.trim();
$("confused").addEventListener("input", () => {
  $("issue").href = `https://github.com/AdityaKuranjekar/halfread/issues/new?${new URLSearchParams({ title: "Confusing on the test page", body: note() })}`;
});
$("note").addEventListener("click", () => {
  if (note()) copy(note(), "noted", "Copied.");
  else $("noted").textContent = "Write a line first.";
});
$("again").addEventListener("click", () => {
  $("reply").value = "";
  $("outcome").hidden = true;
  $("ai").value = "";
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
