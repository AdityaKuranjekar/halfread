// "Show me how": three short steps that point at the real page. Nothing opens by itself, and any press on the page ends it.
const STEPS = {
  home: [[".them", "Someone asks about a contract. You’re the AI."], ["#got", "This is all the text you were given."], ["#yours", "Pick a reply. Then see what you missed."]],
  own: [[".pick", "Choose your document. It stays in your browser."], ["#sample", "No file? Try our made-up contract."], [".top summary", "Change how the search works here."]],
  test: [["#give", "Download our made-up contract."], ["#give", "Give it to your AI with our 15 questions."], ["#give", "Paste its reply. We’ll show what it missed."]],
};

/** Where the bubble goes: under the target if it fits, else above it, and always on the screen. */
export function place(target, bubble, screen, gap = 16, edge = 12) {
  const below = target.bottom + gap + bubble.height <= screen.height - edge;
  const top = below ? target.bottom + gap : Math.max(edge, target.top - gap - bubble.height);
  return { top, left: Math.max(edge, Math.min(target.left, screen.width - bubble.width - edge)) };
}

function start(steps, opener) {
  let at = 0;
  const ring = document.createElement("div"), box = document.createElement("div");
  ring.className = "guide-ring";
  box.className = "guide";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Show me how");
  box.innerHTML = '<p aria-live="polite"></p><div><span></span><button type="button" class="stop">Close</button><button type="button" class="on"></button></div>';
  const [text, count, stop, next] = ["p", "span", ".stop", ".on"].map((css) => box.querySelector(css));
  const target = () => document.querySelector(steps[at][0]);
  function move() {
    const r = target()?.getBoundingClientRect();
    if (!r?.width) return end();
    const pad = 8;
    Object.assign(ring.style, { top: `${r.top - pad}px`, left: `${r.left - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const p = place(r, box.getBoundingClientRect(), { width: document.documentElement.clientWidth, height: innerHeight });
    Object.assign(box.style, { top: `${p.top}px`, left: `${p.left}px` });
  }
  function show() {
    const el = target();
    if (!el) return end();
    text.textContent = steps[at][1];
    count.textContent = `${at + 1} of ${steps.length}`;
    next.textContent = at === steps.length - 1 ? "Got it" : "Next";
    stop.hidden = at === steps.length - 1;
    const r = el.getBoundingClientRect();
    if (r.top < 80 || r.bottom > innerHeight - 170) el.scrollIntoView({ block: "center", behavior: "instant" });
    move();
  }
  function end(back = true) {
    ring.remove(); box.remove();
    removeEventListener("scroll", move); removeEventListener("resize", move);
    document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", away, true);
    if (back) opener.focus({ preventScroll: true });
  }
  const key = (e) => { if (e.key === "Escape") end(); };
  const away = (e) => { if (!box.contains(e.target)) end(false); };
  next.addEventListener("click", () => { if (++at === steps.length) end(); else show(); });
  stop.addEventListener("click", () => end());
  document.body.append(ring, box);
  addEventListener("scroll", move, { passive: true }); addEventListener("resize", move);
  document.addEventListener("keydown", key); document.addEventListener("pointerdown", away, true);
  show();
  next.focus({ preventScroll: true });
}

if (typeof document !== "undefined") {
  for (const button of document.querySelectorAll("[data-guide]")) {
    button.hidden = false;
    button.addEventListener("click", () => start(STEPS[button.dataset.guide], button));
  }
}
export { STEPS };
