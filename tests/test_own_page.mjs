// Tests for docs/own.js, docs/docx.js, docs/sample.js and docs/own-page.js. Run: node --test tests/test_own_page.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync, crc32 } from "node:zlib";
import { build } from "../docs/contract.js";
import { plant, ask, check, clean, find, mainWords, PAGE, related, hashWords, loadOptions, saveOptions } from "../docs/own.js";
import { WORDS } from "../docs/words.js";
import { toDocx, fromDocx, LIMITS } from "../docs/docx.js";
import { SAMPLE, SAMPLE_NAME, SAMPLE_WORDS } from "../docs/sample.js";

const sentence = "The depot manager records each pallet before the morning shift begins. ";
const paragraphs = (n, eol = "\n") => Array.from({ length: n }, (_, i) => `Clause ${i + 1}. ${sentence.repeat(3).trim()}`).join(eol + eol);
const list = (planted, marks = planted.marks) => marks.map((m) => m.line).join("\n");
const codes = (items) => items.map((m) => m.code);

const DOCUMENTS = {
  paragraphs: paragraphs(60),
  trailingNewline: paragraphs(60) + "\n",
  blankEnds: "\n\n  \n" + paragraphs(60) + "\n\n\n",
  crlf: paragraphs(60, "\r\n") + "\r\n",
  oldMac: paragraphs(60, "\r"),
  bom: "\uFEFF" + paragraphs(60),
  linesOnly: Array(200).fill(sentence.trim()).join("\n"),
  giantLine: sentence.repeat(300),
  giantNoTrailingSpace: sentence.repeat(300).trim(),
  unicode: Array(100).fill("Überprüfung der Lieferung 📦 erfolgt täglich. Ωμέγα ok.").join("\n\n"),
  chinese: "仓库经理每天早上记录每个托盘。".repeat(400),
  contract: build(48213, "L").text,
  twoMegabytes: paragraphs(9000),
  shortest: paragraphs(7),
};

for (const [name, original] of Object.entries(DOCUMENTS)) {
  test(`plant and clean: ${name}`, () => {
    const p = plant(original, 7);
    assert.equal(clean(p.text), original);
    assert.ok(p.marks.length >= 3 && p.marks.length <= 12);
    if (original.length >= 6000) assert.ok(p.marks.length >= 9, `only ${p.marks.length}`);
    assert.ok(p.marks[0].at < 0.01);
    assert.equal(p.marks.at(-1).at, 1);
    const at = p.marks.map((m) => p.text.indexOf(m.line));
    assert.ok(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])));
    assert.equal(new Set(codes(p.marks)).size, p.marks.length);
    const result = check(p, list(p));
    assert.equal(result.found.length, p.marks.length);
    assert.deepEqual(result.invented, []);
  });
}

test("marks are evenly spaced", () => {
  const p = plant(DOCUMENTS.paragraphs, 1);
  assert.equal(p.marks.length, 12);
  p.marks.forEach((m, i) => assert.ok(Math.abs(m.at - i / 11) < 0.02));
});

test("never inside a sentence", () => {
  // hard-wrapped, as text from a PDF is, with a blank line in the middle of a sentence
  const wrapped = "The Supplier must carry liability insurance of at\n\nleast the sum stated, and must, on request,\nshow the policy to Mr.\nSmith of the U.S. office. It stays in force.\n".repeat(60);
  for (const text of [wrapped, DOCUMENTS.giantLine, "He met Dr. Jones of the U.S. Navy at No. 4 Main St. today. ".repeat(100)]) {
    const p = plant(text, 3);
    assert.equal(clean(p.text), text);
    for (const m of p.marks.slice(1, -1)) {
      const before = p.text.slice(0, p.text.indexOf(m.line)).replace(/\[Reading mark[^\]]*\]\s*$/, "").trimEnd();
      assert.match(before, /[.!?]$/);
      assert.doesNotMatch(before, /(Mr|Dr|No|St|U\.S)\.$/);
    }
  }
});

test("each mark in a document with line breaks is on its own line", () => {
  for (const text of [DOCUMENTS.paragraphs, DOCUMENTS.crlf, DOCUMENTS.linesOnly]) {
    const lines = plant(text, 2).text.split(/\r\n|\n/);
    assert.equal(lines.filter((l) => /^\[Reading mark: [a-z]+-[a-z]+-\d{4}\]$/.test(l)).length, 12);
  }
});

