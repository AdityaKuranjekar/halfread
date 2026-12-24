// Stateful Swarms' section rules, copied from Python (src/swarm/section_index.py).
// `original` is upstream commit df49048, `fixed` is our branch fix/section-lookup.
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
const OVERLAP = 2000;

// Python's repr(): picks the quote mark and escapes unusual spaces
const quote = (name) => {
  const mark = name.includes("'") && !name.includes('"') ? '"' : "'";
  return mark + name.replaceAll("\\", "\\\\").replaceAll(mark, `\\${mark}`).replaceAll("\t", "\\t")
    .replace(/(?! )[\p{Z}\p{C}]/gu, (c) => {
      const code = c.codePointAt(0);
      return code < 256 ? `\\x${code.toString(16).padStart(2, "0")}` : `\\u${code.toString(16).padStart(4, "0")}`;
    }) + mark;
};
const words = (value) => value.toLowerCase().match(/[a-z0-9]+(?:\.[a-z0-9]+)*/g) ?? [];
const contains = (all, part) =>
  part.length > 0 && all.some((_, i) => part.every((w, k) => all[i + k] === w));
const same = (a, b) => a.length === b.length && a.every((w, i) => w === b[i]);

function spanOf(text, sections, i) {
  const next = sections.slice(i + 1).find((s) => s.level <= sections[i].level);
  return [sections[i].start, next ? next.start : text.length];
}

function findSpans(text, sections, wanted) {
  const names = sections.map((s) => words(s.name));
  const longest = (hits) => hits.map((i) => spanOf(text, sections, i))
    .reduce((best, x) => (x[1] - x[0] > best[1] - best[0] ? x : best));
  const where = (test) => names.flatMap((n, i) => (test(n) ? [i] : []));

  const asked = words(wanted);
  const exact = where((n) => n.length > 0 && same(n, asked));
  if (exact.length) return { spans: [longest(exact)], notes: [] };

  const found = [];
  const missing = [];
  for (const m of wanted.matchAll(REFERENCE)) {
    const hits = m[3]
      ? where((n) => n[0] === m[3] || (LABELS.has(n[0]) && n[1] === m[3]))
      : where((n) => n[0] === m[1].toLowerCase() && n[1] === m[2].toLowerCase());
    if (hits.length) found.push(longest(hits));
    else missing.push(m[0]);
  }
  if (found.length) {
    const unique = found.filter((a, i) => found.findIndex((b) => same(a, b)) === i)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return {
      spans: unique.filter((a) => !unique.some((b) => !same(a, b) && b[0] <= a[0] && a[1] <= b[1])),
      notes: missing.length ? [`[Not found: ${missing.join(", ")}.]`] : [],
    };
  }
  const near = where((n) => contains(asked, n));
  const i = near.length
    ? near.reduce((best, k) => (names[k].length > names[best].length ? k : best))
    : names.findIndex((n) => contains(n, asked));
  if (i < 0) return { spans: [], notes: [] };
  return { spans: [spanOf(text, sections, i)], notes: [`[Closest heading: ${quote(sections[i].name)}.]`] };
}

export function fixed(text, sections, request) {
  let wanted = request.trim();
  let part = 1;
  const m = wanted.match(/^([\s\S]*?)\s*\(part (\d+)\)$/i);
  if (m) [wanted, part] = [m[1], Math.max(1, Number(m[2]))];

  let spans = [[0, text.length]];
  let notes = [];
  if (wanted !== "" && wanted !== "*" && !WHOLE.has(words(wanted).join(" "))) {
    const r = findSpans(text, sections, wanted);
    if (r.spans.length) ({ spans, notes } = r);
    else notes = [`[Section ${quote(wanted)} was not found. This is the start of the document.]`];
  }
  const total = spans.reduce((n, [a, b]) => n + b - a, 0) + spans.length - 1;
  const from = (part - 1) * (LIMIT - OVERLAP);
  if (from && from >= total) {
    return { spans: [], notes: [`[There is no part ${part}: this text has ${total} characters.]`], via: null };
  }
  const to = Math.min(total, from + LIMIT);
  if (to - from < total) {
    const more = to < total ? ` For more, ask for "${wanted || "all"} (part ${part + 1})".` : "";
    notes = [...notes, `[Characters ${from + 1} to ${to} of ${total}.${more}]`];
  }
  // Cut the spans to the characters from..to; one newline is placed between two spans
  const shown = [];
  let at = 0;
  for (const [a, b] of spans) {
    const lo = Math.max(a, a + from - at);
    const hi = Math.min(b, a + to - at);
    if (hi > lo) shown.push([lo, hi]);
    at += b - a + 1;
  }
  return { spans: shown, notes, via: null };
}

export const handed = (text, result) =>
  result.notes.map((n) => `${n}\n`).join("") + result.spans.map(([a, b]) => text.slice(a, b)).join("\n");
