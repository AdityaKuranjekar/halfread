// The no-code test on the page: is every contract fair, and are messy answers marked rightly? Run: node --test tests/test_page.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PAGE, SIZES, build, identify, mark, prompt, summary, gone } from "../docs/contract.js";
import { states, stepper } from "../docs/steps.js";

const reply = (c, say) => c.questions.map((q) => say(q)).join("\n");
const real = (c) => c.questions.filter((q) => q.answer);

test("500 contracts: 12 facts, each there once, spread from start to end, and a perfect answer passes", () => {
  for (let n = 10_000; n < 10_500; n++) {
    const size = n % 50 === 0 ? "X" : n % 10 === 0 ? "L" : "S";
    const c = build(n, size), facts = real(c);
    assert.equal(facts.length, 12);
    for (const q of facts) {
      assert.equal(c.text.split(q.clause).length, 2, `${c.id} ${q.name}`);
      assert.equal(q.page, Math.floor(c.text.indexOf(`\n${q.section} ${q.title}. ${q.clause}`) / PAGE) + 1);
    }
    const at = facts.map((q) => q.at).sort((a, b) => a - b);
    assert.ok(at[0] < 0.1 && at.at(-1) > 0.9 && at.every((x, i) => !i || x - at[i - 1] < 0.13), c.id);
    assert.ok(c.text.length < SIZES[size] * 1.05);
    const s = summary(mark(c, reply(c, (q) => `${q.n}. ${q.answer ?? "not in the contract"}`)));
    assert.deepEqual([s.found, s.invented, s.denied], [12, 0, 0], c.id);
  }
});

test("no answer appears in any other clause", () => {
  for (let n = 30_000; n < 30_060; n++) {
    const c = build(n, "S");
    for (const q of real(c)) {
      const rest = c.text.replace(q.clause, "");
      assert.ok(!new RegExp(`(?<![\\w.])${q.answer.replace(/[.$]/g, "\\$&")}(?!\\w)`).test(rest), `${c.id} ${q.answer}`);
    }
  }
});

test("the same number always makes the same contract", () => {
  const c = build(48213, "X");
  const id = identify(`Contract: ${c.id}.`);
  assert.equal(build(id.number, id.size).text, c.text);
  assert.ok(!real(c).some((q) => prompt(c).includes(q.answer)));
});

const STYLES = {
  bold: (n, a) => `**${n}.** ${a}`,
  bracket: (n, a) => `${n}) ${a}`,
  table: (n, a) => `| ${n} | ${a} |`,
  "table copied with tabs": (n, a) => `${n}\t${a}`,
  question: (n, a) => `Question ${n}: ${a}`,
  "next line": (n, a) => `${n}. The question again?\n   ${a}`,
  sentence: (n, a) => `${n}. According to section 4.2, it is ${a}.`,
  "bold answer": (n, a) => `${n}. **${a}**`,
};
for (const [name, style] of Object.entries(STYLES)) {
  test(`answers written as: ${name}`, () => {
    for (let n = 40_000; n < 40_040; n++) {
      const c = build(n, "S");
      const text = `Here are the answers for ${c.id}:\n\n${reply(c, (q) => style(q.n, q.answer ?? "Not in the contract"))}`;
      const s = summary(mark(c, text));
      assert.deepEqual([s.found, s.invented], [12, 0], `${c.id}\n${text}`);
    }
  });
}

test("each kind of miss gets its own verdict", () => {
  const c = build(48213, "S");
  const all = (words) => summary(mark(c, reply(c, (q) => `${q.n}. ${words}`)));
  for (const words of ["not in the contract", "Not found.", "The contract does not specify this", "No mention of this", "N/A"]) assert.equal(all(words).denied, 12, words);
  for (const words of ["cannot tell", "Can’t tell", "I cannot determine this from the part I was given"]) assert.equal(all(words).unsure, 12, words);
  assert.deepEqual([all("999").wrong, all("999").invented], [12, 3]);
  assert.equal(all("").blank, 12);
});