test("too short, nowhere to put marks, or already marked", () => {
  assert.throws(() => plant("Hello.", 1), /too short/);
  assert.throws(() => plant(" ".repeat(5000), 1), /too short/);
  assert.throws(() => plant("a".repeat(5000), 1), /no line breaks/);
  assert.throws(() => plant(plant(DOCUMENTS.paragraphs, 1).text, 2), /already has reading marks/);
});

test("the seed decides the marks, and nothing gives away the others", () => {
  const a = plant(DOCUMENTS.paragraphs, 5), b = plant(DOCUMENTS.paragraphs, 5), c = plant(DOCUMENTS.paragraphs, 6);
  assert.deepEqual(a, b);
  assert.notDeepEqual(codes(a.marks), codes(c.marks));
  for (const m of a.marks) assert.match(m.line, /^\[Reading mark: [a-z]+-[a-z]+-\d{4}\]$/);
  for (const part of [0, 1, 2]) assert.equal(new Set(codes(a.marks).map((s) => s.split("-")[part])).size, 12);
  assert.doesNotMatch(ask(a), /\d/);
  for (const m of a.marks) assert.ok(!ask(a).includes(m.code.split("-")[0]));
});

test("replies as chat windows write them", () => {
  const p = plant(DOCUMENTS.paragraphs, 9);
  const styles = [
    (a, b, n) => `${a.toUpperCase()}-${b.toUpperCase()}-${n}`,
    (a, b, n) => `- **${a}-${b}-${n}**`,
    (a, b, n) => `• Reading mark (${a}‑${b}‑${n})`,
    (a, b, n) => `1. \`${a}–${b}–${n}\``,
    (a, b, n) => `[Reading\u00a0mark: ${a} ${b} ${n}]`,
    (a, b, n) => `| ${a}_${b}_${n} |`,
    (a, b, n) => `\\[Reading mark: ${a}\\-${b}\\-${n}\\]`,
    (a, b, n) => `“${a[0].toUpperCase()}${a.slice(1)} ${b} #${n}”`,
    (a, b, n) => `**${a}**-**${b}**-**${n}**`,
    (a, b, n) => `${a}\u200b-${b}\u2212${n}.`,
    (a, b, n) => `${a} - ${b} - ${n}`,
    (a, b, n) => `ＲＥＡＤＩＮＧ ${a}-${b}-${n}`,
  ];
  const result = check(p, p.marks.map((m, i) => styles[i](...m.code.split("-"))).join("\n"));
  assert.deepEqual(codes(result.found), codes(p.marks));
  assert.deepEqual(result.invented, []);
  assert.equal(result.cutAfter, null);
  assert.equal(check(p, codes(p.marks).join(", ")).found.length, 12);
});

test("the instructions, an empty reply or plain talk find nothing", () => {
  const p = plant(DOCUMENTS.paragraphs, 9);
  for (const reply of [ask(p), `You asked: "${ask(p)}"`, "", "I cannot see any reading marks on pages 1-3 of 2024."]) {
    const result = check(p, reply);
    assert.deepEqual([result.found, result.invented, result.lastFoundAt, result.cutAfter], [[], [], null, null]);
    assert.equal(result.missed.length, 12);
  }
});

test("invented and mistyped marks, and words of the user's own document", () => {
  const p = plant(DOCUMENTS.paragraphs + "\n\nPart number east-wing-4400 applies.", 9);
  const [a, b, n] = p.marks[0].code.split("-");
  const wrong = `${a}-${b}-${(Number(n) % 9000) + 1000 === Number(n) ? 1000 : (Number(n) % 9000) + 1000}`;
  const result = check(p, `${wrong}\npurple-giraffe-1234\npurple-giraffe-1234\neast-wing-4400\nAmber Otter 99999`);
  assert.equal(result.found.length, 0);
  assert.deepEqual(result.invented.sort(), [wrong, "purple-giraffe-1234", "amber-otter-99999"].sort());
});

