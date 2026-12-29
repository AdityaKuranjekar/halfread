// Draws the README's heat maps from the saved answers in evidence/. Every square is one answer. Run: node tools/draw_charts.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { build, mark } from "../docs/contract.js";

const at = (path) => new URL(`../${path}`, import.meta.url);
const [PAPER, INK, SOFT, FAINT, HOT] = ["#eef1f6", "#0e1420", "#4c5870", "#d0d7e4", "#c01455"];
const text = (x, y, words, { size = 14, weight = 400, fill = INK, anchor = "start" } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${words}</text>`;
const page = (w, h, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" font-family="'Segoe UI',system-ui,Helvetica,Arial,sans-serif">
<title>${title}</title><rect width="${w}" height="${h}" rx="10" fill="${PAPER}"/>${body}</svg>\n`;
// what a square looks like: shape differs as well as colour
const square = (x, y, s, kind, h = s) => ({
  right: `<rect x="${x}" y="${y}" width="${s}" height="${h}" fill="${INK}"/>`,
  missed: `<rect x="${x}" y="${y}" width="${s}" height="${h}" fill="${HOT}"/>`,
  invented: `<path d="M${x + 1} ${y + h / 2 - s / 2 + 1}l${s - 2} ${s - 2}m0 ${2 - s}l${2 - s} ${s - 2}" stroke="${HOT}" stroke-width="2" fill="none"/>`,
  absent: `<rect x="${x}" y="${y}" width="${s}" height="${h}" fill="${FAINT}"/>`,
})[kind] ?? "";
const legend = (x, y, items, size = 13) => items.map(([kind, words, width]) => {
  const out = square(x, y - 11, 12, kind) + text(x + 19, y, words, { size, fill: SOFT });
  x += width;
  return out;
}).join("");
mkdirSync(at("docs/charts"), { recursive: true });

// 1. One small AI model, 100 contracts, 10 clauses, before and after the fix
{
  const rows = JSON.parse(readFileSync(at("evidence/r_results.json"), "utf8"));
  const kind = (row, arm, c) => row.gold[c] === true ? (row[arm][c] ? "right" : "missed") : row.gold[c] === null ? (row[arm][c] ? "invented" : "absent") : "";
  const count = (arm, k) => rows.reduce((n, row) => n + Object.keys(row.gold).filter((c) => kind(row, arm, c) === k).length, 0);
  const missed = (row) => Object.keys(row.gold).filter((c) => kind(row, "a", c) === "missed").length;
  const order = [...rows].sort((p, q) => missed(q) - missed(p) || p.doc - q.doc);
  const there = (c) => rows.filter((row) => row.gold[c] === true).length;
  const clauses = Object.keys(rows[0].gold).sort((p, q) => there(q) - there(p));
  const step = 8, high = 17, left = 214, W = left + order.length * step + 24;
  const panel = (arm, top, title) => {
    const m = count(arm, "missed"), all = m + count(arm, "right"), wrong = count(arm, "invented"), none = wrong + count(arm, "absent");
    return text(24, top, title, { size: 19, weight: 700 })
      + text(W - 24, top, `${m} of ${all} real clauses missed. ${wrong} of ${none} absent ones “found”.`, { size: 15, anchor: "end" })
      + clauses.map((c, r) => text(left - 12, top + 30 + r * high, c, { size: 14.5, fill: SOFT, anchor: "end" })
        + order.map((row, i) => square(left + i * step, top + 18 + r * high, step - 1.5, kind(row, arm, c), high - 2)).join("")).join("");
  };
  writeFileSync(at("docs/charts/clauses.svg"), page(W, 562, `Heat map: a small AI model asked about 10 clauses in 100 contracts. Real clauses it missed: ${count("a", "missed")} before the fix, ${count("b", "missed")} after.`,
    text(24, 38, "One column is one contract. Same AI, same questions, different text handed over.", { size: 15, fill: SOFT })
    + panel("a", 76, "What the original lookup handed over") + panel("b", 300, "With our fix")
    + legend(24, 520, [["right", "there, and found", 150], ["missed", "there, but the AI said “not found”", 260], ["invented", "not there, but the AI said “found”", 262], ["absent", "not there, and it said so", 0]], 14)
    + text(24, 544, "Blank: the clause starts after the first 24,000 characters, which is all the AI got at most, so it is not counted.", { fill: SOFT })));
  console.log("clauses", ["a", "b"].map((arm) => ["missed", "right", "invented", "absent"].map((k) => count(arm, k))));
}

// 2. Five AI setups, six contracts each, 12 facts from page 11 to page 240
{
  const setups = [["Codex, low effort", "t_real_tools", (n) => `${n}-codex-low.txt`], ["Codex, medium effort", "t_real_tools", (n) => `${n}-codex-medium.txt`],
    ["Antigravity", "t_real_tools", (n) => `${n}-antigravity.txt`], ["Claude Code, Haiku", "v_local_and_claude", (n) => `claude-${n}-haiku.txt`], ["Claude Code, Sonnet", "v_local_and_claude", (n) => `claude-${n}-sonnet.txt`]];
  const left = 214, W = 1038, x = (share) => left + share * (W - left - 226);
  let body = text(24, 38, "One row is one run on a 250-page contract. Each square is a fact, placed where it sits in the contract.", { size: 15, fill: SOFT }), y = 66, runs = 0, bad = [];
  for (const [name, folder, file] of setups) {
    body += text(left - 24, y + 47, name, { size: 14, weight: 700, anchor: "end" });
    for (let n = 20001; n <= 20006; n++, y += 14, runs++) {
      body += `<path d="M${x(0)} ${y + 5.5}H${x(1)}" stroke="${FAINT}"/>`;
      for (const m of mark(build(n, "X"), readFileSync(at(`evidence/${folder}/${file(n)}`), "utf8")).filter((m) => m.answer)) {
        body += square(x(m.at) - 5.5, y, 11, m.verdict === "right" ? "right" : "missed");
        if (m.verdict !== "right") bad.push(`${name} ${n} page ${m.page} ${m.name} ${m.verdict}`), body += text(x(1) + 12, y + 10, `“not in the contract” (page ${m.page})`, { size: 12.5, weight: 700 });
      }
    }
    y += 16;
  }
  body += text(x(0), y + 8, "first page", { size: 13, fill: SOFT }) + text(x(1), y + 8, "last page", { size: 13, fill: SOFT, anchor: "end" })
    + legend(24, y + 38, [["right", "found", 90], ["missed", "there, but the AI said it was not", 0]]);
  writeFileSync(at("docs/charts/tools.svg"), page(W, y + 56, `Heat map: ${runs} runs of AI coding tools on 250-page contracts, 12 facts each. ${bad.length} facts were wrongly called not in the contract.`, body));
  console.log("tools", runs, bad, readdirSync(at("docs/charts")));
}
