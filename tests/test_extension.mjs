// Tests for the halfread Chrome extension. Run: node --test tests/test_extension.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const extDir = resolve(here, "../extension");
await import(pathToFileURL(join(extDir, "detect.js")).href); // a classic script: it puts its functions on globalThis
await import(pathToFileURL(join(extDir, "background.js")).href);
const detect = globalThis.HalfreadDetect;
const bg = globalThis.HalfreadBackground;

const TRUE_PHRASES = [
  "An exclusivity clause was not found in the contract.",
  "Price increase terms are not in the document.",
  "The contract does not mention arbitration.",
  "The file doesn't contain any refund policy.",
  "This agreement does not specify a deadline for delivery.",
  "I couldn't find any mention of a liability cap.",
  "I could not find a non-compete clause in the PDF.",
  "There is no mention of governing law in the text.",
  "There is no clause covering late payment penalties.",
  "Indemnification is not stated in the uploaded file.",
  "Renewal terms are missing from the agreement.",
  "Audit rights are absent from this contract.",
  "Nothing in the document addresses intellectual property ownership.",
  "Nowhere in the contract is a warranty period listed.",
  "The report did not include any insurance coverage details.",
  "Notice period: not found.",
];

const FALSE_PHRASES = [
  "I found it on page 3.",
  "The contract mentions a price increase in Section 4.2.",
  "404 Not Found",
  "HTTP 404 not found when fetching the endpoint.",
  "bash: halfread: command not found",
  "Module not found: Error: Can't resolve 'react'",
  "If not found, return null.",
  "When a key is not found, the dictionary raises KeyError.",
  "The defendant was not found to be liable.",
  "No errors found in your script.",
  "I found no issues with the formatting.",
  "He does not have a car.",
  "This function does not return a value.",
  "The renewal clause is found on page 12 of the PDF.",
  "Check whether arbitration is in the agreement.",
];

test("detects at least 12 true denial phrases", () => {
  assert.ok(TRUE_PHRASES.length >= 12);
  for (const phrase of TRUE_PHRASES) {
    const found = detect.findDenialSentence(phrase);
    assert.ok(found, `Expected match for: ${phrase}`);
  }
});

test("ignores at least 12 non-denial, code, and positive phrases", () => {
  assert.ok(FALSE_PHRASES.length >= 12);
  for (const phrase of FALSE_PHRASES) {
    const found = detect.findDenialSentence(phrase);
    assert.equal(found, null, `Expected NO match for: ${phrase}`);
  }
});

test("ignores user messages and code blocks even when text contains denial words", () => {
  const phrase = "The contract does not mention arbitration.";
  assert.equal(detect.findDenialSentence(phrase, { isUser: true }), null);
  assert.equal(detect.findDenialSentence("404 not found", { isCode: true }), null);
  assert.equal(detect.findDenialSentence(phrase, { isCode: true }), null);
});

test("extracts the matching sentence from a multi-sentence paragraph", () => {
  const para =
    "I reviewed Sec. 1.1 and Dr. Smith's note on page 2. " +
    "The contract does not mention a price increase. " +
    "Let me know if you want to check another section.";
  const got = detect.findDenialSentence(para);
  assert.equal(got, "The contract does not mention a price increase.");
});

test("guessWords picks 1 to 4 useful words from the sentence", () => {
  const cases = [
    ['I could not find "price increase" in the file.', "price increase"],
    ["The contract does not mention arbitration.", "arbitration"],
    ["There is no mention of a liability cap in the document.", "liability cap"],
    ["Audit rights are absent from this contract.", "audit rights"],
    ["The PDF does not contain any refund rules.", "refund rules"],
  ];
  for (const [sentence, expected] of cases) {
    const words = detect.guessWords(sentence);
    assert.equal(words, expected);
    const count = words.split(/\s+/).filter(Boolean).length;
    assert.ok(count >= 1 && count <= 4, `Expected 1-4 words, got ${count}: ${words}`);
  }
});