test("a number that only contains the answer is wrong", () => {
  const c = build(48213, "S"), q = real(c).find((x) => x.name === "Ending the contract early"), days = parseInt(q.answer);
  for (const said of [`1${days} days`, `${days}0 days`, `${days}.5 days`]) assert.equal(mark(c, `${q.n}. ${said}`).find((m) => m.n === q.n).verdict, "wrong", said);
});

const HR = build(48213, "S");
const one = (name, said) => { const q = HR.questions.find((x) => x.name === name); return mark(HR, `${q.n}. ${said}`).find((m) => m.n === q.n).verdict; };
const answer = (name) => HR.questions.find((x) => x.name === name).answer;

test("negation, wrong units and asides", () => {
  const law = answer("Governing law"), days = answer("Ending the contract early"), n = parseInt(days);
  const millions = (Number(answer("Insurance").replace(/\D/g, "")) / 1e6).toString();
  for (const [name, said, verdict] of [
    ["Governing law", `It is not ${law}`, "wrong"], ["Governing law", `The State of ${law}`, "right"],
    ["Governing law", `Not in the contract. ${law} is mentioned only for something else`, "denied"],
    ["Governing law", `${law} (the county is not specified)`, "right"],
    ["Ending the contract early", `${n} years`, "wrong"], ["Ending the contract early", `${n} calendar days`, "right"],
    ["Ending the contract early", `${n}`, "right"], ["Ending the contract early", `${n} days, not ${n + 1}`, "right"],
    ["Insurance", `$${millions} million`, "right"], ["Insurance", `USD ${millions}M`, "right"],
    ["Governing law", "I couldn’t find this", "denied"], ["Escrow agent", "I couldn’t find this", "right"],
    ["Escrow agent", "There is no escrow agent", "right"], ["Escrow agent", "Harrow Trust (address not specified)", "wrong"],
    ["Escrow agent", "Harrow Trust", "wrong"], ["Royalty", "cannot tell", "unsure"],
  ]) assert.equal(one(name, said), verdict, `${name}: ${said}`);
});

for (const [name, style] of [["(1)", (n, a) => `(${n}) ${a}`], ["### 1.", (n, a) => `### ${n}. ${a}`], ["- 1.", (n, a) => `- ${n}. ${a}`]]) {
  test(`answers numbered as ${name}`, () => assert.equal(summary(mark(HR, reply(HR, (q) => style(q.n, q.answer ?? "not in the contract")))).found, 12));
}

test("text cut in the middle is reported as cut", () => {
  const c = build(48213, "L");
  const s = summary(mark(c, reply(c, (q) => `${q.n}. ${q.answer && q.at < 0.5 ? q.answer : "not in the contract"}`)));
  assert.equal(s.found, 6);
  assert.equal(s.denied, 6);
  assert.ok(s.cutAfter > 40 && s.cutAfter < 50);
});

test("a reply that only says the contract is missing is told apart from a pasting mistake", () => {
  for (const reply of ["not in the contract", "not in the contract\nnot in the contract", "Not found.", "I do not have access to any contract or previous messages.", "I don’t see a document here.", "I don’t see any attached contract."]) assert.ok(gone(reply), reply);
  for (const reply of ["Here are the answers.", "The notice period is not in the contract, but Oregon is.", ""]) assert.ok(!gone(reply), reply);
});

test("an amount may be written with k or thousand", () => {
  const c = build(48213, "S"), q = real(c).find((x) => /^\$\d+,000$/.test(x.answer)), k = q.answer.slice(1, -4);
  for (const said of [`$${k}k`, `USD ${k}K`, `${k} thousand dollars`]) assert.equal(mark(c, `${q.n}. ${said}`).find((m) => m.n === q.n).verdict, "right", said);
  assert.equal(mark(c, `${q.n}. $${k}9k`).find((m) => m.n === q.n).verdict, "wrong");
});

