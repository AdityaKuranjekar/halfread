import { plant, ask, check, find, mainWords } from "./own.js";
import { toDocx, fromDocx } from "./docx.js";
import { mascot } from "./mascot.js";
import { fromPdf } from "./pdf.js";

const $ = (id) => document.getElementById(id);
let planted = null, original = "", name = "document";
let loaded = "", unlisted = null, places = []; // for the search box, which needs no test first

function say(id, words) {
  $(id).textContent = words;
  $(id).hidden = !words;
}
function save(data, type, ending) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = `${name}-marked.${ending}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
let reading, pages;
function reset() {
  reading?.abort();
  reading = new AbortController();
  pages = planted = unlisted = null;
  loaded = original = "";
  say("progress", "");
  say("skipped", "");
  say("trouble2", "");
  say("trouble", "");
  $("find").hidden = $("ready").hidden = $("layout").hidden = true;
  $("copy").disabled = $("mark").disabled = true;
  $("which").textContent = $("prompt").textContent = $("copied").textContent = "";
  $("find").reset();
  $("reply").value = "";
  clearSearch();
  $("outcome").hidden = true;
  return reading.signal;
}
function use(text, title, starts) {
  pages = starts;
  if (pages) {
    const skipped = [];
    pages.forEach((start, i) => {
      if (!text.slice(start, pages[i + 1]).trim()) skipped.push(i + 1);
    });
    if (skipped.length) say("skipped", `We couldn't search ${skipped.length === 1 ? "page" : "pages"} ${skipped.join(", ")}. Please check the PDF yourself.`);
  }
  loaded = text.trim() ? text : "";
  $("find").hidden = !loaded;
  $("wait").hidden = !!loaded;
  try {
    planted = plant(text, crypto.getRandomValues(new Uint32Array(1))[0], pages);
    [original, name] = [text, title];
    $("layout").hidden = !pages;
    const length = pages ? "" : ` The document is about ${Math.ceil(text.length / 3000)} pages long.`;
    $("which").textContent = `We added ${planted.marks.length} marks.${length} Attach the marked copy in a new chat.`;
    $("prompt").textContent = ask(planted);
  } catch (error) {
    say("trouble", error.message);
  }
  $("ready").hidden = !planted;
  $("copy").disabled = $("mark").disabled = !planted;
}
$("file").addEventListener("change", async () => {
  const file = $("file").files[0];
  if (!file) return;
  const signal = reset();
  $("wait").hidden = true;
  say("progress", "We are opening your document.");
  try {
    if (/\.(doc|rtf|odt|pages)$/i.test(file.name)) throw new Error("This page reads PDF, Word (.docx) and plain text files. Save a copy in one of those formats and choose it here.");
    const title = file.name.replace(/\.\w+$/, "");
    if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
      const result = await fromPdf(await file.arrayBuffer(), (n, total) => {
        say("progress", `We are reading page ${n} of ${total}.`);
      }, signal);
      if (!signal.aborted) use(result.text, title, result.pages);
    } else {
      const text = /\.docx$/i.test(file.name) ? await fromDocx(await file.arrayBuffer()) : await file.text();
      if (!signal.aborted) use(text, title);
    }
  } catch (error) {
    if (signal.aborted) return;
    $("wait").hidden = false;
    say("trouble", error.message);
  } finally {
    if (!signal.aborted) say("progress", "");
  }
});
$("use").addEventListener("click", () => {
  reset();
  $("file").value = "";
  use($("source").value, "document");
});
$("word").addEventListener("click", () => save(toDocx(planted.text), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"));
$("txt").addEventListener("click", () => save(planted.text, "text/plain", "txt"));
$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(ask(planted));
    $("copied").textContent = "Copied.";
  } catch {
    $("copied").textContent = "Your browser blocked copying. Select the question below and copy it by hand.";
    $("prompt").parentElement.open = true;
  }
});