test("buildQuestion asks for 3+ wordings, pages read, and 'cannot tell'", () => {
  const sentence = "The contract does not mention arbitration.";
  const q = detect.buildQuestion(sentence, "arbitration");
  assert.ok(q.includes(sentence));
  assert.ok(q.includes("arbitration"));
  assert.match(q, /three other wordings/i);
  assert.match(q, /pages/i);
  assert.match(q, /cannot tell/i);
});

test("buildSearchUrl builds the shared own.html#words= link", () => {
  assert.equal(
    detect.buildSearchUrl("price increase"),
    "https://adityakuranjekar.github.io/halfread/own.html#words=price%20increase"
  );
  assert.equal(
    detect.buildSearchUrl(""),
    "https://adityakuranjekar.github.io/halfread/own.html"
  );
});

test("siteForHost recognizes only the three supported chat sites", () => {
  assert.equal(detect.siteForHost("chatgpt.com"), "chatgpt");
  assert.equal(detect.siteForHost("claude.ai"), "claude");
  assert.equal(detect.siteForHost("gemini.google.com"), "gemini");
  assert.equal(detect.siteForHost("example.com"), null);
});

test("manifest.json is valid MV3 with minimal permissions and existing files", () => {
  const manifestPath = join(extDir, "manifest.json");
  assert.ok(existsSync(manifestPath), "manifest.json must exist");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, "0.2.0");
  assert.deepEqual([...manifest.permissions].sort(), ["contextMenus", "storage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.background?.service_worker, "background.js");

  const expectedMatches = [
    "https://chatgpt.com/*",
    "https://claude.ai/*",
    "https://gemini.google.com/*",
  ];
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].matches, expectedMatches);

  const referencedFiles = new Set([
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    manifest.action?.default_popup,
    manifest.background?.service_worker,
    ...manifest.content_scripts.flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]),
  ].filter(Boolean));

  for (const rel of referencedFiles) {
    const full = join(extDir, rel);
    assert.ok(existsSync(full), `Missing file referenced in manifest: ${rel}`);
  }

  // Verify PNG signature and exact dimensions for 16, 48, 128
  for (const [sizeStr, rel] of Object.entries(manifest.icons)) {
    const size = Number(sizeStr);
    const buf = readFileSync(join(extDir, rel));
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `Not a PNG: ${rel}`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(width, size, `${rel} width should be ${size}`);
    assert.equal(height, size, `${rel} height should be ${size}`);
  }
});

