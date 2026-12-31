(function () {
  "use strict";

  const Detect = globalThis.HalfreadDetect;
  const defaults = Detect ? Detect.DEFAULT_SETTINGS : { chatgpt: true, claude: true, gemini: true };
  const keys = Object.keys(defaults);
  const statusEl = document.getElementById("status");

  async function load() {
    let saved = { ...defaults };
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
      try {
        saved = await chrome.storage.sync.get(defaults);
      } catch {
        saved = { ...defaults };
      }
    }
    for (const key of keys) {
      const box = document.getElementById(key);
      if (!box) continue;
      box.checked = Boolean(saved[key]);
      box.addEventListener("change", async () => {
        if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
          try {
            await chrome.storage.sync.set({ [key]: box.checked });
            statusEl.textContent = "Saved.";
          } catch {
            statusEl.textContent = "Couldn't save setting.";
          }
        }
      });
    }
  }

  load();
})();
