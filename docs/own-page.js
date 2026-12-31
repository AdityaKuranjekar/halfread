import { plant, ask, check, find, mainWords, related, hashWords, loadOptions } from "./own.js";
import { WORDS } from "./words.js";
import { toDocx, fromDocx } from "./docx.js";
import { mascot } from "./mascot.js";
import { fromPdf } from "./pdf.js";
import { stepper } from "./steps.js";

const $ = (id) => document.getElementById(id);
let planted = null, name = "document";
let loaded = "", unlisted = null, places = []; // for the search box, which needs no test first

const options = loadOptions();
// the settings are changed from the top bar, which also keeps them
document.addEventListener("halfread-settings", ({ detail }) => {
  Object.assign(options, detail);
  if ($("found").textContent) search();
});
let wanted = ""; // words from the link, looked for once a document is ready
function fromLink() {
  wanted = hashWords(location.hash);
  if (!wanted) return say("waiting-words", "");
  if (loaded) return searchWanted();
  say("waiting-words", `We’ll look for “${wanted}”. Choose your file.`);
}
function searchWanted() {
  $("missing").value = wanted;
  wanted = "";
  say("waiting-words", "");
  search();
}

// The marks test survives a reload of this tab: the marks and a few words after each, never the whole document.
const KEEP = "halfread-own";
let kept = null;
function keep() {
  try { sessionStorage.setItem(KEEP, JSON.stringify(kept)); } catch { /* it lasts until a reload */ }
}
const steps = stepper($, ["get", "send", "back"], { changed: (at) => { if (kept && at < 3) { kept.at = at; keep(); } } });
function loadedView(title) {
  $("test").classList.toggle("loaded", !!title);
  $("name").textContent = title;
}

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
let reading, pages, word = false; // word: a .docx file, whose headers and footnotes are not read
function reset() {
  reading?.abort();
  reading = new AbortController();
  pages = planted = unlisted = kept = null;
  try { sessionStorage.removeItem(KEEP); } catch { /* nothing was kept */ }
  loadedView("");
  $("test").classList.remove("failed");
  $("marks").hidden = true;
  $("marks").open = false;
  $("nomarks").hidden = true;
  $("wait").hidden = false;
  $("said").textContent = "";
  word = false;
  loaded = "";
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
    if (skipped.length) say("skipped", skipped.length === 1 ? `We couldn’t search page ${skipped[0]}. Check it yourself.` : `We couldn’t search pages ${skipped.join(", ")}. Check them yourself.`);
  }
  loaded = text.trim() ? text : "";
  $("find").hidden = !loaded;
  $("wait").hidden = !!loaded;
  if (loaded) {
    loadedView(title);
    $("pasting").open = false;
    $("said").textContent = `${title} is ready to search. Searching ${title}`;
    if (wanted) searchWanted();
  }
  $("marks").hidden = !loaded;
  try {
    planted = plant(text, crypto.getRandomValues(new Uint32Array(1))[0], pages);
    name = title;
    say("layout", pages ? "The copy keeps the text we could get from your PDF. It loses the layout and pictures." : word ? "The copy leaves out pictures, headers and footnotes." : "");
    $("which").textContent = `We’ve added ${planted.marks.length} small marks to a copy. Attach it in a new chat.`;
    $("prompt").textContent = ask(planted);
    // the first words after each mark, so that the reader can find the place in their own document
    const after = planted.marks.map((m) => planted.text.slice(planted.text.indexOf(m.line) + m.line.length).trim().replace(/\s+/g, " ").slice(0, 90));
    kept = { name: title, marks: planted.marks, question: ask(planted), after, pdf: !!pages, pages: pages ? pages.length : Math.ceil(text.length / 3000), at: 0 };
    steps.go(0, false);
  } catch (error) {
    if (loaded) say("nomarks", "We couldn’t add marks to this document. You can still search it.");
    else {
      say("trouble", "We couldn’t find any text to search. Try pasting it.");
      $("test").classList.add("failed");
    }
  }
  $("marks").querySelector("ol").hidden = !planted;
  $("ready").hidden = !planted;
  $("copy").disabled = $("mark").disabled = !planted;
}
$("file").addEventListener("change", async () => {
  const file = $("file").files[0];
  if (!file) return;
  const signal = reset();
  say("progress", "Opening your file…");
  $("test").classList.add("busy");
  try {
    if (/\.(doc|rtf|odt|pages)$/i.test(file.name)) throw new Error("Choose a PDF, Word (.docx) or text file.");
    const title = file.name.replace(/\.\w+$/, "");
    if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
      const result = await fromPdf(await file.arrayBuffer(), (n, total) => {
        say("progress", `Opening page ${n} of ${total}…`);
      }, signal);
      if (!signal.aborted) use(result.text, title, result.pages);
    } else {
      const docx = /\.docx$/i.test(file.name);
      const text = docx ? await fromDocx(await file.arrayBuffer()) : await file.text();
      if (!signal.aborted) {
        word = docx;
        use(text, title);
      }
    }
  } catch (error) {
    if (signal.aborted) return;
    say("trouble", error.message);
    $("test").classList.add("failed");
  } finally {
    if (!signal.aborted) {
      say("progress", "");
      $("test").classList.remove("busy");
    }
  }
});
$("use").addEventListener("click", () => {
  if (!$("source").value.trim()) return say("trouble", "Paste some text first.");
  reset();
  $("test").classList.remove("busy");
  $("file").value = "";
  use($("source").value, "document");
});
$("sample").addEventListener("click", async () => {
  const signal = reset();
  $("test").classList.remove("busy");
  $("file").value = "";
  try {
    const { SAMPLE, SAMPLE_NAME, SAMPLE_WORDS } = await import("./sample.js");
    if (signal.aborted) return; // another document was chosen meanwhile
    wanted = hashWords(location.hash) || SAMPLE_WORDS; // use() searches for them
    use(SAMPLE, SAMPLE_NAME);
  } catch {
    if (!signal.aborted) say("trouble", "We couldn’t load the sample. Try again.");
  }
});
$("word").addEventListener("click", () => {
  save(toDocx(planted.text), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx");
  steps.done(0);
});
$("txt").addEventListener("click", () => {
  save(planted.text, "text/plain", "txt");
  steps.done(0);
});
$("send-back").addEventListener("click", () => steps.go(0));
$("back-back").addEventListener("click", () => steps.go(1));
$("unpaste").addEventListener("click", () => { $("pasting").open = false; });
$("return").addEventListener("click", () => {
  $("outcome").hidden = true;
  $("marks").open = false;
  $("missing").focus();
});
$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(kept.question);
    $("copied").textContent = "Copied. Paste it into the same chat and send.";
    steps.done(1);
  } catch {
    $("copied").textContent = "Select the question below and copy it.";
    $("prompt").parentElement.open = true;
  }
});
$("copied-them").addEventListener("click", () => steps.go(2)); // for a copy made by hand

