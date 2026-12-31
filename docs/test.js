import { build, prompt, identify, mark, summary, gone } from "./contract.js";
import { mascot } from "./mascot.js";
import { toDocx } from "./docx.js";
import { stepper } from "./steps.js";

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

const NOMINAL = { S: 10, L: 100, X: 250 };
function use(next) {
  contract = next;
  try { localStorage.setItem(KEEP, contract.id.slice(3)); } catch { /* private window: it lasts until a reload */ }
  for (const radio of document.querySelectorAll("[name=size]")) radio.checked = radio.value === contract.size;
  $("prompt").textContent = prompt(contract);
  $("which").textContent = `${contract.pages} pages, contract ${contract.id}`;
  $("size").textContent = `${NOMINAL[contract.size]} pages`;
  $("download").setAttribute("aria-label", `Download the ${NOMINAL[contract.size]}-page contract as a Word file`);
}
const steps = stepper($, ["give", "ask", "paste"], { key: "halfread-step" });
for (const radio of document.querySelectorAll("[name=size]")) {
  radio.addEventListener("change", () => {
    use(build(fresh(), radio.value));
    $("picked").textContent = `${NOMINAL[radio.value]} pages selected.`;
  });
}
// shown only when something went wrong; otherwise the line is for screen readers
function tell(words, wrong = false) {
  $("which").className = wrong ? "note said" : "sr";
  $("which").textContent = words;
}
function save(make, type, ending) {
  try {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([make()], { type }));
    link.download = `contract-${contract.id}.${ending}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    tell(`Download started for ${link.download}.`);
    steps.done(0);
  } catch {
    tell("Couldn’t download the file. Try plain text.", true);
  }
}
$("download").addEventListener("click", () => save(() => toDocx(contract.text), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"));
$("text").addEventListener("click", () => save(() => contract.text, "text/plain", "txt"));
$("close").addEventListener("click", () => { $("options").open = false; });
$("ask-back").addEventListener("click", () => steps.go(0));
$("paste-back").addEventListener("click", () => steps.go(1));

// On a phone the share sheet can hand the file straight to the AI's app
const textFile = () => new File([contract.text], `contract-${contract.id}.txt`, { type: "text/plain" });
if (globalThis.matchMedia?.("(pointer: coarse)").matches && navigator.canShare?.({ files: [textFile()] })) $("file").hidden = false;
$("file").addEventListener("click", () => navigator.share({ files: [textFile()] }).then(() => steps.done(0), (e) => {
  if (e.name !== "AbortError") tell("Couldn’t send the file. Download it instead.", true);
}));

async function copy(text, status, done) {
  try {
    await navigator.clipboard.writeText(text);
    $(status).textContent = done;
    return true;
  } catch {
    $(status).textContent = status === "copied" ? "Select the questions below and copy them."
      : status === "followup-copied" ? "Select the question above and copy it."
      : "Select the result and copy it.";
    if (status === "copied") $("prompt").parentElement.open = true;
  }
}
$("copy").addEventListener("click", async () => {
  if (await copy(prompt(contract), "copied", "")) steps.done(1);
});
$("copied-them").addEventListener("click", () => steps.go(2)); // for a copy made by hand
if (navigator.clipboard?.readText) $("clip").hidden = false;
$("clip").addEventListener("click", async () => {
  const text = await navigator.clipboard.readText().catch(() => "");
  if (text) $("reply").value = text;
  $("trouble").textContent = text ? "" : "Tap inside the box and choose Paste.";
  $("trouble").hidden = !!text;
  $(text ? "mark" : "reply").focus();
});

const VERDICT = { right: "Found", denied: "Said it wasn’t there", wrong: "Wrong answer", unsure: "Couldn’t tell", blank: "No answer" };
const times = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const clip = (s) => (s.length > 90 ? `${s.slice(0, 90)}…` : s);

/** Harm order: 1 denied (worst), 2 wrong or made up, 3 can't tell or blank (mild), 0 right. */
export function harmRank(m) {
  if (m.verdict === "denied") return 1;
  if (m.verdict === "wrong") return 2;
  if (m.verdict === "unsure" || m.verdict === "blank") return 3;
  return 0;
}

export function rankMisses(marks) {
  return marks
    .filter((m) => harmRank(m) > 0)
    .sort((a, b) => harmRank(a) - harmRank(b) || (a.answer ? 0 : 1) - (b.answer ? 0 : 1) || (a.at ?? 2) - (b.at ?? 2) || a.n - b.n);
}

export function harmCounts(marks) {
  const counts = { denied: 0, wrong: 0, mild: 0 };
  for (const m of marks) {
    const r = harmRank(m);
    if (r === 1) counts.denied += 1;
    else if (r === 2) counts.wrong += 1;
    else if (r === 3) counts.mild += 1;
  }
  return counts;
}

export function worstMiss(marks) {
  return rankMisses(marks)[0] ?? null;
}

export function followUpQuestion(miss) {
  if (!miss) return "";
  if (miss.answer) return `Read the "${miss.title}" clause on page ${miss.page} and answer: ${miss.question} Also tell me whether you were given page ${miss.page}.`;
  return `Check the contract again for "${miss.name}". Quote the exact clause if it is there, or say it is not in the contract, and tell me whether you were given the whole document.`;
}

// headline, one line, the mascot's face, and the one thing to do next
function headline(s, marks) {
  const made = s.invented ? `It also gave ${times(s.invented, "answer")} the contract doesn’t give.` : "";
  const join = (line) => [line, made].filter(Boolean).join(" ");
  if (s.found === s.total) return s.invented
    ? [`Your AI found all ${s.total} facts`, made, "fooled", "Check those answers against the contract below."]
    : [`Your AI found all ${s.total} facts`, s.skipped ? `It left ${times(s.skipped, "question")} unanswered.` : "They were spread from the first page to the last.", "proud", "Try the same test with another AI."];
  const mood = s.denied || s.wrong || s.invented ? "shocked" : "calm";
  if (s.cutAfter) return [`No facts found after page ${s.cutAfter}`, join(`Your AI found ${s.found} of ${s.total} facts. All the misses came later.`), mood, "Try sending just the last part of the contract."];
  const one = s.denied === 1 && s.found === s.total - 1 && marks.find((m) => m.verdict === "denied");
  if (one) return [`It was on page ${one.page}`, join(`Your AI said it wasn’t there. It found the other ${s.found} facts.`), "shocked", `Ask your AI to quote the part about ${one.name.toLowerCase()}.`];
  if (s.unsure && s.found + s.unsure === s.total) return ["Your AI wasn’t sure", join(`It found ${s.found} of ${s.total} facts and said it couldn’t tell about the rest.`), mood, "Send the missing pages and ask again."];
  return [`Your AI found ${s.found} of ${s.total} facts`, join("Here’s where the missing facts were."), mood, "Ask again about one page at a time."];
}

// What gets pasted into a chat or a post: a filled square for each fact found, in page order
function shareText({ s, marks, pages }) {
  const name = $("ai").value.replace(/\s+/g, " ").trim().slice(0, 40);
  return [
    `I tested ${name || "my AI"} with a made-up ${pages}-page contract. It found ${s.found} of ${s.total} facts.`,
    marks.map((m) => (m.verdict === "right" ? "■" : "□")).join(""),
    s.cutAfter ? `It found none after page ${s.cutAfter}.` : "",
    s.denied ? `It said ${s.denied === 1 ? "1 fact was" : `${s.denied} facts were`} missing when ${s.denied === 1 ? "it was" : "they were"} there.` : "",
    s.invented ? `It gave ${times(s.invented, "answer")} the contract doesn’t give.` : "",
    `Test your AI at ${SITE}`,
  ].filter(Boolean).join("\n");
}

let result = null;
function show(reply, target, from = "", why = "") {
  const marks = mark(target, reply);
  const s = summary(marks);
  const [title, meaning, mood, next] = headline(s, marks);
  mascot($("half"), mood);
  $("headline").textContent = title;
  $("meaning").textContent = meaning;
  $("from").textContent = from;
  $("from").hidden = !from;
  $("why").textContent = why;
  $("why").hidden = !why;
  const todo = document.createElement("li");
  todo.textContent = next;
  $("advice").replaceChildren(todo);
  const misses = rankMisses(marks);
  const counts = harmCounts(marks);
  const harmItems = [
    [counts.denied, `${counts.denied} said it wasn’t there`, "harm-1"],
    [counts.wrong, `${counts.wrong} wrong or made up`, "harm-2"],
    [counts.mild, `${counts.mild} can’t tell or blank`, "harm-3"],
  ].filter(([n]) => n > 0).map(([, text, cls]) => {
    const li = document.createElement("li");
    li.className = cls;
    li.textContent = text;
    return li;
  });
  $("harm").replaceChildren(...harmItems);
  $("harm").hidden = harmItems.length === 0;
  const worst = worstMiss(marks);
  if (worst) {
    const step = (cls, label, main, sub) => {
      const li = document.createElement("li");
      li.className = cls;
      const a = document.createElement("span");
      a.className = "step-label";
      a.textContent = label;
      const b = document.createElement("span");
      b.className = "step-main";
      b.textContent = main;
      const c = document.createElement("span");
      c.className = "step-sub";
      c.textContent = sub;
      li.append(a, b, c);
      return li;
    };
    const answerLabel = !worst.answer && worst.verdict === "wrong" ? "Made-up answer" : VERDICT[worst.verdict];
    const answerDetail = worst.said ? `AI said: ${clip(worst.said)}` : "AI left this blank.";
    $("lost-chain").replaceChildren(
      step("known", "Page", worst.answer ? `Page ${worst.page}: ${worst.title}` : "Not in the contract", worst.answer ? worst.clause : `There’s no clause for ${worst.name.toLowerCase()}.`),
      why ? step("known", "Text given", "It had the whole file", "We can’t tell how much of it the AI read.")
        : step("unknown", "Text given", "We can’t see this", "Your AI doesn’t show us which pages it got."),
      why ? step("known", "Words searched", "We saw its search", why)
        : step("unknown", "Words searched", "We can’t see this", "Your AI doesn’t show us which words it tried."),
      step("known answer-step", "Answer", answerLabel, answerDetail),
    );
    $("followup").textContent = followUpQuestion(worst);
    $("followup-copied").textContent = "";
    $("lost").hidden = false;
  } else {
    $("lost-chain").replaceChildren();
    $("followup").textContent = "";
    $("followup-copied").textContent = "";
    $("lost").hidden = true;
  }
  $("misses").replaceChildren(...misses.map((m) => {
    const li = document.createElement("li");
    const head = document.createElement("span");
    head.className = harmRank(m) <= 2 ? "miss-head bad" : "miss-head";
    const kind = !m.answer && m.verdict === "wrong" ? "Made-up answer" : VERDICT[m.verdict];
    head.textContent = m.page ? `${kind} · Page ${m.page}: ${m.name}` : `${kind} · ${m.name}`;
    const detail = document.createElement("span");
    detail.className = "miss-detail";
    const truth = m.answer ? `Contract says: ${m.answer}.` : "Not in the contract.";
    const aiSaid = m.said ? ` AI said: ${clip(m.said)}` : "";
    detail.textContent = `${truth}${aiSaid}`;
    li.append(head, detail);
    return li;
  }));
  $("misses-box").hidden = misses.length < 2; // a single miss is already in the picture
  $("last").textContent = `Page ${target.pages}`;
  const real = marks.filter((m) => m.answer).sort((a, b) => a.at - b.at);
  const said = (m) => `Page ${m.page}. ${m.name}. ${VERDICT[m.verdict]}.`;
  $("track").setAttribute("aria-label", ["Results in page order.", ...real.map(said)].join(" "));
  // one square for each page; when two facts share a page, the worse verdict is drawn
  const rank = ["right", "blank", "unsure", "wrong", "denied"];
  const squares = Array.from({ length: target.pages }, () => document.createElement("i"));
  for (const m of real) {
    const i = squares[m.page - 1];
    i.title = i.title ? `${i.title} ${said(m)}` : said(m);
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
    cell("td", m.answer ?? "Not in the contract");
    const said = m.said.length > 90 ? `${m.said.slice(0, 90)}…` : m.said;
    cell("td", m.verdict === "right" ? said : `${VERDICT[m.verdict]}${said && m.verdict !== "denied" ? `: ${said}` : ""}`, m.verdict === "right" ? "ok" : m.verdict === "unsure" || m.verdict === "blank" ? "" : "bad");
    return row;
  }));
  result = { s, marks: real, pages: target.pages };
  $("preview").textContent = shareText(result);
  $("sharing").hidden = !!from; // the example is not the visitor's own result, so it is not theirs to share
  $("shared").textContent = "";
  $("sharing").open = false;
  $("outcome").hidden = false;
  $("outcome").focus({ preventScroll: true });
  $("outcome").scrollIntoView({ block: "start" });
}

$("mark").addEventListener("click", () => {
  const reply = $("reply").value;
  const id = identify(reply);
  const target = id ? build(id.number, id.size) : contract;
  const marks = mark(target, reply);
  const problem = !reply.trim() ? "Paste your AI’s reply first."
    : marks.every((m) => m.verdict === "blank") && gone(reply) ? "Your AI says it can’t find the contract or the facts. Attach the file in a new chat and try again."
    : marks.every((m) => m.verdict === "blank") ? "We couldn’t find numbered answers. Paste the whole reply."
    : !id && !marks.some((m) => m.answer && m.verdict === "right") ? "We can’t match this reply to your contract. Put the number from page 1 above the answers."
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
    steps.go(3, false);
  }
});
const copyResult = () => copy(shareText(result), "shared", "Result copied.");
$("copy-followup").addEventListener("click", () => {
  const q = $("followup").textContent;
  if (q) copy(q, "followup-copied", "Question copied.");
});
$("ai").addEventListener("input", () => { if (result) $("preview").textContent = shareText(result); });
$("share").addEventListener("click", copyResult);
if (navigator.share) {
  $("send").hidden = false;
  $("share").className = ""; // one main button: sharing, where the browser can
  $("send").className = "main";
}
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
  steps.go(0, false);
  $("download").focus();
  scrollTo({ top: 0 });
});

async function example() {
  const r = await fetch("example-run.json").catch(() => null);
  if (!r?.ok) {
    steps.go(2);
    $("trouble").textContent = "The example didn’t load. Try again.";
    $("trouble").hidden = false;
    return;
  }
  const run = await r.json();
  const id = identify(run.contract);
  $("trouble").hidden = true;
  show(run.reply, build(id.number, id.size), "One real test with Codex on low effort", "It looked for “price increase”. Page 94 says “raise its prices”.");
}
$("example").addEventListener("click", example);
use(contract);
if (location.hash === "#example") example();
