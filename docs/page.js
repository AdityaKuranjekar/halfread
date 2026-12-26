import { buildIndex, original, fixed, LIMIT } from "./lookup.js";
import { mascot } from "./mascot.js";

const $ = (id) => document.getElementById(id);
const example = await fetch("example.json").then((r) => {
  if (!r.ok) throw new Error(`example.json: ${r.status}`);
  return r.json();
}).catch((error) => {
  $("problem").textContent = "The example contract did not load. Reload the page to try again.";
  $("problem").hidden = false;
  document.querySelector("nav").after($("problem"));
  $("play").hidden = $("replay").hidden = true;
  throw error;
});
let text = example.text;
let isExample = true;

const count = (n) => n.toLocaleString("en-US");
// The dataset pads lines with long runs of spaces; shorten them for reading only
const tidy = (s) => s.replace(/[^\S\n]{2,}/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n");

function add(parent, tag, content, className) {
  const el = document.createElement(tag);
  if (content !== undefined) el.textContent = content;
  if (className) el.className = className;
  parent.append(el);
  return el;
}

function explainOriginal(el, result, wanted) {
  const { via } = result;
  if (!via) return el.append("No heading matched, so it got the start of the text. The worker is not told.");
  const at = via.name.toLowerCase().indexOf(wanted.toLowerCase().trim());
  if (via.name.toLowerCase().trim() === wanted.toLowerCase().trim()) return el.append("The heading matched.");
  if (at < 0 || !wanted.trim()) return el.append(`It was given the section “${tidy(via.name).slice(0, 60)}”. The worker is not told.`);
  const end = at + wanted.trim().length;
  const from = Math.max(0, at - 24);
  const letter = /[a-z0-9]/i;
  const insideWord = letter.test(via.name[at - 1] ?? "") || letter.test(via.name[end] ?? "");
  el.append(`${insideWord ? "The letters" : ""} “${wanted.trim()}” matched this heading: “${from ? "…" : ""}${tidy(via.name.slice(from, at))}`.trim());
  if (/\s/.test(via.name[at - 1] ?? "")) el.append(" ");
  add(el, "u", via.name.slice(at, end));
  el.append(`${tidy(via.name.slice(end, end + 28)).trimEnd()}…”.${insideWord ? " The worker is not told." : ""}`);
}

function show(id, result, wanted) {
  const pane = $(id);
  const sent = result.spans.reduce((n, [a, b]) => n + b - a, 0);
  const share = (sent / text.length) * 100;
  const got = pane.querySelector(".got");
  got.replaceChildren();
  add(got, "b", sent && share < 1 ? "Under 1%" : `${sent < text.length ? Math.min(99, Math.round(share)) : 100}%`);
  got.append(` ${count(sent)} of ${count(text.length)} characters`);
  const why = pane.querySelector(".why");
  why.replaceChildren();
  if (id === "original") {
    explainOriginal(why, result, wanted);
    if (sent === LIMIT) why.append(` It was also cut at ${count(LIMIT)} characters without saying so.`);
  }
  else if (result.notes.length) why.append(`The worker is told: ${tidy(result.notes.join(" "))}`);
  else why.append(sent === text.length ? "It got the whole text." : "It got the section it asked for.");

  const doc = pane.querySelector(".doc");
  const map = pane.querySelector(".map");
  doc.replaceChildren();
  map.replaceChildren();
  let at = 0;
  for (const [a, b] of result.spans) {
    doc.append(tidy(text.slice(at, a)));
    add(doc, "mark", tidy(text.slice(a, b)));
    const bar = add(map, "i");
    bar.style.top = `${(a / text.length) * 100}%`;
    bar.style.height = `${((b - a) / text.length) * 100}%`;
    at = b;
  }
  doc.append(tidy(text.slice(at)));
  const first = doc.querySelector("mark");
  doc.scrollTop = first ? Math.max(0, first.offsetTop - 70) : 0;
}

function render() {
  const wanted = $("request").value;
  const index = buildIndex(text);
  $("lede").textContent = isExample
    ? "This is the contract from the game, a real public one."
    : "This is the text you pasted.";
  show("original", original(text, index, wanted), wanted);
  show("fixed", fixed(text, index, wanted), wanted);
  $("answers").hidden = !isExample;
}

const body = document.querySelector("#answers tbody");
for (const c of example.clauses) {
  const row = add(body, "tr");
  add(row, "th", c.name).scope = "row";
  const real = c.at !== null;
  add(row, "td", real ? "Yes" : "No");
  for (const said of [c.original, c.fixed]) {
    add(row, "td", `${said === real ? "" : "Wrong: "}${said ? "found" : "not found"}`.replace(/^./, (c) => c.toUpperCase()), said === real ? "ok" : "bad");
  }
}

$("ask").addEventListener("submit", (e) => { e.preventDefault(); render(); });
for (const b of document.querySelectorAll("[data-ask]")) {
  b.addEventListener("click", () => { $("request").value = b.dataset.ask; render(); });
}
$("own").addEventListener("click", () => { $("paste").returnValue = ""; $("paste").showModal(); });
$("paste").addEventListener("close", () => {
  const choice = $("paste").returnValue;
  const mine = $("mine").value.replace(/\r\n?/g, "\n");
  if (choice === "use" && mine.trim()) [text, isExample] = [mine, false];
  else if (choice === "example") [text, isExample] = [example.text, true];
  else return;
  render();
});
render();

// The opening question uses the text the original lookup really returns for "all"
const slice = ([a, b]) => tidy(text.slice(a, b)).trim();
const sections = buildIndex(text);
$("handed").textContent = slice(original(text, sections, "all").spans[0]);
const audit = sections.find((s) => s.name.startsWith("3.4 "));
$("unseen").textContent = `${slice([audit.start, audit.end]).split(". In the event")[0]}.`;

mascot($("hero-half"));
mascot($("try-half"));
const place = (el, [a, b]) => { el.style.top = `${(a / example.text.length) * 100}%`; el.style.height = `${((b - a) / example.text.length) * 100}%`; };
place(document.querySelector(".saw"), original(text, sections, "all").spans[0]);
place(document.querySelector(".miss"), [audit.start, audit.end]);

$("copy-vendor").addEventListener("click", async () => {
  const lines = [...document.querySelectorAll("#vendor li")].map((li, i) => `${i + 1}. ${li.textContent}`).join("\n");
  try {
    await navigator.clipboard.writeText(lines);
    $("copy-vendor").textContent = "Copied";
  } catch {
    getSelection().selectAllChildren($("vendor"));
    $("copy-vendor").textContent = "Selected. Press Ctrl+C to copy";
  }
});

const REPLIES = {
  no: ["Wrong, but it was not your fault", "An AI model we tested gave the same answer from the same text."],
  yes: ["A lucky guess: nothing you were shown says so", "It is right, but an AI model we tested got the same text and answered “not found”."],
  skip: ["Yes, it does", "An AI model we tested got only the text above and answered “not found”."],
};
for (const b of document.querySelectorAll("[data-answer]")) {
  b.addEventListener("click", () => {
    [$("verdict").textContent, $("because").textContent] = REPLIES[b.dataset.answer];
    $("reveal").hidden = false;
    $("choices").hidden = true;
    $("strip").hidden = false;
    mascot($("hero-half"), "shocked");
    $("half-says").textContent = "Nobody told me there was more.";
    $("reveal").focus({ preventScroll: true });
    $("reveal").scrollIntoView({ block: "nearest" });
  });
}