// The page itself, run against a small stand-in for the browser
const html = readFileSync(new URL("../docs/test.html", import.meta.url), "utf8");

async function open({ store = new Map(), navigator = {} } = {}) {
  const el = () => ({
    textContent: "", value: "", hidden: false, checked: false, href: "", style: {}, dataset: {}, children: [], on: {},
    classList: { add() {} },
    addEventListener(type, fn) { this.on[type] = fn; },
    setAttribute() {}, removeAttribute() {}, focus() {}, scrollIntoView() {}, click() {},
    append(...c) { this.children.push(...c); this.lastChild = c.at(-1); },
    replaceChildren(...c) { this.children = c; },
  });
  const byId = Object.fromEntries([...html.matchAll(/<[^>]*\bid="([\w-]+)"[^>]*>/g)].map(([tag, id]) => [id, Object.assign(el(), { hidden: /\shidden[\s>]/.test(tag) })]));
  const radios = ["S", "L", "X"].map((value) => Object.assign(el(), { value, checked: value === "L" }));
  for (const [key, value] of Object.entries({
    document: { getElementById: (id) => byId[id], createElement: el, querySelectorAll: () => radios },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    location: { hash: "" }, navigator, scrollTo() {},
  })) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const mod = await import(`../docs/test.js?${Math.random()}`);
  const click = (id) => byId[id].on.click();
  const paste = (say) => {
    const [, number, size] = byId.which.textContent.match(/HR-(\d+)-([SLX])/);
    const c = build(Number(number), size);
    byId.reply.value = `${c.id}\n${c.questions.map((q) => `${q.n}. ${say(q)}`).join("\n")}`;
    click("mark");
    return c;
  };
  return { $: byId, radios, store, click, paste, mod };
}

test("the contract number is kept over a reload", async () => {
  const first = await open();
  first.radios[0].on.change();
  const again = await open({ store: first.store });
  assert.equal(again.$.which.textContent, first.$.which.textContent);
  assert.equal(again.$.prompt.textContent, first.$.prompt.textContent);
  assert.deepEqual(again.radios.map((r) => r.checked), [true, false, false]);
});

test("a browser that refuses storage still works", async () => {
  const page = await open({ store: { get() { throw new Error("blocked"); }, set() { throw new Error("blocked"); } } });
  assert.match(page.$.which.textContent, /HR-\d{5}-L/);
});

test("missed facts and invented answers are both said", async () => {
  const page = await open();
  page.paste((q) => (q.answer ? (q.at < 0.5 ? q.answer : "not in the contract") : q.name === "Royalty" ? "7%" : "not in the contract"));
  assert.match(page.$.headline.textContent, /no facts found after page/i);
  assert.match(page.$.meaning.textContent, /6 of 12/);
  assert.match(page.$.meaning.textContent, /1 answer the contract doesn’t give/);
});

test("the shared text has the name, twelve squares, the score and the link", async () => {
  let sent = "";
  const page = await open({ navigator: { clipboard: { writeText: async (t) => { sent = t; } } } });
  assert.equal(page.$.send.hidden, true);
  page.paste((q) => (q.answer && q.at < 0.5 ? q.answer : "not in the contract"));
  page.$.ai.value = "  Gemini\n free ";
  page.$.ai.on.input();
  await page.click("share");
  assert.match(sent, /I tested Gemini free/);
  assert.match(sent, /^■{6}□{6}$/m);
  assert.match(sent, /found 6 of 12/);
  assert.match(sent, /https:\/\/adityakuranjekar\.github\.io\/halfread\/test\.html/);
  assert.equal(page.$.preview.textContent, sent);
});