test("security hygiene: no innerHTML, no inline scripts, no remote code", () => {
  const jsFiles = readdirSync(extDir).filter((f) => f.endsWith(".js"));
  for (const file of jsFiles) {
    const src = readFileSync(join(extDir, file), "utf8");
    assert.doesNotMatch(src, /\.innerHTML\b/, `${file} must not use innerHTML`);
    assert.doesNotMatch(src, /\beval\s*\(/, `${file} must not use eval`);
    assert.doesNotMatch(src, /\bnew\s+Function\b/, `${file} must not use new Function`);
  }
  const popupHtml = readFileSync(join(extDir, "popup.html"), "utf8");
  assert.doesNotMatch(popupHtml, /<script(?![^>]*\bsrc=)[^>]*>/i, "popup.html must not have inline scripts");
  assert.doesNotMatch(popupHtml, /\bon[a-z]+\s*=/i, "popup.html must not have inline event handlers");
});

function makeFakeChrome() {
  const installedListeners = [];
  const clickedListeners = [];
  const createdMenus = [];
  const openedTabs = [];
  return {
    createdMenus,
    openedTabs,
    chrome: {
      runtime: {
        onInstalled: { addListener: (fn) => installedListeners.push(fn) },
      },
      contextMenus: {
        create: (opts) => createdMenus.push(opts),
        onClicked: { addListener: (fn) => clickedListeners.push(fn) },
      },
      tabs: {
        create: (opts) => openedTabs.push(opts),
      },
    },
    triggerInstalled() {
      for (const fn of installedListeners) fn();
    },
    triggerClick(info) {
      for (const fn of clickedListeners) fn(info);
    },
  };
}

test("context menu: creates item on install and opens encoded link on click", () => {
  const fake = makeFakeChrome();
  bg.register(fake.chrome);

  assert.equal(fake.createdMenus.length, 0);
  fake.triggerInstalled();
  assert.equal(fake.createdMenus.length, 1);
  assert.equal(fake.createdMenus[0].title, "Check with halfread");
  assert.deepEqual(fake.createdMenus[0].contexts, ["selection"]);
  const menuId = fake.createdMenus[0].id;
  assert.ok(menuId);

  const sample = '  "किराया"\n\t&  #2  rules  ';
  fake.triggerClick({ menuItemId: menuId, selectionText: sample });
  assert.equal(fake.openedTabs.length, 1);
  const openedUrl = fake.openedTabs[0].url;
  assert.equal(
    openedUrl,
    `https://adityakuranjekar.github.io/halfread/own.html#words=${encodeURIComponent('"किराया" & #2 rules')}`
  );
  assert.equal(decodeURIComponent(openedUrl.split("#words=")[1]), '"किराया" & #2 rules');
});

test("context menu: long text is squashed, trimmed, and cut to <=100 chars at a word end", () => {
  const longText =
    "  alpha   beta gamma delta epsilon zeta eta theta iota kappa lambda " +
    "mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega  ";
  const url = bg.selectionToUrl(longText);
  assert.ok(url);
  const decoded = decodeURIComponent(url.split("#words=")[1]);
  assert.ok(decoded.length <= 100, `Expected <= 100 chars, got ${decoded.length}`);
  assert.ok(!/\s{2,}/.test(decoded), "Whitespace should be squashed");
  assert.equal(decoded, decoded.trim());
  // Ensure it did not cut in the middle of a word
  const fullClean = longText.replace(/\s+/g, " ").trim();
  assert.equal(fullClean.charAt(decoded.length), " ");

  // Single word over 100 chars still respects the 100-char cap
  const oneWord = "a".repeat(130);
  const oneWordDecoded = decodeURIComponent(bg.selectionToUrl(oneWord).split("#words=")[1]);
  assert.equal(oneWordDecoded.length, 100);
});

test("context menu: empty or whitespace-only selection is ignored", () => {
  const fake = makeFakeChrome();
  bg.register(fake.chrome);
  fake.triggerInstalled();
  const menuId = fake.createdMenus[0].id;

  assert.equal(bg.selectionToUrl(""), null);
  assert.equal(bg.selectionToUrl("   \n\t  "), null);
  assert.equal(bg.selectionToUrl(undefined), null);

  fake.triggerClick({ menuItemId: menuId, selectionText: "" });
  fake.triggerClick({ menuItemId: menuId, selectionText: "   \n\t " });
  fake.triggerClick({ menuItemId: menuId });
  fake.triggerClick({ menuItemId: "other-item", selectionText: "arbitration" });
  assert.equal(fake.openedTabs.length, 0);
});

function loadPlaywright() {
  const candidates = [
    "playwright",
    join(process.env.APPDATA || "", "npm", "node_modules", "playwright"),
  ];
  for (const id of candidates) {
    if (!id) continue;
    try {
      return require(id);
    } catch {
      // try next
    }
  }
  return null;
}

const pw = loadPlaywright();

test("browser check: injects button and shadow panel on a local fake chat page", { skip: !pw && "Playwright not installed" }, async (t) => {
  let browser = null;
  let lastErr = null;
  for (const opts of [{ headless: true }, { headless: true, channel: "chrome" }, { headless: true, channel: "msedge" }]) {
    try {
      browser = await pw.chromium.launch(opts);
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!browser) {
    t.skip(`Chromium unavailable: ${lastErr?.message.split("\n")[0] || "unknown"}`);
    return;
  }
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 700 } });
    let submitted = false;
    await page.exposeFunction("onFormSubmit", () => { submitted = true; });
    await page.setContent(`<!doctype html>
      <html><body>
        <div data-message-author-role="user">
          <p>The contract does not mention arbitration, right?</p>
        </div>
        <div data-message-author-role="assistant">
          <p id="p-found">I found it on page 3.</p>
          <p id="p-deny">The contract does not mention arbitration.</p>
          <pre><code>404 not found</code></pre>
          <ul>
            <li id="li-deny">I couldn't find any mention of a liability cap.</li>
            <li id="li-code">Check <code>not found</code> in the logs.</li>
          </ul>
        </div>
        <form onsubmit="event.preventDefault(); window.onFormSubmit();">
          <textarea id="prompt-textarea"></textarea>
          <button type="submit">Send</button>
        </form>
      </body></html>`);

    await page.addScriptTag({ path: join(extDir, "detect.js") });
    await page.addScriptTag({ path: join(extDir, "content.js") });
    await page.waitForTimeout(700);

    const triggerCount = await page.locator('[data-halfread-host="trigger"]').count();
    assert.equal(triggerCount, 2, "Should add buttons only to the 2 AI denial blocks");

    // Mutate the DOM and verify no duplicate buttons are added
    await page.evaluate(() => {
      const span = document.createElement("span");
      span.textContent = " ";
      document.body.append(span);
    });
    await page.waitForTimeout(700);
    assert.equal(await page.locator('[data-halfread-host="trigger"]').count(), 2);

    // Open the shadow DOM panel from the first trigger
    await page.evaluate(() => {
      const host = document.querySelector('[data-halfread-host="trigger"]');
      host.shadowRoot.querySelector("button").click();
    });

    const panel = await page.evaluate(() => {
      const host = document.querySelector('[data-halfread-host="panel"]');
      if (!host) return null;
      const sr = host.shadowRoot;
      const quote = sr.querySelector(".quote")?.textContent;
      const href = sr.querySelector("a.link-btn")?.href;
      const rect = sr.querySelector(".panel")?.getBoundingClientRect();
      sr.querySelector("button.btn").click();
      const status = sr.querySelector(".status")?.textContent;
      const boxVal = document.getElementById("prompt-textarea").value;
      return { quote, href, status, boxVal, width: rect?.width, right: rect?.right };
    });

    assert.ok(panel, "Shadow DOM panel should open");
    assert.equal(panel.quote, "The contract does not mention arbitration.");
    assert.equal(panel.href, "https://adityakuranjekar.github.io/halfread/own.html#words=arbitration");
    assert.match(panel.boxVal, /three other wordings/i);
    assert.match(panel.boxVal, /cannot tell/i);
    assert.equal(submitted, false, "Must never send the chat message");
    assert.ok(panel.right <= 360, `Panel should fit within 360px viewport (right=${panel.right})`);

    // words the person has already typed stay as they are
    const kept = await page.evaluate(async () => {
      const box = document.getElementById("prompt-textarea");
      box.value = "my own draft";
      document.querySelector('[data-halfread-host="panel"]').shadowRoot.querySelector("button.btn").click();
      return box.value;
    });
    assert.equal(kept, "my own draft");

    // a rich text box, as these sites use
    const rich = await page.evaluate(async () => {
      const old = document.getElementById("prompt-textarea");
      const box = document.createElement("div");
      box.id = "prompt-textarea";
      box.contentEditable = "true";
      box.style.cssText = "width:200px;height:60px";
      old.replaceWith(box);
      document.querySelector('[data-halfread-host="panel"]').shadowRoot.querySelector("button.btn").click();
      return box.textContent;
    });
    assert.match(rich, /three other wordings/i);
    assert.equal(submitted, false, "Must never send the chat message");
  } finally {
    await browser.close();
  }
});
