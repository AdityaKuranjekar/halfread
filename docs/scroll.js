// Scrolling with some weight: the wheel glides and settles, and each part of the page arrives a little behind the scroll.
// Touch, the keyboard and the scrollbar stay as the browser does them. With reduced motion, none of this runs.

/** How much of the way to go in `ms`, so that it feels the same on a 60 Hz and a 144 Hz screen. */
export const share = (ms, weight) => 1 - Math.exp(-ms / weight);
/** From 1 (just below the screen) to 0 (in place). `room` is how far this part can still travel up the screen. */
export const away = (top, height, room) => (1 - Math.min(1, Math.max(0, (height - top) / Math.max(1, Math.min(height * 0.6, room))))) ** 2;

const WHEEL = 130, PARTS = 110; // milliseconds: higher is heavier
// what moves, and how far behind it starts, in pixels
const DEPTH = [[".letters", 150], ["#wh", 70], ["#rh", 50], [".three > div", 80, 60], [".two > .block", 90, 80]];

function start() {
  const root = document.documentElement, calm = matchMedia("(prefers-reduced-motion: reduce)");
  const parts = DEPTH.flatMap(([css, depth, more = 0]) => [...document.querySelectorAll(css)].map((el, i) => ({ el, depth: depth + i * more, y: null })));
  let target = null, mine = 0, last = 0, raf = 0;
  const end = () => root.scrollHeight - innerHeight;

  function frame(now) {
    const ms = Math.min(50, Math.max(0, now - last)); // the first frame can carry a time from before the wheel turned
    last = now;
    let moving = false;
    if (target !== null) {
      // someone used the keyboard or the scrollbar: they win
      if (Math.abs(scrollY - mine) > 3) target = null;
      else {
        target = Math.min(target, end());
        const left = target - mine;
        mine = Math.abs(left) < 0.6 ? target : mine + left * share(ms, WHEEL);
        scrollTo({ top: mine, behavior: "instant" });
        if (mine === target) target = null;
        else moving = true;
      }
    }
    const small = innerWidth < 700 ? 0.55 : 1, tops = parts.map((p) => p.el.getBoundingClientRect().top - (p.y ?? 0));
    parts.forEach((p, i) => {
      const room = innerHeight - (tops[i] + scrollY - end());
      const goal = calm.matches ? 0 : p.depth * small * away(tops[i], innerHeight, room);
      p.y = p.y === null || Math.abs(goal - p.y) < 0.3 ? goal : p.y + (goal - p.y) * share(ms, PARTS);
      if (p.y !== goal) moving = true;
      p.el.style.translate = p.y ? `0 ${p.y.toFixed(1)}px` : "";
    });
    raf = moving ? requestAnimationFrame(frame) : 0;
  }
  const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  function glide(to) {
    if (target === null) mine = scrollY;
    target = Math.min(end(), Math.max(0, to));
    wake();
  }

  addEventListener("wheel", (e) => {
    if (calm.matches || e.defaultPrevented || e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    for (let el = e.target; el instanceof Element && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return; // it scrolls by itself
    }
    e.preventDefault();
    glide((target ?? scrollY) + e.deltaY * [1, 32, innerHeight][e.deltaMode]);
  }, { passive: false });
  addEventListener("scroll", wake, { passive: true });
  addEventListener("resize", wake);
  wake();
  window.glideTo = (el) => (calm.matches ? el.scrollIntoView() : glide(scrollY + el.getBoundingClientRect().top));
}
if (typeof document !== "undefined") start();
