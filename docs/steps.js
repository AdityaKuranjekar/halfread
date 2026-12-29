// One step on the screen at a time: the current step is open, finished ones fold to their title, later ones wait.
export function states(total, at, opened = -1) {
  return Array.from({ length: total }, (_, i) => (i === at ? "now" : i > at ? "later" : i === opened ? "open" : "done"));
}

// ids name the step elements; each has a title button with the id "<step>-head".
// With a key, the current step is kept, so a page the phone reloaded comes back to it.
export function stepper($, ids, { key, at: first = 0, changed, wait = 1100 } = {}) {
  let at = first, opened = -1, timer;
  if (key) {
    try {
      const kept = Number(localStorage.getItem(key));
      if (Number.isInteger(kept) && kept > 0 && kept < ids.length) at = kept;
    } catch { /* storage refused: start at the first step */ }
  }
  function draw() {
    states(ids.length, at, opened).forEach((state, i) => {
      $(ids[i]).dataset.state = state;
      $(`${ids[i]}-head`).setAttribute("aria-expanded", String(state === "now" || state === "open"));
    });
  }
  // to = ids.length folds every step, when the result is on screen; that is not kept
  function go(to, move = true) {
    clearTimeout(timer);
    [at, opened] = [to, -1];
    if (key && to < ids.length) {
      try { localStorage.setItem(key, String(to)); } catch { /* it lasts until a reload */ }
    }
    draw();
    changed?.(at);
    if (move && to < ids.length) {
      $(`${ids[to]}-head`).focus({ preventScroll: true });
      $(ids[to]).scrollIntoView({ block: "nearest" });
    }
  }
  // the step `from` is finished; a short pause lets the person see what their button did
  function done(from) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (from === at) return go(from + 1);
      opened = -1;
      draw();
    }, wait);
  }
  ids.forEach((id, i) => $(`${id}-head`).addEventListener("click", () => {
    if (i >= at) return;
    opened = opened === i ? -1 : i;
    draw();
  }));
  draw();
  return { go, done, get at() { return at; } };
}
