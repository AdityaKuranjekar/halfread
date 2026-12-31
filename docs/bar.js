// The bar on every page: the settings behind the gear, and the light or dark theme. It loads in the head, so the page never flashes the wrong theme.
(() => {
  "use strict";
  const THEME = "halfread-theme", SEARCH = "halfread-search", root = document.documentElement;
  const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* it lasts until the page is closed */ } };
  const night = matchMedia("(prefers-color-scheme: dark)");
  let theme = ["light", "dark", "device"].includes(read(THEME)) ? read(THEME) : "light";

  function paint() {
    const dark = theme === "dark" || (theme === "device" && night.matches);
    root.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#121a29" : "#ffffff");
  }
  paint();
  night.addEventListener("change", paint);

  function search() {
    let was = null;
    try { was = JSON.parse(read(SEARCH)); } catch { /* nothing kept */ }
    return { related: was?.related !== false, whole: was?.whole !== false };
  }

  document.addEventListener("DOMContentLoaded", () => {
    const top = document.querySelector(".top"), links = top?.querySelector(".links");
    if (links) {
      // one soft highlight that slides between the pages and rests on the page you're on
      const glide = document.createElement("i"), here = links.querySelector("[aria-current]");
      glide.className = "glide"; links.prepend(glide);
      const to = (a) => { glide.style.opacity = a ? 1 : 0; if (a) { glide.style.width = `${a.offsetWidth}px`; glide.style.transform = `translateX(${a.offsetLeft}px)`; } };
      to(here); document.fonts?.ready.then(() => to(here));
      links.addEventListener("pointerover", (e) => { const a = e.target.closest("a"); if (a) to(a); });
      links.addEventListener("focusin", (e) => to(e.target));
      for (const kind of ["pointerleave", "focusout"]) links.addEventListener(kind, () => to(here));
      const moved = () => top.classList.toggle("moved", scrollY > 16);
      moved(); addEventListener("scroll", moved, { passive: true });
    }
    const menu = document.querySelector(".top details"), place = document.getElementById("top-settings");
    if (!menu || !place) return;
    const options = search();
    const radio = (value, label) => `<label><input type="radio" name="theme" value="${value}"${theme === value ? " checked" : ""}><span>${label}</span></label>`;
    const box = (key, label) => `<label class="switchrow"><span>${label}</span><input type="checkbox" role="switch" data-search="${key}"${options[key] ? " checked" : ""}></label>`;
    place.innerHTML = `<fieldset class="themes"><legend>Theme</legend>${radio("light", "Light")}${radio("dark", "Dark")}${radio("device", "Same as device")}</fieldset>`
      + `<fieldset class="searching"><legend>Document search</legend>${box("related", "Also try related words")}${box("whole", "Match whole words only")}</fieldset>`;
    place.addEventListener("change", ({ target }) => {
      if (target.name === "theme") { theme = target.value; write(THEME, theme); paint(); return; }
      options[target.dataset.search] = target.checked;
      write(SEARCH, JSON.stringify(options));
      document.dispatchEvent(new CustomEvent("halfread-settings", { detail: { ...options } }));
    });
    const summary = menu.querySelector("summary");
    document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { menu.open = false; summary.focus(); } });
  });
})();