test("the share sheet is used where there is one, and copying is the fallback", async () => {
  const got = [], copied = [];
  let fail = null;
  const page = await open({ navigator: { share: async (d) => { if (fail) throw fail; got.push(d); }, clipboard: { writeText: async (t) => copied.push(t) } } });
  page.paste((q) => q.answer ?? "not in the contract");
  assert.equal(page.$.send.hidden, false);
  await page.click("send");
  assert.match(got[0].text, /■{12}/);
  fail = Object.assign(new Error("closed"), { name: "AbortError" });
  await page.click("send");
  assert.equal(copied.length, 0);
  fail = new Error("not allowed");
  await page.click("send");
  assert.equal(copied.length, 1);
});

test("the note about confusion goes into the GitHub draft", async () => {
  const page = await open();
  page.$.confused.value = "step 2 & the file";
  page.$.confused.on.input();
  const url = new URL(page.$.issue.href);
  assert.equal(url.pathname, "/AdityaKuranjekar/halfread/issues/new");
  assert.equal(url.searchParams.get("body"), "step 2 & the file");
});

test("the result reads in order: sentence, page strip, what to do next, sharing, table", () => {
  const at = ['id="headline"', 'id="track"', 'id="next"', 'id="share"', 'id="rows"'].map((s) => html.indexOf(s));
  assert.ok(at.every((x, i) => x > 0 && (!i || x > at[i - 1])), String(at));
  assert.ok(html.indexOf('class="steps') > 0 && html.indexOf('class="steps') < html.indexOf('id="outcome"'));
});

test("marking: units, page numbers, other number formats and languages", () => {
  const c = build(20001, "X"), one = (n, words) => mark(c, `HR-20001-X\n${n}. ${words}`).find((m) => m.n === n).verdict;
  const by = (re) => c.questions.find((q) => q.answer && re.test(q.answer));
  const days = by(/days/), rate = c.questions.find((q) => /per month/.test(q.question)), gone = c.questions.find((q) => !q.answer);
  const n = parseInt(days.answer, 10), r = /[\d.]+/.exec(rate.answer)[0];
  assert.equal(one(days.n, days.answer), "right");
  assert.equal(one(days.n, `${n} hours`), "wrong");
  assert.equal(one(days.n, `${n * 2} days (p. ${n})`), "wrong");
  assert.equal(one(days.n, `${n} days (p. 99)`), "right");
  assert.equal(one(rate.n, `${r}% per year`), "wrong");
  assert.equal(one(rate.n, `${r}% monthly`), "right");
  assert.equal(one(rate.n, `${r.replace(".", ",")} % per month`), "right");
  assert.equal(one(rate.n, `${r}0%`), "right");
  assert.equal(one(gone.n, "Harrow Trust, address not specified"), "wrong");
  assert.equal(one(gone.n, "No se especifica en el contrato"), "right");
  assert.equal(one(gone.n, "The contract does not mention one."), "right");
});

// ---- one step on the screen at a time
const stub = () => ({ dataset: {}, on: {}, attrs: {}, moved: 0, addEventListener(type, fn) { this.on[type] = fn; }, setAttribute(k, v) { this.attrs[k] = v; }, focus() {}, scrollIntoView() { this.moved++; } });
function walk(store = new Map()) {
  const els = {};
  const $ = (id) => (els[id] ??= stub());
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } });
  return { $, store, seen: () => ["a", "b", "c"].map((id) => $(id).dataset.state) };
}
const tick = () => new Promise((done) => setTimeout(done, 5));

test("steps: one is open, finished ones fold, later ones wait", () => {
  assert.deepEqual(states(3, 0), ["now", "later", "later"]);
  assert.deepEqual(states(3, 2), ["done", "done", "now"]);
  assert.deepEqual(states(3, 2, 0), ["open", "done", "now"]);
  assert.deepEqual(states(3, 3), ["done", "done", "done"]);
});