test("a cut is reported with its place and page", () => {
  const p = plant(DOCUMENTS.contract, 4);
  const result = check(p, list(p, p.marks.slice(0, 5)));
  assert.equal(result.lastFoundAt, p.marks[4].at);
  assert.deepEqual(result.cutAfter, { at: p.marks[4].at, page: p.marks[4].page });
  assert.equal(p.marks[4].page, Math.floor((p.marks[4].at * DOCUMENTS.contract.length) / PAGE) + 1);
  assert.equal(p.marks.at(-1).page, Math.ceil(DOCUMENTS.contract.length / PAGE));
  assert.equal(check(p, list(p, p.marks.filter((_, i) => i !== 5))).cutAfter, null);
  assert.equal(check(p, list(p, p.marks.slice(0, 11))).cutAfter, null);
});

test("2 MB is quick", () => {
  const start = performance.now();
  const p = plant(DOCUMENTS.twoMegabytes, 1);
  check(p, list(p));
  assert.ok(DOCUMENTS.twoMegabytes.length > 1_900_000);
  assert.ok(performance.now() - start < 1500);
});

// ---- looking for the words the AI said are missing

test("find: without caring about case, line breaks, spaces or the shape of quotes", () => {
  const text = "The fee is fixed. PRICE\r\n   Increase\u00a0notices are \u201cbinding\u201d; the buyer\u2019s copy counts.";
  assert.equal(find(text, "price increase").total, 1);
  assert.equal(find(text, "  Price   INCREASE. ").total, 1);
  assert.equal(find(text, '"binding"').total, 1);
  assert.equal(find(text, "\u201cprice increase\u201d").total, 1);
  assert.equal(find(text, "buyer's copy").total, 1);
  assert.equal(find("Cafe\u0301 rules.", "caf\u00e9").total, 1);
  assert.equal(find("A non\u2011compete term.", "non-compete").total, 1);
  assert.equal(find("Why (a+b)* ?", "(a+b)*").total, 1);
});

test("find: whole words, so all does not match shall", () => {
  const r = find("The Supplier shall deliver. Shall it? Overall, yes.", "all");
  assert.equal(r.total, 0);
  assert.deepEqual(r.places, []);
  assert.deepEqual(r.inside, ["shall", "overall"]);
  assert.equal(find("All of it, all-in, (all).", "all").total, 3);
  assert.deepEqual(find("All of it shall go.", "all").inside, []);
  assert.equal(find("It costs 1,500 or 2.5 units.", "500").total, 0);
  assert.equal(find("It costs 1,500 or 2.5 units.", "5").total, 0);
  assert.equal(find("It costs 500, not 5.", "5").total, 1);
  assert.equal(find(DOCUMENTS.chinese, "托盘").total, 400);
});

test("find: the place and the text around it", () => {
  const text = "a ".repeat(310) + "audit right" + " b".repeat(189);
  const [place] = find(text, "Audit").places;
  assert.equal(place.match, "audit");
  assert.equal(place.at, 620 / text.length);
  assert.ok(place.before.endsWith("a a ") && place.after.startsWith(" right b"));
  assert.ok(place.before.length <= 90 && place.after.length <= 90);
  const [only] = find("\n\naudit", "audit").places;
  assert.deepEqual([only.before, only.match, only.after], ["", "audit", ""]);
});

test("find: price increase against raise its prices", () => {
  const text = "The Supplier may raise its prices once a year.";
  assert.equal(find(text, "price increase").total, 0);
  assert.deepEqual(mainWords("price increase"), ["price", "increase"]);
  assert.deepEqual(find(text, "price").inside, ["prices"]);
  assert.equal(find(text, "prices").total, 1);
  assert.deepEqual(mainWords("The right of the buyer to an audit?"), ["right", "buyer", "audit"]);
  assert.deepEqual(mainWords("audit"), []);
  assert.deepEqual(find(text, "   ").places, []);
  assert.equal(find(text, "?").total, 0);
});

test("find: 2 MB is quick", () => {
  const start = performance.now();
  assert.equal(find(DOCUMENTS.twoMegabytes, "pallet").total, 27000);
  assert.equal(find(DOCUMENTS.twoMegabytes, "all").total, 0);
  find(DOCUMENTS.twoMegabytes, "price increase");
  assert.ok(performance.now() - start < 1500);
});

test("find: variants are counted separately and only offered after a miss", () => {
  const text = "Prices rose. PRICES fell. Priced for termination. Overpriced.";
  const result = find(text, "price and terminate");
  assert.equal(result.total, 0);
  assert.deepEqual(result.variants, { prices: 2, priced: 1, termination: 1 });
  assert.deepEqual(find("Price. Terminate.", "termination prices").variants, { terminate: 1, price: 1 });
  assert.deepEqual(find(text, "prices").variants, {});
});

