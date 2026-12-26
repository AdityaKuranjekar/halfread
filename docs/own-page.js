import { plant, ask, check } from "./own.js";
import { toDocx, fromDocx } from "./docx.js";
import { mascot } from "./mascot.js";

const $ = (id) => document.getElementById(id);
let planted = null, original = "", name = "document";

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
    li.textContent = `About page ${m.page}: “${after}…”`;
    return li;
  }));
  $("look").hidden = !r.missed.length || r.missed.length === all;
  $("outcome").hidden = false;
  $("outcome").focus({ preventScroll: true });
  $("outcome").scrollIntoView({ block: "start" });
});
