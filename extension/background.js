(function (root) {
  "use strict";

  const OWN_URL = "https://adityakuranjekar.github.io/halfread/own.html";
  const MENU_ID = "halfread-check-selection";
  const MENU_TITLE = "Check with halfread";
  const MAX_LEN = 100;

  function trimSelection(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    if (clean.length <= MAX_LEN) return clean;
    const cut = clean.slice(0, MAX_LEN + 1).lastIndexOf(" ");
    if (cut > 0) return clean.slice(0, cut);
    return clean.slice(0, MAX_LEN);
  }

  function selectionToUrl(text) {
    const words = trimSelection(text);
    if (!words) return null;
    return `${OWN_URL}#words=${encodeURIComponent(words)}`;
  }

  function register(chromeApi) {
    if (!chromeApi || !chromeApi.runtime || !chromeApi.contextMenus) return;

    chromeApi.runtime.onInstalled.addListener(() => {
      chromeApi.contextMenus.create({
        id: MENU_ID,
        title: MENU_TITLE,
        contexts: ["selection"],
      });
    });

    chromeApi.contextMenus.onClicked.addListener((info) => {
      if (!info || info.menuItemId !== MENU_ID) return;
      const url = selectionToUrl(info.selectionText);
      if (!url) return;
      chromeApi.tabs.create({ url });
    });
  }

  if (typeof chrome !== "undefined") {
    register(chrome);
  }

  const api = {
    OWN_URL,
    MENU_ID,
    MENU_TITLE,
    MAX_LEN,
    trimSelection,
    selectionToUrl,
    register,
  };

  root.HalfreadBackground = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
