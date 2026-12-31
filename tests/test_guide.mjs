// The "Show me how" steps and the bar. Run: node --test tests/test_guide.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { place, STEPS } from "../docs/guide.js";

const docs = new URL("../docs/", import.meta.url), read = (f) => readFileSync(new URL(f, docs), "utf8").replace(/\r\n/g, "\n");
const PAGES = ["index", "test", "own", "results", "tools"];

test("the guide points only at things that are on the page", () => {
  for (const [name, file] of [["home", "index"], ["own", "own"], ["test", "test"]]) {
    const html = read(`${file}.html`);
    assert.ok(html.includes(`data-guide="${name}"`), name);
    assert.ok(html.includes('src="guide.js"'), name);
    assert.equal(STEPS[name].length, 3);
    for (const [css] of STEPS[name]) for (const part of css.split(" ")) {
      const found = part[0] === "#" ? html.includes(`id="${part.slice(1)}"`) : part[0] === "." ? new RegExp(`class="[^"]*\\b${part.slice(1)}\\b`).test(html) : html.includes(`<${part}`);
      assert.ok(found, `${name}: ${part}`);
    }
  }
});

test("the bubble always stays on the screen", () => {
  const screen = { width: 390, height: 844 }, bubble = { width: 340, height: 130 };
  for (const top of [0, 300, 700, 830]) for (const left of [0, 200, 380]) {
    const p = place({ top, left, bottom: top + 50 }, bubble, screen);
    assert.ok(p.top >= 12 && p.top + bubble.height <= screen.height && p.left >= 12 && p.left + bubble.width <= screen.width - 12, JSON.stringify([top, left, p]));
  }
});

test("every page has the same bar and footer, with links that work", () => {
  const same = (s) => s.replace(/ aria-current="page"/g, "").replace(/href="(\.\/|index\.html)(#[^"]*)?"/g, 'href="HOME$2"').replace(/href="#/g, 'href="HOME#');
  const cut = (html, a, b) => same(html.slice(html.indexOf(a), html.indexOf(b)));
  const home = read("index.html");
  for (const page of PAGES) {
    const html = read(`${page}.html`);
    assert.equal(cut(html, '<nav class="top"', "</nav>"), cut(home, '<nav class="top"', "</nav>"), page);
    assert.equal(cut(html, '<footer class="foot"', "</footer>"), cut(home, '<footer class="foot"', "</footer>"), page);
    for (const [, link, id] of html.matchAll(/href="([\w-]+\.html)(?:#([\w-]+))?"/g)) {
      assert.ok(existsSync(new URL(link, docs)), link);
      if (id && id !== "example") assert.ok(read(link).includes(`id="${id}"`), `${link}#${id}`);
    }
  }
});

function bar(kept, dark = false) {
  const store = new Map(Object.entries(kept)), root = { dataset: {} };
  vm.runInNewContext(read("bar.js"), {
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    matchMedia: () => ({ matches: dark, addEventListener() {} }),
    document: { documentElement: root, querySelector: () => null, addEventListener() {} },
  });
  return root.dataset.theme;
}
test("theme: light unless you choose, and 'same as device' follows the device", () => {
  assert.equal(bar({}, true), "light");
  assert.equal(bar({ "halfread-theme": "dark" }), "dark");
  assert.equal(bar({ "halfread-theme": "device" }, true), "dark");
  assert.equal(bar({ "halfread-theme": "device" }, false), "light");
  assert.equal(bar({ "halfread-theme": "nonsense" }, true), "light");
});