function clearSearch() {
  places = [];
  $("found").textContent = "";
  $("others").replaceChildren();
  $("hits").replaceChildren();
  $("more").hidden = true;
}
// The nearest reading mark before a place. It is only mentioned once an answer has been checked.
function markNote(at) {
  if (!unlisted) return "";
  const mark = planted.marks.findLast((m) => m.at <= at);
  return mark ? ` The reading mark just before it was ${unlisted.has(mark.code) ? "not " : ""}in the answer you pasted.` : "";
}
function showPlaces(count) {
  $("hits").append(...places.slice($("hits").children.length, count).map((p) => {
    const li = document.createElement("li"), where = document.createElement("span"), words = document.createElement("mark");
    const percent = Math.round(p.at * 100);
    where.className = "note";
    where.textContent = (p.page ? `Page ${p.page}.` : percent < 1 ? "At the very start." : `About ${percent}% of the way through.`) + markNote(p.at);
    words.textContent = p.match;
    li.append(where, document.createElement("br"), `…${p.before}`, words, `${p.after}…`);
    return li;
  }));
  $("more").hidden = $("hits").children.length >= places.length;
}
function suggest(intro, words, counts) {
  if (!words.length) return;
  $("others").replaceChildren(intro, ...words.map((word) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = Object.hasOwn(counts, word) ? `${word} (${counts[word]})` : word;
    button.addEventListener("click", () => {
      $("missing").value = word;
      search();
      $("missing").focus();
    });
    return button;
  }));
}
function search() {
  clearSearch();
  const query = $("missing").value.trim();
  if (!query) return void ($("found").textContent = "Type a word or a short phrase first.");
  const r = find(loaded, query, pages);
  if (r.total) {
    places = r.places;
    $("found").textContent = `“${query}” is in your document ${r.total === 1 ? "once" : `${r.total.toLocaleString("en-US")} times`}. Read around each place yourself.`;
    return showPlaces(5);
  }
  $("found").textContent = `${/\s/.test(query) ? "The words" : "The word"} “${query}” ${/\s/.test(query) ? "are" : "is"} not in the text read from your document. The idea may be written in different words.`
    + (r.inside.length ? " These letters occur only inside other words." : "")
    + (pages ? $("skipped").textContent && ` ${$("skipped").textContent}` : " Headers, footnotes and hidden text of a Word file are not searched.");
  const suggestions = new Set([...Object.keys(r.variants), ...r.inside, ...mainWords(query)]);
  suggest("Try searching for one of these words.", [...suggestions], r.variants);
}
$("find").addEventListener("submit", (event) => {
  event.preventDefault();
  search();
});
$("more").addEventListener("click", () => showPlaces($("hits").children.length + 50));

$("mark").addEventListener("click", () => {
  const reply = $("reply").value;
  $("outcome").hidden = true;
  if (!reply.trim()) return say("trouble2", "Paste the AI’s answer first.");
  say("trouble2", "");
  const r = check(planted, reply), all = planted.marks.length, missed = new Set(r.missed.map((m) => m.code));
  const made = r.invented.length ? ` It also listed ${r.invented.length === 1 ? "a mark" : `${r.invented.length} marks`} that we never put there.` : "";
  const [title, meaning, mood] = !r.missed.length
    ? ["It listed every mark", `All ${all}, from the start to the end.${made}`, made ? "fooled" : "proud"]
    : r.missed.length === all
      ? ["It listed none of the marks", `Either it saw none of the document’s text, or it did not follow the question. Ask it again in a new chat.${made}`, "shocked"]
      : r.cutAfter
        ? [`Nothing after page ${r.cutAfter.page}`, `It listed ${all - r.missed.length} of ${all} marks, and every one after that page is missing.${made}`, "shocked"]
        : [`It listed ${all - r.missed.length} of ${all} marks`, `The missing ones are shown below.${made}`, "shocked"];
  mascot($("half"), mood);
  $("headline").textContent = title;
  $("meaning").textContent = meaning;
  $("last").textContent = pages ? `Page ${pages.length}` : `About page ${Math.ceil(original.length / 3000)}`;
  $("track").setAttribute("aria-label", planted.marks.map((m) => `Page ${m.page}: ${missed.has(m.code) ? "not listed" : "listed"}`).join(". "));
  // squares in reading order, enough of them that even a short document keeps its marks apart
  const count = Math.min(240, Math.max(48, pages?.length ?? Math.ceil(original.length / 3000)));
  const squares = Array.from({ length: count }, () => document.createElement("i"));
  for (const m of planted.marks) {
    const i = squares[Math.min(count - 1, Math.floor(m.at * count))];
    if (i.className !== "denied") i.className = missed.has(m.code) ? "denied" : "right";
  }
  $("track").setAttribute("style", "--cols: 24");
  $("track").replaceChildren(...squares);
  // the first words after each missed mark, so that the reader can find the place in their own document
  $("places").replaceChildren(...r.missed.map((m) => {
    const line = planted.marks.find((x) => x.code === m.code).line;
    const after = planted.text.slice(planted.text.indexOf(line) + line.length).trim().replace(/\s+/g, " ").slice(0, 90);
    const li = document.createElement("li");
    const location = pages ? `Page ${m.page}` : `About page ${m.page}`;
    li.textContent = after ? `${location}: “${after}…”` : pages ? `${location}. This is the end of the extracted text.` : `The very end of the document, about page ${m.page}`;
    return li;
  }));
  $("look").hidden = !r.missed.length || r.missed.length === all;
  $("outcome").hidden = false;
  unlisted = missed;
  if (places.length) search();
  $("outcome").focus({ preventScroll: true });
  $("outcome").scrollIntoView({ block: "start" });
});