function clearSearch() {
  places = [];
  $("found").textContent = "";
  $("others").replaceChildren();
  $("hits").replaceChildren();
  $("more").hidden = true;
  $("related").hidden = true;
  $("related-words").replaceChildren();
  $("related-hits").replaceChildren();
}
// The nearest reading mark before a place. It is only mentioned once an answer has been checked.
function markNote(at) {
  if (!unlisted) return "";
  const mark = planted.marks.findLast((m) => m.at <= at);
  return mark ? ` ${unlisted.has(mark.code) ? "Your AI left out the mark just before this." : "Your AI listed the mark just before this."}` : "";
}
function showPlaces(count) {
  $("hits").append(...places.slice($("hits").children.length, count).map((p, i) => {
    const li = document.createElement("li"), where = document.createElement("span"), words = document.createElement("mark");
    const percent = Math.round(p.at * 100);
    where.className = "note";
    where.textContent = (p.page ? `Page ${p.page}` : percent < 1 ? "At the start" : `About ${percent}% of the way through`) + (markNote(p.at) && `.${markNote(p.at)}`);
    words.textContent = p.match;
    const count = document.createElement("span");
    count.className = "sr";
    count.textContent = `Match ${$("hits").children.length + i + 1} of ${places.length}. `;
    li.append(count, where, document.createElement("br"), `…${p.before}`, words, `${p.after}…`);
    return li;
  }));
  $("more").hidden = $("hits").children.length >= places.length;
}
function wordButton(word, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.setAttribute("aria-label", `Search for ${label}`);
  button.addEventListener("click", () => {
    $("missing").value = word;
    search();
    $("missing").focus();
  });
  return button;
}
// Other words from the shared list: shown after their own words, and always named as different words
function showRelated(r) {
  if (!r.places.length) return;
  $("related-words").replaceChildren(...r.words.map(({ word, count }) => wordButton(word, `${word} (${count})`)));
  $("related-hits").replaceChildren(...r.places.slice(0, 3).map((p) => {
    const li = document.createElement("li"), where = document.createElement("span"), mark = document.createElement("mark");
    const percent = Math.round(p.at * 100);
    where.className = "note";
    where.textContent = `Related word “${p.word}”. ${p.page ? `Page ${p.page}` : percent < 1 ? "At the start" : `About ${percent}% of the way through`}`;
    mark.textContent = p.match;
    li.append(where, document.createElement("br"), `…${p.before}`, mark, `${p.after}…`);
    return li;
  }));
  $("related").hidden = false;
}
function suggest(intro, words, counts) {
  if (!words.length) return;
  $("others").replaceChildren(intro, ...words.map((word) => wordButton(word, Object.hasOwn(counts, word) ? `${word} (${counts[word]})` : word)));
}
function search() {
  clearSearch();
  const query = $("missing").value.trim();
  if (!query) return void ($("found").textContent = "Type a word or a short phrase first.");
  const r = find(loaded, query, pages, { whole: options.whole });
  const near = options.related ? related(loaded, query, WORDS, pages, r.places) : { words: [], places: [] };
  showRelated(near);
  if (r.total) {
    places = r.places;
    $("found").textContent = `We found “${query}” ${r.total === 1 ? "once" : `${r.total.toLocaleString("en-US")} times`}.`;
    return showPlaces(5);
  }
  $("found").textContent = [
    `We couldn’t find “${query}”.`,
    near.places.length ? "We did find related words. They’re not what you typed." : "The document may use different words.",
    r.inside.length ? "We found those letters inside longer words." : "",
    pages ? $("skipped").textContent : word ? "We skipped headers, footnotes and hidden text in this Word file." : "",
  ].filter(Boolean).join(" ");
  const suggestions = new Set([...Object.keys(r.variants), ...r.inside, ...mainWords(query)]);
  suggest("Try these words", [...suggestions], r.variants);
}
$("find").addEventListener("submit", (event) => {
  event.preventDefault();
  search();
});
$("more").addEventListener("click", () => showPlaces($("hits").children.length + 50));

