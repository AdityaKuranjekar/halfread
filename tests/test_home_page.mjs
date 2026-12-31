// The home page: do its words match the real contract, and does it still work without a build step? Run: node --test tests/test_home_page.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { away, share } from "../docs/scroll.js";

const docs = new URL("../docs/", import.meta.url), read = (f) => readFileSync(new URL(f, docs), "utf8");
const html = read("index.html"), page = { window: {} };
vm.runInNewContext(read("data.js"), page);
const { CONTRACT: C } = page.window;
const flat = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const part = (id) => flat(html.match(new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</(?:blockquote|p|span)>`))[1]);

test("the clause in the chat is the text the tool really returned", () => {
  assert.equal(part("got"), flat(C.text.slice(...C.sent)));
});

test("the quoted answer is in the clause that answers, and the sizes are right", () => {
  const answer = flat(C.text.slice(...C.answer));
  assert.ok(answer.includes("inspect and audit all the related records and books of plan_b"));
  assert.ok(html.includes("“…inspect and audit all the related records and books of plan_b…”"));
  assert.ok(html.includes(`${C.sections.length} sections`));
  assert.equal(C.sent[1] - C.sent[0], 196);
  assert.equal(C.text.length, 14171);
  assert.equal(Math.round((100 * 196) / 14171), 1);
});

test("old links into the page still land, and local links exist", () => {
  for (const id of ["why", "when", "test", "results", "developers"]) assert.equal(html.split(`id="${id}"`).length, 2, id);
  for (const [, link] of html.matchAll(/(?:href|src)="([^"#:]+)(?:#[^"]*)?"/g)) assert.ok(existsSync(new URL(link, docs)), link);
  for (const [, id] of html.matchAll(/\$\("([\w-]+)"\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test("nothing is loaded from other sites, and the page stays under 250 KB with its fonts", () => {
  for (const [tag] of html.matchAll(/<(?:script|link|img)[^>]*>/g)) assert.ok(!/(?:src|href)="(?:https?:)?\/\//.test(tag), tag);
  const size = ["index.html", "data.js", "scroll.js", "anek.woff2", "atkinson.woff2", "icon.svg"].reduce((n, f) => n + statSync(new URL(f, docs)).size, 0);
  assert.ok(size < 250_000, `${size} bytes`);
});

test("weighted scroll: the same speed on every screen, and every part ends in place", () => {
  const go = (hz) => { let left = 1; for (let i = 0; i < hz; i++) left -= left * share(1000 / hz, 130); return left; };
  assert.ok(Math.abs(go(60) - go(144)) < 1e-9 && go(60) < 0.001);
  assert.equal(away(900, 900, 5000), 1); // just below the screen
  assert.equal(away(0, 900, 5000), 0);
  assert.equal(away(700, 900, 200), 0); // the page ends here, so this part must already be in place
});

test("the wall shows every section once, and marks only the one with the answer", () => {
  const holds = C.sections.filter(([, a, b]) => C.answer[0] >= a && C.answer[0] < b);
  assert.equal(holds.length, 1);
  assert.equal(C.sections.length % 2, 0); // two rows
  assert.ok(html.includes("flat(C.text.slice(...C.answer))"));
});
