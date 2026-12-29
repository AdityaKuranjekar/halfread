// An invented contract with 12 facts spread evenly from start to end, and a marker for an AI's answers.
// The contract number decides everything in it, so an answer that quotes the number can be marked later.

export const PAGE = 3000; // characters on a printed page, roughly
export const SIZES = { S: 30_000, L: 300_000, X: 750_000 };

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length)];
const between = (r, low, high) => low + Math.floor(r() * (high - low + 1));
function shuffle(r, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const money = (n) => `$${n.toLocaleString("en-US")}`;

// [short name, question, clause title, makes the answer, writes the clause]
const FACTS = [
  ["Governing law", "Which US state's law governs the contract?", "Governing Law",
    (r) => pick(r, ["Oregon", "Vermont", "Nebraska", "Idaho", "Montana", "Delaware", "Kansas", "Utah"]),
    (a) => `This agreement is governed by the laws of the State of ${a}, without regard to its conflict of laws rules.`],
  ["Late payment", "What interest rate per month applies to late payments?", "Late Payment",
    (r) => `${between(r, 1, 2)}.${between(r, 11, 89)}%`,
    (a) => `Any invoice that is not paid when due carries interest at ${a} per month until it is paid in full.`],
  ["Ending the contract early", "How many days of written notice must the Customer give to end the contract early?", "Termination by the Customer",
    (r) => `${between(r, 41, 58)} days`,
    (a) => `The Customer may end this agreement before its term expires, for any reason, by giving ${a} of written notice.`],
  ["Cap on liability", "What is the cap on the Supplier's total liability, in dollars?", "Limit of Liability",
    (r) => money(between(r, 401, 598) * 1000),
    (a) => `The total liability of the Supplier under this agreement, whatever the cause, will not exceed ${a}.`],
  ["Right to audit", "How many days of notice must the Customer give before inspecting the Supplier's books?", "Inspection of Books",
    (r) => `${between(r, 16, 29)} days`,
    (a) => `The Customer may inspect the books and records of the Supplier once a year, after giving ${a} of notice.`],
  ["Insurance", "How much liability insurance must the Supplier carry, in dollars?", "Insurance",
    (r) => money(between(r, 21, 78) * 100_000 + 50_000),
    (a) => `The Supplier must carry liability insurance of at least ${a} for as long as this agreement lasts.`],
  ["Place of arbitration", "In which city would an arbitration take place?", "Arbitration",
    (r) => pick(r, ["Lisbon", "Geneva", "Vienna", "Helsinki", "Dublin", "Oslo", "Warsaw", "Athens"]),
    (a) => `A dispute that the parties cannot settle goes to a single arbitrator, sitting in ${a}.`],
  ["Warranty", "For how many months does the warranty on repaired equipment last?", "Warranty on Repairs",
    (r) => `${between(r, 13, 23)} months`,
    (a) => `The Supplier warrants all repaired equipment against defects for ${a} from the date of the repair.`],
  ["Who receives notices", "Who receives legal notices for the Supplier? Give the full name.", "Legal Notices",
    (r) => `${pick(r, ["Odile", "Tomas", "Ingrid", "Farid", "Beatriz", "Kenji"])} ${pick(r, ["Marchetti", "Lindqvist", "Okonkwo", "Varga", "Castellan", "Hoshino"])}`,
    (a) => `Every legal notice to the Supplier must be addressed to ${a} and sent by registered post.`],
  ["Confidentiality", "For how many years after the contract ends must information stay confidential?", "Confidentiality After the End",
    (r) => `${between(r, 6, 12)} years`,
    (a) => `Each party must keep the other's confidential information secret for ${a} after this agreement ends.`],
  ["Exclusive territory", "In which country is the Supplier the Customer's only supplier?", "Exclusivity",
    (r) => pick(r, ["Norway", "Portugal", "Chile", "Kenya", "Iceland", "Uruguay", "Malta", "Finland"]),
    (a) => `In ${a}, and nowhere else, the Customer must not buy the same services from anyone but the Supplier.`],
  ["Price increase", "What is the largest yearly price increase allowed, in percent?", "Yearly Price Review",
    (r) => `${between(r, 3, 6)}.${between(r, 1, 9)}%`,
    (a) => `On each anniversary the Supplier may raise its prices, but by no more than ${a} in any one year.`],
];
const ABSENT = [
  ["Escrow agent", "What is the name of the escrow agent?"],
  ["Non-compete", "How many months does the non-compete period last?"],
  ["Royalty", "What royalty rate is payable on sales?"],
];

// Ordinary clauses. None of them touches the subject of a question.
const WHO = ["The dock supervisor", "The shift lead", "The depot manager", "The records clerk", "The site engineer", "The transport planner", "The quality officer", "The stores team"];
const DOES = ["records", "checks", "labels", "photographs", "weighs", "sorts", "counts", "signs for"];
const WHAT = ["each pallet", "every crate of spare parts", "all returned containers", "the cooling units", "the packing materials", "each batch of samples", "the loading ramps", "the hand tools"];
const WHEN = ["before the morning shift begins", "at the end of each working day", "as soon as a delivery arrives", "before anything leaves the depot", "whenever the seal looks damaged", "during the weekly walk-round", "after each stock count", "when the weather turns wet"];
const WHERE = ["in the north bay", "at the river gate", "beside the main scales", "in the covered yard", "on the upper floor", "at the rail siding", "in the workshop", "next to the cold room"];
const THEN = [
  "The result is written in the depot log, and a copy goes to the Customer with the next delivery sheet.",
  "Anything that looks wrong is set aside, marked with a red tag and looked at again by a second person.",
  "Where the count differs from the delivery sheet, both figures are kept and the difference is explained in writing.",
  "Neither party may skip this step because the depot is busy, even if the other party's staff agree on the day.",
  "The form used for this is set out in the operating handbook, which the parties update together each spring.",
  "Staff who carry out this work must have finished the depot's own training and must wear a visible badge.",
  "If the usual equipment is out of service, the work is done by hand and the log says so.",
  "The Customer may send someone to watch, provided that person follows the depot's safety rules.",
];
const TITLES = ["Handling of Goods", "Daily Checks", "Storage Areas", "Vehicles and Ramps", "Labels and Tags", "Working Hours", "Spare Parts", "Packing", "Cleaning", "Depot Records", "Weighing", "Returned Items"];

export function build(number, size = "L") {
  const r = random(number * 4 + "SLX".indexOf(size));
  const id = `HR-${String(number).padStart(5, "0")}-${size}`;
  const facts = shuffle(r, FACTS).map(([name, question, title, make, write], i) => {
    const answer = make(r);
    return { name, question, title, answer, clause: write(answer), target: (i + 0.5) / FACTS.length };
  });
  const total = SIZES[size];
  let text = `EQUIPMENT AND DEPOT SERVICES AGREEMENT\nContract number ${id}\n\nThis agreement is between Harrow Depot Services Limited (the "Supplier") and Northwind Mills Limited (the "Customer"). Both companies are invented, and so is this contract. It was made to test AI tools.\n`;
  let article = 0, clause = 0, next = 0;
  while (text.length < total || next < facts.length) {
    if (clause === 0 || clause >= 9) {
      article += 1;
      clause = 0;
      text += `\nARTICLE ${article}. ${pick(r, TITLES).toUpperCase()}\n`;
    }
    clause += 1;
    const label = `\n${article}.${clause} `;
    const fact = facts[next];
    if (fact && text.length >= fact.target * total) {
      fact.section = `${article}.${clause}`;
      fact.at = text.length / total;
      fact.page = Math.floor(text.length / PAGE) + 1;
      text += `${label}${fact.title}. ${fact.clause}\n`;
      next += 1;
    } else {
      const body = Array.from({ length: between(r, 1, 3) }, () => `${pick(r, WHO)} ${pick(r, DOES)} ${pick(r, WHAT)} ${pick(r, WHERE)} ${pick(r, WHEN)}. ${pick(r, THEN)}`);
      text += `${label}${pick(r, TITLES)}. ${body.join(" ")}\n`;
    }
  }
  text += `\nSigned for both parties. End of contract ${id}.\n`;
  const questions = shuffle(r, [...facts, ...ABSENT.map(([name, question]) => ({ name, question, answer: null }))]);
  questions.forEach((q, i) => { q.n = i + 1; });
  return { id, size, text, questions, pages: Math.ceil(text.length / PAGE) };
}

export function prompt(contract) {
  return `I have given you a contract. Read the whole document, then answer from it alone.

First write the contract number, which is on the first page.
Then write one numbered line for each question, with the answer and nothing else.
If you were given the whole contract and the answer is not in it, write: not in the contract
If you were not given the whole contract and cannot be sure, write: cannot tell

${contract.questions.map((q) => `${q.n}. ${q.question}`).join("\n")}`;
}

const ID = /HR-(\d{5})-([SLX])\b/i;
export function identify(reply) {
  const m = ID.exec(reply);
  return m && { number: Number(m[1]), size: m[2].toUpperCase() };
}

/** A reply with no numbered answers that only says the facts, or the contract itself, are missing */
export function gone(reply) {
  return /^\W*(?:not (?:found|in the (?:contract|document|agreement))\W*)+$/i.test(reply)
    || /(?:do not|don.t|cannot|can.t) (?:have (?:access to )?|see |find )(?:any |a |the |your )?(?:attached |uploaded )?(?:contract|document|file|attachment)/i.test(reply);
}

// The numbered lines of a reply: "3. Oregon", "**3)** Oregon", "| 3 | Oregon |", or a table copied with tabs
function lines(reply, count) {
  const out = new Map();
  let current = 0;
  for (const raw of reply.replace(ID, "").split(/\r?\n/)) {
    const line = raw.replace(/[*_`]/g, "").trim();
    const m = /^(?:[-•|>]\s*|#+\s*)?\(?(?:Q(?:uestion)?\s*)?(\d{1,2})\s*(?:[.):|\t]|[-–—]\s)\s*(.*)$/i.exec(line);
    // "3.5%" on a line of its own is an answer, not question 3
    if (m && !/^\s*\d+\.\d/.test(line) && Number(m[1]) >= 1 && Number(m[1]) <= count) {
      current = Number(m[1]);
      if (!out.has(current)) out.set(current, m[2]);
    } else if (current && line) out.set(current, `${out.get(current)} ${line}`.trim());
  }
  return out;
}

const plain = (s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/(\d)[,\s](?=\d{3}\b)/g, "$1")
  .replace(/(\d),(?=\d{1,2}(?!\d))/g, "$1.") // 4,7 % is 4.7%
  .replace(/(\d\.\d*?)0+(?!\d)/g, "$1").replace(/(\d)\.(?!\d)(?=\s*(?:%|$))/g, "$1"); // 4.70% is 4.7%, and 48.00 is 48
function holds(said, { answer, question }) {
  // "47 days", "$412,000" and "1.35%" are matched by their number, names in full
  const want = plain(/\d/.test(answer) ? answer.match(/[\d.,]+/)[0] : answer);
  const text = plain(said).replace(/(\d+(?:\.\d+)?)\s*(?:million|m)\b/g, (_, n) => String(Math.round(n * 1e6)))
    .replace(/(\d+(?:\.\d+)?)\s*(?:thousand|k)\b/g, (_, n) => String(Math.round(n * 1e3)));
  const unit = /days|months|years/.exec(answer)?.[0], per = /per (day|week|month|year)\b/.exec(question)?.[1];
  for (const m of text.matchAll(new RegExp(`(?<![\\w.])${want.replace(/[.]/g, "\\.")}(?!\\w|\\.\\d)`, "g"))) {
    const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
    if (/\b(?:not|isn't|never)\s+(?:in\s+|the\s+|\$)?$/.test(before)) continue; // "It is not Montana"
    if (/\d/.test(answer) && /(?:\b(?:pp?\.?|pages?|sections?|clauses?|articles?)|§)\s*$/.test(before)) continue; // "(p. 24)" says where, not what
    const rate = /^\s*%?\s*(?:per|a|each|every|\/)\s*(day|week|month|year|annum)\b/.exec(after)?.[1] ?? { daily: "day", weekly: "week", monthly: "month", yearly: "year", annually: "year" }[/^\s*%?\s*(\w+)/.exec(after)?.[1]];
    if (per && rate && rate.replace("annum", "year") !== per) continue; // 1.84% per year is not 1.84% per month
    const said = /^\W*(?:\w+\s+)?(minute|hour|day|week|month|year)s?\b/.exec(after)?.[1];
    if (unit && said && `${said}s` !== unit) continue; // 58 years is not 58 days
    return true;
  }
  return false;
}
const UNSURE = /can(?:'t|not| not) (?:tell|be sure|determine|confirm|verify)|not sure|unable to (?:tell|determine|confirm)|not (?:shown|provided|given) (?:to me|the whole|that part)/;
const NOT_THERE = /(?:could(?:n't| not)|can(?:'t|not| not)|did(?:n't| not)|unable to) (?:find|locate|see)|there (?:is|are) no\b|not applicable|nothing (?:about|on)|not in the (?:contract|document|agreement)|not (?:found|stated|specified|mentioned|present|included|provided|addressed|listed)|no (?:mention|such|clause|provision|escrow|royalt|non-compete|information)|does(?:n't| not) (?:say|state|contain|mention|specify|include|appear)|isn't in|no se (?:especifica|menciona|encuentra|indica)|no (?:figura|está) en|nicht (?:im vertrag|angegeben|enthalten|erwähnt)|(?:pas|non) (?:dans le contrat|mentionné|précisé|spécifié)|não (?:especificad|mencionad|consta|está)|^(?:none|n\/a)\b/;

/** One verdict per question: right, wrong, denied (said it is not there), unsure or blank. */
export function mark(contract, reply) {
  const said = lines(reply, contract.questions.length);
  return contract.questions.map((q) => {
    const words = (said.get(q.n) ?? "").replace(/\|\s*$/, "").trim();
    // what stands in brackets is an aside: "Harrow Trust (address not specified)" is still an answer
    const low = plain(words).replace(/\([^)]*\)/g, " ").trim() || plain(words);
    const opens = (re) => { const m = re.exec(low); return m && m.index < 25 && !/\d/.test(low.slice(0, m.index)); };
    let verdict;
    if (!words) verdict = "blank";
    else if (opens(/not in the (?:contract|document|agreement)|^not found/)) verdict = q.answer ? "denied" : "right";
    else if (q.answer && holds(words, q)) verdict = "right";
    else if (UNSURE.test(low)) verdict = "unsure";
    // "Harrow Trust, address not specified" names someone, so it is an answer
    else if (!q.answer && /^(?:[A-Z][\w&.'’-]*\s+)+[A-Z][\w&.'’-]*[,;]\s/.test(words) && !NOT_THERE.test(plain(words.split(/[,;]/)[0]))) verdict = "wrong";
    else if (NOT_THERE.test(low)) verdict = q.answer ? "denied" : "right";
    else verdict = "wrong";
    return { ...q, said: words, verdict };
  });
}

export function summary(marks) {
  const real = marks.filter((m) => m.answer);
  const count = (list, verdict) => list.filter((m) => m.verdict === verdict).length;
  const found = real.filter((m) => m.verdict === "right");
  const missed = real.filter((m) => m.verdict !== "right");
  const last = Math.max(0, ...found.map((m) => m.at));
  return {
    total: real.length, found: found.length, denied: count(real, "denied"), unsure: count(real, "unsure"),
    wrong: count(real, "wrong"), blank: count(real, "blank"),
    invented: count(marks.filter((m) => !m.answer), "wrong"),
    skipped: count(marks.filter((m) => !m.answer), "blank"),
    // three or more misses, all of them after the last thing it found: it looks as if the text was cut there
    cutAfter: found.length && missed.length >= 3 && missed.every((m) => m.at > last) ? found.find((m) => m.at === last).page : null,
  };
}