$("mark").addEventListener("click", () => {
  const reply = $("reply").value;
  $("outcome").hidden = true;
  if (!reply.trim()) return say("trouble2", "Paste your AI’s reply first.");
  say("trouble2", "");
  const r = check(planted, reply), all = planted.marks.length, missed = new Set(r.missed.map((m) => m.code));
  const made = r.invented.length ? `It also listed ${r.invented.length === 1 ? "1 mark" : `${r.invented.length} marks`} we didn’t add.` : "";
  const where = "Here’s where the missing marks were.";
  const [title, line, mood] = !r.missed.length
    ? [`Your AI listed all ${all} marks`, "", made ? "fooled" : "proud"]
    : r.missed.length === all
      ? ["Your AI listed none of the marks", "Try again in a new chat with the marked copy.", "shocked"]
      : [r.cutAfter ? `No marks listed after page ${r.cutAfter.page}` : `Your AI listed ${all - r.missed.length} of ${all} marks`, where, "shocked"];
  const meaning = [line, made].filter(Boolean).join(" ");
  $("limit").textContent = r.missed.length ? "A missing mark can’t tell us whether your AI got that part." : "Your AI could have searched just for the marks.";
  mascot($("half"), mood);
  $("headline").textContent = title;
  $("meaning").textContent = meaning;
  $("last").textContent = kept.pdf ? `Page ${kept.pages}` : `About page ${kept.pages}`;
  $("track").setAttribute("aria-label", ["Marks in document order.", ...planted.marks.map((m) => `${kept.pdf ? "Page" : "About page"} ${m.page}. ${missed.has(m.code) ? "Not listed" : "Listed"}.`)].join(" "));
  // squares in reading order, enough of them that even a short document keeps its marks apart
  const count = Math.min(240, Math.max(48, kept.pages));
  const squares = Array.from({ length: count }, () => document.createElement("i"));
  for (const m of planted.marks) {
    const i = squares[Math.min(count - 1, Math.floor(m.at * count))];
    if (i.className !== "denied") i.className = missed.has(m.code) ? "denied" : "right";
  }
  $("track").setAttribute("style", "--cols: 24");
  $("track").replaceChildren(...squares);
  $("places").replaceChildren(...r.missed.map((m) => {
    const after = kept.after[planted.marks.findIndex((x) => x.code === m.code)];
    const li = document.createElement("li");
    const location = kept.pdf ? `Page ${m.page}` : `About page ${m.page}`;
    li.textContent = after ? `${location}: “${after}…”` : `${location}. End of the text`;
    return li;
  }));
  $("look").hidden = !r.missed.length || r.missed.length === all;
  $("outcome").hidden = false;
  unlisted = missed;
  steps.go(3, false);
  $("marks").open = false;
  if (places.length) search();
  $("outcome").focus({ preventScroll: true });
  $("outcome").scrollIntoView({ block: "start" });
});

for (const type of ["dragover", "drop"]) $("drop").addEventListener(type, (event) => {
  event.preventDefault();
  if (type !== "drop" || !event.dataTransfer.files.length) return;
  $("file").files = event.dataTransfer.files;
  $("file").dispatchEvent(new Event("change"));
});

addEventListener("hashchange", fromLink);
fromLink();

// back after a reload, on the step the person had reached
try {
  const was = JSON.parse(sessionStorage.getItem(KEEP));
  if (was?.at > 0) {
    kept = was;
    planted = { marks: was.marks, text: "" };
    $("prompt").textContent = was.question;
    $("marks").hidden = false;
    $("marks").open = true;
    $("copy").disabled = $("mark").disabled = false;
    loadedView(was.name);
    steps.go(was.at, false);
  }
} catch { /* nothing to come back to */ }