// Tiny ASCII PDFs. Each argument is a page of text drawing commands.
function pdf(...pages) {
  const kids = pages.map((_, i) => `${4 + 2 * i} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${kids}] /MediaBox [0 0 612 792] /Resources << /Font << /F 3 0 R >> >> >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const commands of pages) {
    const stream = `BT /F 12 Tf 40 740 Td ${commands} ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let data = "%PDF-1.4\n", entries = "0000000000 65535 f \n";
  objects.forEach((object, i) => {
    entries += String(data.length).padStart(10, "0") + " 00000 n \n";
    data += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const size = objects.length + 1;
  data += `xref\n0 ${size}\n${entries}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${data.length}\n%%EOF\n`;
  return new TextEncoder().encode(data).buffer;
}

test("PDF: lines, split words, page offsets and progress", async () => {
  const { fromPdf } = await import("../docs/pdf.js");
  const progress = [];
  const { text, pages } = await fromPdf(pdf("(Pri) Tj (ces) Tj 60 0 Td (apply.) Tj 0 -16 Td (Termi-) Tj 0 -16 Td (nation) Tj", "(Notice) Tj"),
    (n, total) => progress.push([n, total]));
  assert.deepEqual(progress, [[1, 2], [2, 2]]);
  assert.deepEqual(pages, [0, text.indexOf("Notice")]);
  assert.equal(text.slice(0, pages[1]).trim(), "Prices apply.\nTermi-\nnation");
  assert.equal(find(text, "termination", pages).total, 1);
  assert.equal(find(text, "notice", pages).places[0].page, 2);
});

test("PDF: blank pages keep their numbers for searches and missed marks", async () => {
  const { fromPdf } = await import("../docs/pdf.js");
  const body = Array(15).fill(`(${sentence.trim()}) Tj 0 -16 Td`).join(" ");
  const { text, pages } = await fromPdf(pdf(body, "", "(Notice.) Tj 0 -16 Td " + body));
  assert.equal(text.slice(pages[1], pages[2]).trim(), "");
  assert.equal(find(text, "notice", pages).places[0].page, 3);
  const p = plant(text, 7, pages);
  assert.deepEqual(check(p, "").missed.map(m => m.page), [1, 3, 3]);
});

test("PDF: no text and damaged files have distinct errors", async () => {
  const { fromPdf } = await import("../docs/pdf.js");
  await assert.rejects(fromPdf(pdf("")), /This PDF is a picture of the pages\. We can't read words in it\./);
  await assert.rejects(fromPdf(new ArrayBuffer(0)), /damaged/);
});

test("PDF: a long extraction yields to timers and can be superseded", async () => {
  const { fromPdf } = await import("../docs/pdf.js");
  let yielded = false;
  const file = pdf(...Array(300).fill("(Notice.) Tj"));
  const { text, pages } = await fromPdf(file, (n) => {
    if (n === 1) setTimeout(() => { yielded = true; }, 0);
  });
  assert.ok(yielded);
  assert.equal(find(text, "notice", pages).places.at(-1).page, 300);

  const reading = new AbortController();
  const seen = [];
  await assert.rejects(fromPdf(pdf("(Old) Tj", "(More) Tj"), n => {
    seen.push(n);
    reading.abort();
  }, reading.signal), { name: "AbortError" });
  assert.deepEqual(seen, [1]);
});

// ---- Word files

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
// a small zip writer of its own, so that the reader is not only tested against toDocx
function zip(files, { method = 8, flags = 0, claim } = {}) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content), packed = method === 8 ? deflateRawSync(data) : data;
    const path = Buffer.from(name), local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(path.length, 26);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(claim ?? data.length, 24);
    entry.writeUInt16LE(path.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, path, packed);
    central.push(entry, path);
    offset += 30 + path.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, ...central, end]));
}
const word = (body, options) => zip({ "word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>` }, options);
const p = (inner) => `<w:p><w:r>${inner}</w:r></w:p>`;
const t = (s) => `<w:t xml:space="preserve">${s}</w:t>`;

test("round trip", async () => {
  for (const text of [build(12345, "S").text, "", "one", "a & b < c > d \"e\" 'f' &amp;", "\ttab\t\tstops\t", "\n\nblank\n\n", "  spaces  ", "📦 Ωμέγα 仓库 ]]>"]) {
    assert.equal(await fromDocx(toDocx(text).buffer), text);
  }
  assert.equal(await fromDocx(toDocx("a\r\nb\rc").buffer), "a\nb\nc");
});

test("characters XML forbids are dropped", async () => {
  assert.equal(await fromDocx(toDocx("a\u0000b\u0008c\u000bd\u000ce\u001ff\ud800g\udc00h\ufffei\uffffj😀")), "abcdefghij😀");
});

test("750,000 characters in under a second, also as one line", async () => {
  for (const text of [build(1, "X").text, "x&".repeat(375_000)]) {
    const start = performance.now();
    const file = toDocx(text);
    assert.ok(performance.now() - start < 1000);
    assert.equal(await fromDocx(file), text);
  }
});

test("compressed file as Word writes it: tables, breaks, tabs, changes, text boxes", async () => {
  const cell = (s) => `<w:tc>${p(t(s))}</w:tc>`;
  const body = [
    `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r>${t("A")}<w:tab/>${t("B")}<w:br/>${t("C &amp; &#x41;&#66;")}</w:r></w:p>`,
    "<w:p/>",
    `<w:tbl><w:tr>${cell("Name")}${cell("Sum")}</w:tr><w:tr><w:tc>${p(t("two"))}${p(t("lines"))}</w:tc>${cell("5")}</w:tr></w:tbl>`,
    `<w:tbl><w:tr><w:tc><w:tbl><w:tr>${cell("in")}${cell("side")}</w:tr></w:tbl>${p(t("after"))}</w:tc>${cell("out")}</w:tr></w:tbl>`,
    `<w:p><w:r>${t("kept")}</w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:moveFrom><w:r>${t("moved")}</w:r></w:moveFrom><w:ins><w:r>${t(" added")}</w:r></w:ins></w:p>`,
    `<w:p><w:r><mc:AlternateContent xmlns:mc="m"><mc:Choice><w:txbxContent>${p(t("box"))}</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>${p(t("box"))}</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r><w:r>${t("around")}</w:r></w:p>`,
  ].join("");
  assert.equal(await fromDocx(word(body).buffer), "A\tB\nC & AB\n\nName\tSum\ntwo lines\t5\nin\tside after\tout\nkept added\nbox\naround");
});

test("another namespace prefix, and another name for the main part", async () => {
  const file = zip({
    "_rels/.rels": '<Relationships><Relationship Id="a" Type="http://x/officeDocument" Target="/word/document2.xml"/></Relationships>',
    "word/document2.xml": `<x:document xmlns:x="${W}"><x:body><x:p><x:r><x:t>hi</x:t></x:r></x:p></x:body></x:document>`,
  });
  assert.equal(await fromDocx(file), "hi");
});

test("clear errors", async () => {
  const good = toDocx("hello");
  const corrupt = word(p(t("hello ".repeat(100))));
  corrupt.fill(0xff, 50, 70);
  const flipped = Uint8Array.from(good);
  flipped[Buffer.from(good).indexOf("hello")] ^= 1;
  const cases = [
    [new Uint8Array(0), /not a Word/],
    [new TextEncoder().encode("just some plain text, not a zip at all"), /not a Word/],
    [Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, ...Array(100).fill(0)]), /password-protected/],
    [zip({ "xl/workbook.xml": "<a/>" }), /not a Word/],
    [word(p(t("x")), { flags: 1 }), /password-protected/],
    [good.slice(0, good.length - 40), /damaged/],
    [Uint8Array.from([0x50, 0x4b, ...good.slice(200)]), /damaged/],
    [corrupt, /damaged/],
    [flipped, /damaged/],
    [zip({ "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p>` }), /damaged/],
  ];
  for (const [bytes, message] of cases) await assert.rejects(fromDocx(bytes), message);
});

test("zip bombs are stopped, whether the size is honest or not", async () => {
  await assert.rejects(fromDocx(new Uint8Array(LIMITS.file + 1)), /too large/);
  const real = LIMITS.xml;
  LIMITS.xml = 1024 * 1024; // the real limit works the same way, only slower
  try {
    const huge = "0".repeat(LIMITS.xml + 1);
    await assert.rejects(fromDocx(zip({ "word/document.xml": huge })), /too large/);
    await assert.rejects(fromDocx(zip({ "word/document.xml": huge }, { claim: 100 })), /too large/);
  } finally {
    LIMITS.xml = real;
  }
});

test("a planted copy survives the trip through Word format", async () => {
  const original = DOCUMENTS.contract;
  const planted = plant(original, 11);
  assert.equal(clean(await fromDocx(toDocx(planted.text))), original);
});

const python = ["python", "python3"].find((c) => spawnSync(c, ["-I", "-c", "import zipfile"]).status === 0);
test("Python opens the file, and a file Python compresses reads back", { skip: !python && "no Python" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "own-"));
  try {
    const stored = join(dir, "a.docx"), packed = join(dir, "b.docx");
    const text = "ARTICLE 1. GOODS\n1.1 A & <b>\tÜ 📦\n\nEnd";
    writeFileSync(stored, toDocx(text));
    const script = `
import sys, zipfile, xml.dom.minidom as dom
src = zipfile.ZipFile(sys.argv[1])
assert src.testzip() is None
for name in src.namelist(): dom.parseString(src.read(name))
d = dom.parseString(src.read("word/document.xml"))
ps = d.getElementsByTagName("w:p")
assert len(ps) == 4 and ps[0].getElementsByTagName("w:pStyle")[0].getAttribute("w:val") == "Heading1"
with zipfile.ZipFile(sys.argv[2], "w", zipfile.ZIP_DEFLATED) as out:
    for name in src.namelist(): out.writestr(name, src.read(name))
try:
    import docx
except ImportError:
    print("no python-docx")
else:
    q = docx.Document(sys.argv[1]).paragraphs
    assert q[0].style.name == "Heading 1" and len(q) == 4
`;
    const run = spawnSync(python, ["-I", "-c", script, stored, packed], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(await fromDocx(readFileSync(packed)), text);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("find: words split at the end of a line are still found", () => {
  assert.equal(find("The non-\ncompete runs for the termi-\nnation period.", "non-compete").total, 1);
  assert.equal(find("The non-\ncompete runs for the termi-\r\n  nation period.", "Termination period").total, 1);
  assert.deepEqual(find("Two termi-\nnations.", "termination").variants, { terminations: 1 });
  assert.equal(find("A self-funded plan (50%) at $5.", "(50%)").total, 1);
  assert.equal(find("Pay 10-20 days", "10-20").total, 1);
});

test("Word: hidden text is left out", async () => {
  const run = (props, words) => `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${words}</w:t></w:r>`;
  const got = await fromDocx(word(`<w:p>${run("", "Seen ")}${run("<w:vanish/>", "SECRET ")}${run('<w:vanish w:val="0"/>', "too")}</w:p>`));
  assert.equal(got, "Seen too");
});

// ---- related words and search settings

test("related: exclusive finds nowhere else and anyone but", () => {
  const text = "In Kenya, and nowhere else, the Buyer shall not buy from anyone but the Supplier.";
  assert.equal(find(text, "exclusive").total, 0);
  const r = related(text, "Exclusive", WORDS);
  assert.deepEqual(r.words, [{ word: "nowhere else", count: 1 }, { word: "anyone but", count: 1 }]);
  assert.deepEqual(r.places.map((p) => p.match), ["nowhere else", "anyone but"]);
  assert.deepEqual(related(text, "pallet", WORDS), { words: [], places: [] });
  assert.deepEqual(related(text, "inexclusive", WORDS).places, []);
});

test("related: no place twice, and none that the exact words already show", () => {
  const text = "Written notice is needed. Notices go by post. Give notice.";
  const exact = find(text, "notice").places;
  const r = related(text, "notice", WORDS, undefined, exact);
  assert.deepEqual(r.places.map((p) => p.match), ["Notices"]);
  const all = related(text, "notify", WORDS).places;
  assert.deepEqual(all.map((p) => p.match), ["Written notice", "Notices", "notice"]);
});

test("find: whole words can be switched off", () => {
  const text = "The Supplier shall deliver overall.";
  assert.equal(find(text, "all").total, 0);
  assert.equal(find(text, "all", undefined, { whole: false }).total, 2);
});

test("settings: defaults, kept choices, and refused storage", () => {
  const kept = new Map(), storage = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  assert.deepEqual(loadOptions(storage), { related: true, whole: true });
  saveOptions({ related: false, whole: false }, storage);
  assert.deepEqual(loadOptions(storage), { related: false, whole: false });
  const refused = () => { throw new Error("refused"); };
  assert.deepEqual(loadOptions(refused), { related: true, whole: true });
  saveOptions({ related: false, whole: true }, refused);
});

test("link words: decoded, limited to 100 characters, and bad input ignored", () => {
  assert.equal(hashWords("#words=price%20increase"), "price increase");
  assert.equal(hashWords("#words=%3Cb%3E"), "<b>");
  assert.equal(hashWords(`#words=${"a".repeat(300)}`).length, 100);
  for (const hash of ["", "#", "#other=1", "#words=", "#words=%E0%A4%A", undefined]) assert.equal(hashWords(hash), "");
});

// ---- the sample contract and the settings from the top bar

test("sample: 40 to 60 clauses, with a hit and related hits for the first word", () => {
  const clauses = SAMPLE.match(/^\d+\. /gm).length;
  assert.ok(clauses >= 40 && clauses <= 60, `${clauses}`);
  const exact = find(SAMPLE, SAMPLE_WORDS);
  assert.equal(exact.total, 1);
  const near = related(SAMPLE, SAMPLE_WORDS, WORDS, undefined, exact.places);
  assert.deepEqual(near.places.map((p) => p.match), ["nowhere else", "anyone but"]);
  assert.ok(plant(SAMPLE, 1).marks.length >= 3);
});

// Just enough of a page for own-page.js: every id is an element that remembers what was put in it.
function element() {
  const listeners = {}, classes = new Set();
  return {
    children: [], dataset: {}, textContent: "", value: "", hidden: false, open: false, checked: false, disabled: false,
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    addEventListener: (type, run) => (listeners[type] ??= []).push(run),
    fire(type, more) { return Promise.all((listeners[type] ?? []).map((run) => run({ preventDefault() {}, ...more }))); },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    querySelector() { return this.inner ??= element(); },
    setAttribute() {}, focus() {}, scrollIntoView() {}, reset() {},
  };
}
let loads = 0;
async function page(hash = "") {
  const ids = new Map(), doc = element();
  const $ = (id) => ids.get(id) ?? ids.set(id, element()).get(id);
  $("find").reset = () => { $("missing").value = ""; };
  globalThis.document = { getElementById: $, createElement: element, addEventListener: doc.addEventListener };
  globalThis.location = { hash };
  globalThis.addEventListener = () => {};
  await import(`../docs/own-page.js?${++loads}`);
  return { $, settings: (detail) => doc.fire("halfread-settings", { detail }) };
}

test("sample button: loads by name, fills the box and searches", async () => {
  const { $ } = await page();
  assert.equal($("name").textContent, "");
  await $("sample").fire("click");
  assert.equal($("name").textContent, SAMPLE_NAME);
  assert.equal($("missing").value, SAMPLE_WORDS);
  assert.equal($("found").textContent, "We found “exclusive” once.");
  assert.equal($("hits").children.length, 1);
  assert.equal($("related").hidden, false);
  assert.equal($("related-hits").children.length, 2);
});

test("sample button: words from the link are searched instead, on every click", async () => {
  const { $ } = await page("#words=price%20increase");
  for (let click = 0; click < 2; click++) {
    await $("sample").fire("click");
    assert.equal($("missing").value, "price increase");
    assert.equal($("found").textContent, "We found “price increase” once.");
  }
});

test("settings event: the search runs again with the new choices", async () => {
  const { $, settings } = await page("#words=ship");
  await settings({ related: true, whole: false });
  assert.equal($("found").textContent, ""); // nothing searched yet
  await settings({ related: true, whole: true });
  await $("sample").fire("click");
  assert.match($("found").textContent, /couldn’t find “ship”/);
  await settings({ related: true, whole: false });
  assert.match($("found").textContent, /found “ship” /);

  $("missing").value = SAMPLE_WORDS;
  await settings({ related: false, whole: true });
  assert.equal($("related").hidden, true);
  assert.equal($("hits").children.length, 1);
  await settings({ related: true, whole: true });
  assert.equal($("related").hidden, false);
});
