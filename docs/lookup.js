// Stateful Swarms' section rules, copied from Python (src/swarm/section_index.py).
// `original` is upstream commit df49048, `fixed` is our pull request #60.
// check_parity.py compares both with the real Python code on 510 contracts.

export const LIMIT = 24000;

const HEADINGS = [
  [1, /^#{1}\s+(.+)$/],
  [1, /^(ARTICLE|Article)\s+[IVXLCDM\d]+/],
  [2, /^(SECTION|Section)\s+[\d.]+/],
  [2, /^#{2}\s+(.+)$/],
  [3, /^#{3}\s+(.+)$/],
  [3, /^\s*\d+\.\d+\s+[A-Z]/],
  [1, /^(EXHIBIT|Exhibit|SCHEDULE|Schedule)\s+[A-Z\d]/],
  [1, /^#\s*Page\s+\d+/],
];

export function buildIndex(text) {
  const sections = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const stripped = line.trim();
    const hit = HEADINGS.find(([, pattern]) => pattern.test(stripped));
    if (hit) {
      if (sections.length) sections.at(-1).end = offset;
      sections.push({
        name: stripped.replace(/^#+/, "").trim().slice(0, 120),
        start: offset, end: text.length, level: hit[0],
      });
    }
    offset += line.length + 1;
  }
  if (!sections.length) sections.push({ name: "Full Document", start: 0, end: text.length, level: 1 });
  return sections;
}

// Every lookup returns { spans: [[start, end]], notes: [text shown to the worker], via: matched section or null }

export function original(text, sections, wanted) {
  const name = wanted.toLowerCase().trim();
  const hit = sections.find((s) => s.name.toLowerCase().trim() === name)
    ?? sections.find((s) => s.name.toLowerCase().includes(name) || name.includes(s.name.toLowerCase()));
  const [start, end] = hit ? [hit.start, hit.end] : [0, text.length];
  return { spans: [[start, Math.min(end, start + LIMIT)]], notes: [], via: hit ?? null };
}

const WHOLE = new Set([
  "all", "full", "all sections", "all text", "document", "full document", "full text",
  "entire document", "entire text", "entire contract", "whole document", "whole contract",
]);
const LABELS = new Set(["section", "sec", "clause"]);
const REFERENCE = /\b(article|exhibit|schedule)s?\s+([ivxlcdm]+|\d+(?:\.\d+)*|[a-z])\b|(?<![\w.$])(\d+(?:\.\d+)+)(?![\w%])/gi;
const FILLER = new Set([...LABELS, "sections", "clauses", "article", "articles", "exhibit", "exhibits",
  "schedule", "schedules", "and", "of", "the", "in", "or", "to", "through"]);
const RANGE = /\d\s*(?:[-\u2013\u2014]|to|through)[\s\u00a7]*(?:sections?\s*)?\d/i;

// Python's repr(): picks the quote mark and escapes unusual spaces
const quote = (name) => {
  const mark = name.includes("'") && !name.includes('"') ? '"' : "'";
  return mark + name.replaceAll("\\", "\\\\").replaceAll(mark, `\\${mark}`).replaceAll("\t", "\\t")
    .replace(/(?! )[\p{Z}\p{C}]/gu, (c) => {
      const code = c.codePointAt(0);
      return code < 256 ? `\\x${code.toString(16).padStart(2, "0")}` : `\\u${code.toString(16).padStart(4, "0")}`;
    }) + mark;
};
const words = (value) => value.toLowerCase().match(/[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*/gu) ?? [];
const contains = (all, part) =>
  part.length > 0 && all.some((_, i) => part.every((w, k) => all[i + k] === w));
const same = (a, b) => a.length === b.length && a.every((w, i) => w === b[i]);

const unique = (list) => [...new Set(list)];

// Position of the next heading of the same or a higher level, where section i ends
function nextPeer(sections, i) {
  const k = sections.findIndex((s, n) => n > i && s.level <= sections[i].level);
  return k < 0 ? sections.length : k;
}

const bodyOf = (text, s) => {
  const all = text.slice(s.start, s.end);
  const line = all.indexOf("\n");
  return line < 0 ? "" : all.slice(line + 1);
};

// Drop a heading with no text when a later hit has the same heading, less a page number, and text
function dropContentsLines(text, sections, names, hits) {
  if (hits.length < 2) return hits;
  const hasText = (i) => sections.slice(i, nextPeer(sections, i)).some((s) => bodyOf(text, s).trim());
  const withText = new Set(hits.filter(hasText));
  const last = new Map([...withText].map((i) => [names[i].join(" "), i]));
  return hits.filter((i) => {
    if (withText.has(i)) return true;
    const name = names[i];
    const titles = name.length > 2 && /^\d{1,3}$/.test(name.at(-1)) ? [name, name.slice(0, -1)] : [name];
    return !titles.some((t) => (last.get(t.join(" ")) ?? -1) > i);
  });
}

function repeatNote(sections, label, hits) {
  const places = hits.slice(0, 4).map((i) => {
    const parent = sections.slice(0, i).findLast((p) => p.level < sections[i].level);
    return parent ? `under ${quote(parent.name.slice(0, 60))}` : `as ${quote(sections[i].name.slice(0, 60))}`;
  });
  if (hits.length > 4) places.push("...");
  return `[${label.slice(0, 60)} appears ${hits.length} times, in this order: ${places.join("; ")}.]`;
}

// Words of the request that no returned section accounts for, such as IX in "Articles I and IX"
function unmatchedWords(text, sections, wanted, found) {
  const returned = new Set(found.flatMap((i) => words(sections[i].name)));
  const others = new Set(sections.flatMap((s, i) => (found.includes(i) ? [] : words(s.name))));
  const titles = found.map((i) => {
    const opening = words(`${sections[i].name}\n${bodyOf(text, sections[i]).trimStart().slice(0, 200)}`);
    return opening.slice(/^\p{L}+$/u.test(opening[0]) ? 2 : 1).filter((w) => !FILLER.has(w));
  });
  const request = wanted.replace(/\([a-z0-9]{1,4}\)/gi, " ").replace(REFERENCE, "\n");
  return request.split("\n").flatMap((part) => {
    const asked = words(part).filter((w) => !FILLER.has(w));
    const repeated = Math.max(...titles.map((t) => {
      const k = asked.findIndex((w, n) => t[n] !== w);
      return k < 0 ? asked.length : k;
    }));
    const isList = /^\s*(?:[,;&/]|and\b|or\b)/i.test(part);
    return asked.filter((w, n) => (n < repeated ? isList && others.has(w) : isList || others.has(w) || !returned.has(w)));
  });
}

function findSections(text, sections, wanted) {
  const names = sections.map((s) => words(s.name));
  const where = (test) => names.flatMap((n, i) => (test(n) ? [i] : []));
  const real = (hits) => dropContentsLines(text, sections, names, hits);
  const request = words(wanted);
  const exact = where((n) => n.length > 0 && same(n, request));
  const asked = exact.length ? [[wanted, exact]] : [...wanted.matchAll(REFERENCE)].map((m) => [m[0], m[3]
    ? where((n) => (LABELS.has(n[0]) ? n[1] : n[0]) === m[3])
    : where((n) => n[0] === m[1].toLowerCase() && n[1] === m[2].toLowerCase())]);

  let found = [];
  const notes = [];
  for (const [label, all] of asked) {
    const hits = real(all);
    if (hits.length > 1) notes.push(repeatNote(sections, label, hits));
    found.push(...hits);
  }
  if (found.length) {
    found = unique(found).sort((a, b) => a - b);
    if (!exact.length) {
      const missing = [...asked.filter(([, hits]) => !hits.length).map(([label]) => label),
        ...unmatchedWords(text, sections, wanted, found)];
      if (missing.length) notes.push(`[Not found: ${unique(missing).join(", ")}.]`);
      if (RANGE.test(wanted)) notes.push("[Ranges are not expanded: only the sections named are included.]");
    }
    return { found, notes: unique(notes) };
  }

  const starts = real(where((n) => request.length > 0 && request.every((w, k) => n[k] === w)));
  if (starts.length > 1) return { found: starts, notes: [repeatNote(sections, wanted, starts)] };
  const inside = where((n) => contains(request, n));
  const around = where((n) => contains(n, request));
  if (!inside.length && !around.length) return { found: [], notes: [] };
  const i = inside.length
    ? inside.reduce((best, k) => (names[k].length > names[best].length ? k : best))
    : real(around)[0];
  return { found: [i], notes: [`[Closest heading: ${quote(sections[i].name)}.]`] };
}

export function fixed(text, sections, request) {
  const wanted = request.trim();
  const isHeading = sections.some((s) => s.name.toLowerCase() === wanted.toLowerCase());
  let spans = [[0, text.length]];
  let notes = [];
  if (wanted !== "" && wanted !== "*" && (isHeading || !WHOLE.has(words(wanted).join(" ")))) {
    const r = findSections(text, sections, wanted);
    if (r.found.length) {
      notes = r.notes;
      spans = [];
      let covered = 0;
      for (const i of r.found) {
        const stop = nextPeer(sections, i);
        if (stop <= covered) continue; // inside a section already returned
        spans.push([sections[i].start, stop < sections.length ? sections[stop].start : text.length]);
        covered = stop;
      }
    } else notes = [`[Section ${quote(wanted)} was not found. This is the start of the document.]`];
  }
  const total = spans.reduce((n, [a, b]) => n + b - a, 0) + spans.length - 1;
  if (total > LIMIT) notes = [...notes, `[First ${LIMIT} of ${total} characters.]`];
  // Cut the spans to the limit; one newline is placed between two spans
  const shown = [];
  let left = LIMIT;
  for (const [a, b] of spans) {
    if (left > 0) shown.push([a, Math.min(b, a + left)]);
    left -= b - a + 1;
  }
  return { spans: shown, notes, via: null };
}

export const handed = (text, result) =>
  result.notes.map((n) => `${n}\n`).join("") + result.spans.map(([a, b]) => text.slice(a, b)).join("\n");
