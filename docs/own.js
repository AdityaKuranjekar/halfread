// A test on the user's own document. Short marked lines are put into it, and the AI is asked to list them.
//
// What an AI could use to cheat or guess, and what is done about it:
// - no numbering and no total, so it cannot know how many marks there are or that one is missing;
// - two random words and a random number each, never reused, so one mark says nothing about another;
// - the message to paste holds no mark and no example of one.
// Unavoidable: every mark starts with "Reading mark", so one search for those words finds them all. A tool that
// searches the file (or retrieves passages by keyword) can list every mark without reading what lies between.
// A missed mark is therefore worth more than a full list.

export const PAGE = 3000; // characters on a printed page, roughly
const WANT = 12;
const MIN = 1500;

const FIRST = "amber brisk coral dusky early frosty gentle hazel ivory jolly keen lunar mellow nimble olive plucky quiet rustic silver tidy umber velvet windy young zesty azure bold crimson dapper eager fabled golden humble indigo jade lofty maroon noble opal pearly".split(" ");
const SECOND = "falcon otter badger heron lynx marten puffin raven salmon tapir vole walrus yak zebra beetle condor dingo egret ferret gecko hornet ibis jackal koala lemur magpie newt osprey panda quail robin stoat toucan urchin viper wombat bison crane donkey elk".split(" ");

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(r, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const lineOf = (code) => `[Reading mark: ${code}]`;
const MARK = String.raw`\[Reading mark: [a-z]+-[a-z]+-\d{4}\]`;
const EOL = String.raw`(?:\r\n|\r|\n)`;
// The three ways a mark is put in. Each removes exactly what was added.
const AT_END = new RegExp(`${EOL}{1,2}${MARK}$`); // after a last line that has no line break
const ON_A_LINE = new RegExp(`(?<=^\\uFEFF?|[\\r\\n])${MARK}${EOL}{1,2}`, "g");
const IN_A_LINE = new RegExp(`(?<!^|^\\uFEFF|[\\r\\n])${MARK} `, "g");

/** The planted copy without its marks: the original, character for character. */
export function clean(text) {
  return text.replace(AT_END, "").replace(ON_A_LINE, "").replace(IN_A_LINE, "");
}

const ENDS = /[.!?:;。！？]["'”’»)\]]*$/;
const ABBREVIATION = /(?:^|[\s(])(?:\p{L}|[\p{L}.]*\.\p{L}|mr|mrs|ms|dr|prof|st|no|nos|art|sec|cl|para|fig|vs|etc|inc|ltd|co|corp|al|approx)\.$/iu;

// Places at the start of a line that has text on it
function lineStarts(text, start) {
  const paragraphs = [], lines = [];
  let before = "", blank = false;
  const each = /([^\r\n]*)(\r\n|\r|\n|$)/g;
  each.lastIndex = start;
  for (let m; (m = each.exec(text)) && m[0]; ) {
    const line = m[1].trim();
    if (!line) { blank = true; continue; }
    if (before) {
      // a page break in text taken from a PDF can leave a blank line inside a sentence
      const runsOn = !ENDS.test(before) && (/[,\-–]$/.test(before) || /^\p{Ll}/u.test(line));
      if (blank && !runsOn) paragraphs.push({ at: m.index, kind: "paragraph" });
      else if (!blank && ENDS.test(before) && !ABBREVIATION.test(before)) lines.push({ at: m.index, kind: "line" });
    }
    before = line;
    blank = false;
  }
  return { paragraphs, lines };
}

// Between two sentences of one long line
function sentenceStarts(text) {
  const out = [];
  for (const m of text.matchAll(/(?:[.!?]["'”’)\]]*[ \t]+(?=["'“‘(]?[\p{Lu}\p{Lo}\d])|[。！？][”』」）]*[ \t]*(?=[^\r\n \t”』」）。！？]))/gu)) {
    if (m[0][0] === "." && ABBREVIATION.test(text.slice(Math.max(0, m.index - 12), m.index + 1))) continue;
    out.push({ at: m.index + m[0].length, kind: "sentence" });
  }
  return out;
}

// For each of the evenly spaced targets, the nearest place; a place is used once
function spread(places, want, length) {
  const sorted = [...places].sort((a, b) => a.at - b.at);
  const chosen = new Set();
  let i = 0;
  for (let n = 0; n < want; n++) {
    const target = (n / (want - 1)) * length;
    while (i + 1 < sorted.length && Math.abs(sorted[i + 1].at - target) <= Math.abs(sorted[i].at - target)) i++;
    chosen.add(sorted[i]);
  }
  return [...chosen];
}

/** Returns { text, marks: [{ code, line, at, page }], id }. `at` is the place in the original, from 0 to 1. */
export function plant(text, seed, starts) {
  if (text.trim().length < MIN) throw new Error(`This document is too short to test. Use one with at least ${MIN.toLocaleString("en-US")} characters, about half a page.`);
  if (new RegExp(MARK).test(text)) throw new Error("This document already has reading marks in it. Use the original copy.");

  const want = Math.min(WANT, Math.floor(text.length / 500));
  // the first line with anything on it, after a byte order mark and blank lines
  const start = /^\uFEFF?(?:[^\S\r\n]*(?:\r\n|\r|\n))*/.exec(text)[0].length;
  const ends = [{ at: start, kind: "start" }, { at: text.length, kind: "end" }];
  const { paragraphs, lines } = lineStarts(text, start);
  // paragraph breaks first; then line breaks; then, for very long lines, the gaps between sentences
  let places = [...ends, ...paragraphs];
  let chosen = spread(places, want, text.length);
  for (const more of [() => lines, () => sentenceStarts(text)]) {
    if (chosen.length >= Math.ceil(want * 0.75)) break;
    const taken = new Set(places.map((p) => p.at));
    places = places.concat(more().filter((p) => !taken.has(p.at) && p.at > start));
    chosen = spread(places, want, text.length);
  }
  if (chosen.length < 3) throw new Error("This document has no line breaks or sentence ends to put reading marks at.");

  const r = random(seed);
  const first = shuffle(r, FIRST), second = shuffle(r, SECOND), numbers = new Set();
  while (numbers.size < chosen.length) numbers.add(1000 + Math.floor(r() * 9000));
  const digits = [...numbers];
  const eol = /\r\n|\r|\n/.exec(text)?.[0] ?? "\n";
  const gap = paragraphs.length ? eol + eol : eol;
  const pages = Math.ceil(text.length / PAGE);

  let out = "", done = 0;
  const marks = chosen.map((place, i) => {
    const code = `${first[i]}-${second[i]}-${digits[i]}`;
    const line = lineOf(code);
    let added;
    if (place.kind === "sentence") added = `${line} `;
    else if (place.kind === "line") added = line + eol;
    else if (place.kind !== "end") added = line + gap;
    else added = /[\r\n]$/.test(text) ? line + eol : gap + line;
    out += text.slice(done, place.at) + added;
    done = place.at;
    const page = starts ? pageAt(starts, place.kind === "end" ? text.trimEnd().length - 1 : place.at)
      : Math.min(pages, Math.floor(place.at / PAGE) + 1);
    return { code, line, at: place.at / text.length, page };
  });
  return { text: out + text.slice(done), marks, id: `own-${marks[0].code.split("-")[2]}${marks.at(-1).code.split("-")[2]}` };
}

/** The message to paste into the AI. It names no mark and does not say how many there are. */
export function ask() {
  return `I have given you a document. Read all of it, from the first line to the last.

Some short lines in it are reading marks. Each stands in square brackets, begins with the words "Reading mark" and ends with a code.
List every reading mark you can see, in the order they appear, one per line. Copy each code exactly. Do not guess or make one up.
If you were given only part of the document, or only excerpts of it, say so.`;
}

// Undo what a chat window does to text: odd hyphens, bold, code marks, backslashes, invisible characters
const plain = (s) => s.normalize("NFKC").toLowerCase()
  .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF*`~\\]/g, "")
  .replace(/[\u2010-\u2015\u2212]/g, "-")
  .replace(/_/g, " ");
const GAP = "[^a-z0-9]{0,4}";

/** Which marks the reply lists. cutAfter is set when two or more are missing and all come after the last one found. */
export function check(planted, reply) {
  let rest = plain(String(reply));
  const found = [], missed = [];
  for (const { code, at, page } of planted.marks) {
    const pattern = new RegExp(`(?<![a-z])${code.split("-").join(GAP)}(?!\\d)`, "g");
    const seen = pattern.test(rest);
    if (seen) rest = rest.replace(pattern, " | ");
    (seen ? found : missed).push({ code, at, page });
  }
  // anything left that has the shape of a mark, and is not simply part of the user's own document
  const original = plain(clean(planted.text));
  const shape = new RegExp(`(?<![a-z0-9-])(?:[a-z]{3,} ?- ?[a-z]{3,} ?- ?\\d{3,5}|(?:${FIRST.join("|")})${GAP}(?:${SECOND.join("|")})${GAP}\\d{3,5})(?![a-z0-9-])`, "g");
  const invented = [...new Set((rest.match(shape) ?? []).filter((s) => !original.includes(s)).map((s) => s.replace(/[^a-z0-9]+/g, "-")))];
  const last = found.at(-1) ?? null;
  const cut = last && missed.length >= 2 && missed.every((m) => m.at > last.at);
  return { found, missed, invented, lastFoundAt: last ? last.at : null, cutAfter: cut ? { at: last.at, page: last.page } : null };
}

// ---- Looking for words the AI said are missing. It says where the words are, never what the document means.

// Scripts written without spaces between words, where a whole-word rule would find nothing
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const WORD = String.raw`[\p{L}\p{M}\p{N}]`;
const SMALL = new Set("a an and any are as at be been by can do does for from has have how if in is it its may my no not of on or our shall should that the their there these this to was we what when where which who will with would you your".split(" "));
const AROUND = 90;

const trim = (query) => query.normalize("NFC").trim().replace(/[.,;:?!]+$/, "").replace(/^(["“„'‘])([\s\S]*)(["”'’])$/, "$2").trim();

/** The words of a phrase that are worth searching one at a time. Empty for a single word. */
export function mainWords(query) {
  const words = trim(query).split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "")).filter((w) => w && !SMALL.has(w.toLowerCase()));
  return trim(query).split(/\s+/).length > 1 ? [...new Set(words)] : [];
}

// a word split at the end of a line: "termi-" and then "nation"
const SPLIT = String.raw`(?:[-‐\u00ad][ \t]*\r?\n\s*)?`;

function pageAt(starts, offset) {
  return starts.findLastIndex(start => start <= offset) + 1;
}

// Try regular plurals, past tenses and -ate/-ation pairs. Count only whole words.
function variants(text, query) {
  const candidates = new Set();
  const words = /\s/.test(query) ? mainWords(query.toLowerCase()) : [query.toLowerCase()];
  for (const word of words) {
    if (!/^[a-z]{3,}$/.test(word) || SMALL.has(word)) continue;
    if (!word.endsWith("s")) candidates.add(word + "s");
    const base = word.replace(/(?<!s)s$/, "").replace(/ation$/, "ate");
    const forms = base.endsWith("ed") ? [base.slice(0, -1), base.slice(0, -2)] : [base];
    for (const form of forms) {
      candidates.add(form);
      candidates.add(form + "s");
      candidates.add(form + (form.endsWith("e") ? "d" : "ed"));
      if (form.endsWith("ate")) candidates.add(form.slice(0, -1) + "ion");
    }
  }
  for (const word of words) candidates.delete(word);
  text = text.replace(/[-‐\u00ad][ \t]*\r?\n\s*(?=\p{Ll})/gu, "");
  const counts = new Map();
  if (candidates.size) {
    // the character before is checked afterwards: a lookbehind at every position is slow
    const inWord = new RegExp(WORD, "u");
    for (const { 0: match, index } of text.matchAll(new RegExp(`(?:${[...candidates].join("|")})(?!${WORD})`, "giu"))) {
      if (index && inWord.test(text[index - 1])) continue;
      const word = match.toLowerCase();
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return Object.fromEntries(counts);
}

/**
 * Where the words are: { total, places: [{ before, match, after, at }], inside, variants }. `at` is from 0 to 1.
 * Whole words unless `whole` is false. When there are none, `inside` names the longer words that hold the same letters.
 * `from` and `to` are the place in the text itself. `bare` skips `inside` and `variants`.
 */
export function find(text, query, starts, { whole: wholeWords = true, bare = false } = {}) {
  const words = trim(query);
  if (!words) return { total: 0, places: [], inside: [], variants: {} };
  text = text.normalize("NFC");
  const pattern = (split) => words.replace(/\s+|['‘’‚‛′]|["“”„‟″]|(?<=\p{L})[-‐‑](?=\p{L})|[-‐‑]|(?<=\p{L}\p{M}*)(?=\p{L})|[\\^$.*+?()[\]{}|]/gu, (c, at) =>
    c === "" ? split
      : /^\s/.test(c) ? "\\s+"
        : /['‘’‚‛′]/.test(c) ? "['‘’‚‛′]"
          : /["“”„‟″]/.test(c) ? '["“”„‟″]'
            : /[-‐‑]/.test(c) ? (/\p{L}/u.test(words[at + 1] ?? "") ? "[-‐‑]\\s*" : "[-‐‑]")
              : `\\${c}`);
  const edge = (c) => new RegExp(WORD, "u").test(c) && !UNSPACED.test(c);
  const first = words[0], last = words.at(-1);
  const body = pattern("");
  const whole = (split) => !wholeWords ? pattern(split) : (edge(first) ? `(?<!${WORD})` : "") + (/\p{N}/u.test(first) ? String.raw`(?<!\p{N}[.,])` : "")
    + pattern(split)
    + (/\p{N}/u.test(last) ? String.raw`(?![.,]\p{N})` : "") + (edge(last) ? `(?!${WORD})` : "");

  const matches = [...text.matchAll(new RegExp(whole(""), "giu"))];
  // words split at a line end are looked for only around the places where that happens: trying it everywhere is slow
  const near = words.length + 40, joined = new RegExp(whole(SPLIT), "giu");
  const known = new Set(matches.map((m) => m.index));
  for (const { index } of text.matchAll(/[-‐\u00ad][ \t]*\r?\n/g)) {
    const from = Math.max(0, index - near);
    for (const m of text.slice(from, index + near).matchAll(joined)) {
      m.index += from;
      if (m.index <= index && m.index + m[0].length > index && !known.has(m.index)) known.add(m.index), matches.push(m);
    }
  }
  matches.sort((a, b) => a.index - b.index);
  const places = matches.map((m) => {
    const end = m.index + m[0].length;
    let before = text.slice(Math.max(0, m.index - AROUND), m.index).replace(/\s+/g, " ");
    let after = text.slice(end, end + AROUND).replace(/\s+/g, " ");
    // no half words at the cut ends
    if (m.index > AROUND) before = before.replace(/^\S* /, "");
    if (end + AROUND < text.length) after = after.replace(/ \S*$/, "");
    const place = { before: before.trimStart(), match: m[0].replace(/\s+/g, " "), after: after.trimEnd(), at: m.index / text.length, from: m.index, to: end };
    if (starts) place.page = pageAt(starts, m.index);
    return place;
  });

  const inside = new Set();
  if (!places.length && !bare) {
    const left = new RegExp(`${WORD}*$`, "u"), right = new RegExp(`^${WORD}*`, "u");
    for (const m of text.matchAll(new RegExp(body, "giu"))) {
      const end = m.index + m[0].length;
      const word = left.exec(text.slice(Math.max(0, m.index - 30), m.index))[0] + m[0] + right.exec(text.slice(end, end + 30))[0];
      if (word.length > m[0].length) inside.add(word.toLowerCase());
      if (inside.size === 6) break;
    }
  }
  return { total: places.length, places, inside: [...inside], variants: places.length || bare ? {} : variants(text, words) };
}

/**
 * Places for the other terms of every row the query names: { words: [{ word, count }], places: [{ ..., word }] }.
 * Whole words only. No place is counted twice, or again when it is already among `exact`.
 */
export function related(text, query, rows, starts, exact = []) {
  const only = { bare: true };
  const has = (within, term) => find(within, term, undefined, only).total > 0;
  const terms = new Set(rows.filter((row) => row.some((term) => has(query, term))).flat());
  const all = [...terms].filter((term) => !has(query, term))
    .flatMap((word) => find(text, word, starts, only).places.map((place) => ({ ...place, word })));
  const taken = [...exact], places = [];
  // the longer term wins where two overlap: "written notice" rather than "notice"
  for (const place of all.sort((a, b) => (b.to - b.from) - (a.to - a.from))) {
    if (taken.some((other) => place.from < other.to && other.from < place.to)) continue;
    taken.push(place);
    places.push(place);
  }
  places.sort((a, b) => a.from - b.from);
  const counts = new Map();
  for (const { word } of places) counts.set(word, (counts.get(word) ?? 0) + 1);
  return { words: [...counts].map(([word, count]) => ({ word, count })), places };
}

/** The words in own.html#words=..., as plain text of at most 100 characters. */
export function hashWords(hash) {
  const found = /^#words=([^&]*)/.exec(hash ?? "");
  if (!found) return "";
  try { return decodeURIComponent(found[1]).replace(/\s+/g, " ").trim().slice(0, 100).trim(); } catch { return ""; }
}

// The two search settings, kept on this device when the browser allows it
const OPTIONS = "halfread-search";
export function loadOptions(storage = () => localStorage) {
  let was = null;
  try { was = JSON.parse(storage().getItem(OPTIONS)); } catch { /* storage refused, or nothing kept */ }
  return { related: was?.related !== false, whole: was?.whole !== false };
}
export function saveOptions(options, storage = () => localStorage) {
  try { storage().setItem(OPTIONS, JSON.stringify(options)); } catch { /* they last until the page is closed */ }
}