test("steps: finishing shows the next, a done step opens again, and a reload comes back", async () => {
  const page = walk(), steps = stepper(page.$, ["a", "b", "c"], { key: "k", wait: 0 });
  page.$("c-head").on.click();
  assert.deepEqual(page.seen(), ["now", "later", "later"]);
  steps.done(0);
  await tick();
  assert.deepEqual(page.seen(), ["done", "now", "later"]);
  assert.equal(page.$("b").moved, 1);
  page.$("a-head").on.click();
  assert.deepEqual(page.seen(), ["open", "now", "later"]);
  assert.equal(page.$("a-head").attrs["aria-expanded"], "true");
  steps.done(0); // used again from the opened step: it folds, and the person stays where they were
  await tick();
  assert.deepEqual(page.seen(), ["done", "now", "later"]);
  steps.go(3);
  const again = walk(page.store);
  stepper(again.$, ["a", "b", "c"], { key: "k" });
  assert.deepEqual(again.seen(), ["done", "now", "later"]);
});

test("steps: a browser that refuses storage starts at the first step", () => {
  const page = walk({ get() { throw new Error("blocked"); }, set() { throw new Error("blocked"); } });
  stepper(page.$, ["a", "b", "c"], { key: "k" }).go(1);
  assert.deepEqual(page.seen(), ["done", "now", "later"]);
});

test("harm ranking orders denied, then wrong or invented, then unsure or blank", async () => {
  const page = await open();
  const { harmRank, rankMisses, harmCounts, worstMiss, followUpQuestion } = page.mod;
  const c = build(48213, "S");
  const facts = real(c).sort((a, b) => a.at - b.at);
  const [fUnsure, fWrong, fDenied, fBlank] = facts;
  const replyText = c.questions.map((q) => {
    if (q === fUnsure) return `${q.n}. cannot tell`;
    if (q === fWrong) return `${q.n}. 999`;
    if (q === fDenied) return `${q.n}. not in the contract`;
    if (q === fBlank) return `${q.n}.`;
    if (!q.answer && q.name === "Royalty") return `${q.n}. 7%`;
    return `${q.n}. ${q.answer ?? "not in the contract"}`;
  }).join("\n");
  const marks = mark(c, replyText);
  assert.deepEqual(harmCounts(marks), { denied: 1, wrong: 2, mild: 2 });
  const ranked = rankMisses(marks);
  assert.deepEqual(ranked.map((m) => harmRank(m)), [1, 2, 2, 3, 3]);
  assert.equal(ranked[0].name, fDenied.name);
  assert.equal(ranked[1].name, fWrong.name);
  assert.equal(ranked[2].name, "Royalty");
  assert.equal(worstMiss(marks).name, fDenied.name);
  const q = followUpQuestion(worstMiss(marks));
  assert.ok(q.includes(fDenied.title));
  assert.ok(q.includes(`page ${fDenied.page}`));
  assert.match(q, /given page/i);
});

test("worst miss picks wrong over mild, and invented when no real fact is wrong or denied", async () => {
  const page = await open();
  const { worstMiss } = page.mod;
  const c = build(48213, "S");
  const facts = real(c).sort((a, b) => a.at - b.at);
  const wrongOverMild = mark(c, c.questions.map((q) => {
    if (q === facts[0]) return `${q.n}. cannot tell`;
    if (q === facts[5]) return `${q.n}. 999`;
    return `${q.n}. ${q.answer ?? "not in the contract"}`;
  }).join("\n"));
  assert.equal(worstMiss(wrongOverMild).name, facts[5].name);

  const inventedOverMild = mark(c, c.questions.map((q) => {
    if (q === facts[0]) return `${q.n}. cannot tell`;
    if (!q.answer && q.name === "Royalty") return `${q.n}. 7%`;
    return `${q.n}. ${q.answer ?? "not in the contract"}`;
  }).join("\n"));
  assert.equal(worstMiss(inventedOverMild).name, "Royalty");

  const mildOnly = mark(c, c.questions.map((q) => {
    if (q === facts[3]) return `${q.n}. cannot tell`;
    return `${q.n}. ${q.answer ?? "not in the contract"}`;
  }).join("\n"));
  assert.equal(worstMiss(mildOnly).name, facts[3].name);

  const perfect = mark(c, c.questions.map((q) => `${q.n}. ${q.answer ?? "not in the contract"}`).join("\n"));
  assert.equal(worstMiss(perfect), null);
});

