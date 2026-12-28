import { plant, ask, check, find, mainWords } from "./own.js";
import { toDocx, fromDocx } from "./docx.js";
import { mascot } from "./mascot.js";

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
function use(text, title) {
  say("trouble", "");
  loaded = text.trim() ? text : "";
  unlisted = null;
  $("find").hidden = !loaded;
  $("wait").hidden = !!loaded;
  $("find").reset();
  clearSearch();
  $("outcome").hidden = true;
  try {
    planted = plant(text, crypto.getRandomValues(new Uint32Array(1))[0]);
    [original, name] = [text, title];
    $("which").textContent = `${planted.marks.length} marks added, about ${Math.ceil(text.length / 3000)} pages. Attach the marked copy in a new chat.`;
    $("prompt").textContent = ask(planted);
  } catch (error) {
    planted = null;
    $("which").textContent = $("prompt").textContent = "";
    say("trouble", error.message);
  }
  $("ready").hidden = !planted;
  $("copy").disabled = $("mark").disabled = !planted;
}
$("file").addEventListener("change", async () => {
  const file = $("file").files[0];
  if (!file) return;
  try {
    if (/\.(pdf|doc|rtf|odt|pages)$/i.test(file.name)) throw new Error("This page reads .docx and plain text. Open the file in its own app and save it as .docx or .txt, then choose that copy.");
    const text = /\.docx$/i.test(file.name) ? await fromDocx(await file.arrayBuffer()) : await file.text();
    use(text, file.name.replace(/\.\w+$/, ""));
  } catch (error) {
    use("", "document");
    say("trouble", error.message);
  }
});
$("use").addEventListener("click", () => use($("source").value, "document"));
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
    where.textContent = (percent < 1 ? "At the very start." : `About ${percent}% of the way through.`) + markNote(p.at);
    words.textContent = p.match;
    li.append(where, document.createElement("br"), `…${p.before}`, words, `${p.after}…`);
    return li;
  }));
  $("more").hidden = $("hits").children.length >= places.length;
}
function suggest(intro, words) {
  if (!words.length) return;
  $("others").replaceChildren(intro, ...words.map((word) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = word;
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
  const r = find(loaded, query);
  if (r.total) {
    places = r.places;
    $("found").textContent = `“${query}” is in your document ${r.total === 1 ? "once" : `${r.total.toLocaleString("en-US")} times`}. Read around each place yourself.`;
    return showPlaces(5);
  }
  $("found").textContent = `${/\s/.test(query) ? "The words" : "The word"} “${query}” ${/\s/.test(query) ? "are" : "is"} not in the text read from your document. The idea may be written in different words.`
    + (r.inside.length ? " These letters occur only inside other words." : "")
    + " Headers and footnotes of a Word file are not searched.";
  if (r.inside.length) suggest("Search for:", r.inside);
  else suggest("One word at a time:", mainWords(query));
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
  $("last").textContent = `About page ${Math.ceil(original.length / 3000)}`;
  $("track").setAttribute("aria-label", planted.marks.map((m) => `Page ${m.page}: ${missed.has(m.code) ? "not listed" : "listed"}`).join(". "));
  $("track").replaceChildren(...planted.marks.map((m) => {
    const i = document.createElement("i");
    i.className = missed.has(m.code) ? "denied" : "right";
    i.style.left = `${m.at * 100}%`;
    return i;
  }));
  // the first words after each missed mark, so that the reader can find the place in their own document
  $("places").replaceChildren(...r.missed.map((m) => {
    const line = planted.marks.find((x) => x.code === m.code).line;
    const after = planted.text.slice(planted.text.indexOf(line) + line.length).trim().replace(/\s+/g, " ").slice(0, 90);
    const li = document.createElement("li");
    li.textContent = after ? `About page ${m.page}: “${after}…”` : `The very end of the document, about page ${m.page}`;
    return li;
  }));
  $("look").hidden = !r.missed.length || r.missed.length === all;
  $("outcome").hidden = false;
  unlisted = missed;
  if (places.length) search();
  $("outcome").focus({ preventScroll: true });
  $("outcome").scrollIntoView({ block: "start" });
});
