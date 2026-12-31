// The results page: are the rows complete, do the numbers match evidence/README.md, and are the links right? Run: node --test tests/test_results.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { pick } from "../docs/results.js";

const docs = new URL("../docs/", import.meta.url), read = (f, base = docs) => readFileSync(new URL(f, base), "utf8");
const data = JSON.parse(read("results.json"));
const html = read("results.html");
const js = read("results.js");
const readme = read("evidence/README.md", new URL("../", import.meta.url));
const repo = "https://github.com/AdityaKuranjekar/halfread/blob/main/evidence/README.md#";
const KEYS = ["id", "date", "group", "tool", "setting", "document", "contracts", "runs", "found", "total", "wrong_not_there", "cannot_tell", "made_up", "evidence", "evidence_row"];
const sections = { section11: "## 11.", section12: "## 12.", section13: "## 13." };
const slug = (heading) => heading.replace(/^#+\s*/, "").toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/ /g, "-");
const cells = (line) => line.split("|").slice(1, -1).map((c) => c.replace(/\*/g, "").trim());

// the lines of one section of the README, from its heading to the next "## "
function section(key) {
  const lines = readme.split("\n"), start = lines.findIndex((l) => l.startsWith(sections[key]));
  assert.ok(start >= 0, key);
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith("## ")) end++;
  return lines.slice(start, end);
}

test("every row has every field, and the counts make sense", () => {
  const ids = new Set();
  for (const row of data.rows) {
    for (const key of KEYS) assert.ok(key in row, `${row.id} is missing ${key}`);
    assert.ok(!ids.has(row.id), `${row.id} appears twice`);
    ids.add(row.id);
    assert.ok(Number.isInteger(row.found) && Number.isInteger(row.total), row.id);
    assert.ok(row.found >= 0 && row.found <= row.total, `${row.id}: found ${row.found} of ${row.total}`);
    assert.ok(row.contracts >= 1 && row.runs.includes(String(row.contracts)), row.id);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(row.date), row.id);
    assert.ok(row.evidence in sections, row.id);
  }
  assert.equal(data.rows.length, 7);
});

test("rows are in date order", () => {
  const dates = data.rows.map((r) => r.date);
  assert.deepEqual([...dates].sort(), dates);
});

test("every number matches evidence/README.md", () => {
  for (const row of data.rows) {
    const lines = section(row.evidence).filter((l) => l.startsWith("|") && l.includes(row.evidence_row));
    assert.equal(lines.length, 1, `${row.id}: one table line for ${row.evidence_row}`);
    const cell = cells(lines[0]);
    assert.ok(cell.includes(`${row.found} of ${row.total}`), `${row.id}: found`);
    assert.ok(cell.includes(row.made_up), `${row.id}: made up ${row.made_up}`);
    if (/^\d+$/.test(row.wrong_not_there)) assert.ok(cell.includes(row.wrong_not_there), `${row.id}: wrong`);
    if (/^\d+$/.test(row.cannot_tell)) assert.ok(cell.includes(row.cannot_tell), `${row.id}: cannot tell`);
  }
});

test("the table in the page shows the same rows as the JSON", () => {
  const trs = [...html.matchAll(/<tr data-group="([^"]+)" data-found="(\d+)" data-total="(\d+)">([\s\S]*?)<\/tr>/g)];
  assert.equal(trs.length, data.rows.length);
  trs.forEach(([, group, found, total, inner], i) => {
    const row = data.rows[i];
    const td = [...inner.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<span class="bar"[\s\S]*?<\/span><\/span>/, "").replace(/<[^>]+>/g, "").trim());
    assert.equal(group, row.group, row.id);
    assert.equal(Number(found), row.found, row.id);
    assert.equal(Number(total), row.total, row.id);
    assert.deepEqual([td[0], td[1], td[2], td[3], td[4], td[5], td[6], td[7], td[8]], [row.date, row.tool, row.setting, row.document, row.runs, `${row.found} of ${row.total}`, row.wrong_not_there, row.cannot_tell, row.made_up], row.id);
  });
});

test("every evidence link is well formed and points at a real heading", () => {
  const headings = new Set(readme.split("\n").filter((l) => l.startsWith("## ")).map(slug));
  const links = [...html.matchAll(/href="(https:\/\/github\.com\/AdityaKuranjekar\/halfread\/blob\/main\/evidence\/README\.md#[^"]+)"/g)].map((m) => m[1]);
  assert.ok(links.length >= 3);
  for (const link of links) {
    const url = new URL(link);
    assert.equal(url.host, "github.com");
    assert.ok(link.startsWith(repo), link);
    assert.ok(headings.has(decodeURIComponent(url.hash.slice(1))), `no heading for ${url.hash}`);
  }
  for (const row of data.rows) assert.ok(links.includes(data.evidence[row.evidence]), row.id);
  for (const key of Object.keys(sections)) assert.ok(headings.has(slug(section(key)[0])), key);
});

test("the add-your-result links are well formed", () => {
  const test_page = new URL("test.html", docs);
  assert.ok(html.includes('href="test.html"'));
  assert.ok(readFileSync(test_page, "utf8").length > 0);
  const issue = [...html.matchAll(/href="(https:\/\/github\.com\/AdityaKuranjekar\/halfread\/issues\/new\?[^"]+)"/g)].map((m) => new URL(m[1].replace(/&amp;/g, "&")));
  assert.equal(issue.length, 1);
  const body = issue[0].searchParams.get("body");
  assert.ok(issue[0].searchParams.get("title"));
  for (const word of ["Contract number", "Tool and version", "Setting or model", "Date", "AI reply", "public"]) assert.ok(body.includes(word), word);
});

test("the page keeps to the house rules", () => {
  for (const text of [html, js]) {
    assert.ok(!text.includes("\u2014"), "no em dash");
    assert.ok(!/chatgpt/i.test(text), "no ChatGPT");
    assert.ok(!text.includes("innerHTML"), "no innerHTML");
    assert.ok(!/(?:src|href)="(?:https?:)?\/\/(?!github\.com|adityakuranjekar\.github\.io)/.test(html), "nothing loaded from other sites");
  }
  assert.ok(html.includes("prefers-reduced-motion"));
  assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
  assert.ok(html.includes('href="style.css"'));
});

test("the filter and the order do what they say", () => {
  const row = (group, found, total, date = "2026-01-01") => ({ dataset: { group, found: String(found), total: String(total), date } });
  const rows = [row("Codex", 70, 72), row("Ollama", 0, 72), row("Codex", 72, 72)];
  assert.deepEqual(pick(rows, "Codex", "date").map((r) => r.dataset.found), ["70", "72"]);
  assert.deepEqual(pick(rows, "all", "found").map((r) => r.dataset.found), ["72", "70", "0"]);
  assert.deepEqual(pick(rows, "all", "date").map((r) => r.dataset.found), ["70", "0", "72"]);
});