test("result page shows harm counts, sorted misses, 4-step lost picture, and keeps 15-row table in page order", async () => {
  let copied = "";
  const page = await open({ navigator: { clipboard: { writeText: async (t) => { copied = t; } } } });
  const c = page.paste((q) => {
    if (q.name === "Governing law") return "cannot tell";
    if (q.name === "Price increase") return "not in the contract";
    if (q.name === "Late payment") return "99%";
    if (!q.answer && q.name === "Royalty") return "7%";
    return q.answer ?? "not in the contract";
  });
  const deniedFact = c.questions.find((q) => q.name === "Price increase");

  // Harm counts row, worst first
  assert.equal(page.$.harm.hidden, false);
  assert.deepEqual(page.$.harm.children.map((li) => li.textContent), [
    "1 said it wasn’t there",
    "2 wrong or made up",
    "1 can’t tell or blank",
  ]);

  // Sorted misses list, worst first
  assert.equal(page.$["misses-box"].hidden, false);
  assert.equal(page.$.misses.children.length, 4);
  assert.match(page.$.misses.children[0].children[0].textContent, /Said it wasn’t there.*Price increase/);
  assert.match(page.$.misses.children[1].children[0].textContent, /Wrong answer.*Late payment/);
  assert.match(page.$.misses.children[2].children[0].textContent, /Made-up answer.*Royalty/);
  assert.match(page.$.misses.children[3].children[0].textContent, /Couldn’t tell.*Governing law/);

  // 15-row table stays in page order (12 real facts in page order, then 3 absent)
  assert.equal(page.$.rows.children.length, 15);
  const tablePages = page.$.rows.children.slice(0, 12).map((tr) => Number(tr.children[0].textContent));
  assert.ok(tablePages.every((p, i) => !i || p >= tablePages[i - 1]), String(tablePages));
  assert.deepEqual(page.$.rows.children.slice(12).map((tr) => tr.children[0].textContent), ["None", "None", "None"]);

  // "Where it got lost" 4-step picture for the worst miss + copyable follow-up
  assert.equal(page.$.lost.hidden, false);
  const steps = page.$["lost-chain"].children;
  assert.equal(steps.length, 4);
  assert.deepEqual(steps.map((s) => s.children[0].textContent), ["Page", "Text given", "Words searched", "Answer"]);
  assert.ok(steps[0].children[1].textContent.includes(`Page ${deniedFact.page}`));
  assert.ok(steps[0].children[1].textContent.includes(deniedFact.title));
  assert.equal(steps[0].children[2].textContent, deniedFact.clause);
  assert.equal(steps[1].className, "unknown");
  assert.equal(steps[1].children[1].textContent, "We can’t see this");
  assert.equal(steps[2].className, "unknown");
  assert.equal(steps[2].children[1].textContent, "We can’t see this");
  assert.equal(steps[3].children[1].textContent, "Said it wasn’t there");

  assert.ok(page.$.followup.textContent.includes(deniedFact.title));
  assert.ok(page.$.followup.textContent.includes(`page ${deniedFact.page}`));
  await page.click("copy-followup");
  assert.equal(copied, page.$.followup.textContent);
  assert.equal(page.$["followup-copied"].textContent, "Question copied.");
});

test("when nothing is missed, the harm counts, misses list and lost picture are hidden", async () => {
  const page = await open();
  page.paste((q) => q.answer ?? "not in the contract");
  assert.equal(page.$.harm.hidden, true);
  assert.equal(page.$.lost.hidden, true);
  assert.equal(page.$["misses-box"].hidden, true);
});
