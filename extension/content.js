(function () {
  "use strict";

  const Detect = globalThis.HalfreadDetect;
  if (!Detect) return;

  const SITE_CONFIG = {
    chatgpt: {
      assistant: [
        '[data-message-author-role="assistant"]',
        'article[data-turn="assistant"]',
      ],
      user: [
        '[data-message-author-role="user"]',
        'article[data-turn="user"]',
      ],
      streaming: ".result-streaming, [data-is-streaming='true']",
      input: [
        "#prompt-textarea",
        'div.ProseMirror[contenteditable="true"]',
        'textarea[name="prompt-textarea"]',
        'textarea[data-id="root"]',
      ],
    },
    claude: {
      assistant: [
        '[data-testid="assistant-message"]',
        ".font-claude-response",
        ".font-claude-message",
      ],
      user: [
        '[data-testid="user-message"]',
        ".font-user-message",
      ],
      streaming: '[data-is-streaming="true"]',
      input: [
        '[data-testid="chat-input"]',
        'div.ProseMirror[contenteditable="true"]',
        'div[contenteditable="true"][aria-label]',
      ],
    },
    gemini: {
      assistant: [
        "model-response",
        ".model-response-text",
        "message-content",
      ],
      user: [
        "user-query",
        ".user-query",
        "[data-user-query]",
      ],
      streaming: ".response-streaming, [data-is-streaming='true']",
      input: [
        '.ql-editor[contenteditable="true"]',
        'rich-textarea [contenteditable="true"]',
        'div[contenteditable="true"][role="textbox"]',
        "textarea",
      ],
    },
    generic: {
      assistant: [
        '[data-message-author-role="assistant"]',
        '[data-role="assistant"]',
        '[data-author="assistant"]',
      ],
      user: [
        '[data-message-author-role="user"]',
        '[data-role="user"]',
        '[data-author="user"]',
      ],
      streaming: '[data-is-streaming="true"], .result-streaming',
      input: [
        "#prompt-textarea",
        'div[contenteditable="true"]',
        "textarea",
      ],
    },
  };

  const currentSite = Detect.siteForHost(location.hostname) || "generic";
  const config = SITE_CONFIG[currentSite] || SITE_CONFIG.generic;
  const userSelector = config.user.join(", ");
  const assistantSelector = config.assistant.join(", ");

  let enabled = true;
  let observer = null;
  let scanTimer = null;
  let activePanel = null;
  let activeTrigger = null;

  let checkedText = new WeakMap();

  function getBlockTextWithoutCode(el) {
    let text = "";
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        let p = node.parentElement;
        while (p && p !== el) {
          const tag = p.tagName;
          if (
            tag === "CODE" ||
            tag === "PRE" ||
            tag === "SCRIPT" ||
            tag === "STYLE" ||
            tag === "BUTTON" ||
            p.hasAttribute("data-halfread-host")
          ) {
            return NodeFilter.FILTER_REJECT;
          }
          if (el.tagName === "LI" && (tag === "UL" || tag === "OL")) {
            return NodeFilter.FILTER_REJECT;
          }
          p = p.parentElement;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      text += node.nodeValue;
    }
    return text.replace(/\s+/g, " ").trim();
  }

  function hasExistingTrigger(el) {
    if (el.tagName === "LI") {
      return Boolean(el.querySelector(":scope > [data-halfread-host='trigger']"));
    }
    const next = el.nextElementSibling;
    return Boolean(next && next.getAttribute("data-halfread-host") === "trigger");
  }

  function isInsideExcluded(el) {
    if (el.closest("pre, code, script, style, textarea, input, [data-halfread-host]")) {
      return true;
    }
    if (userSelector && el.closest(userSelector)) {
      return true;
    }
    if (el.tagName === "LI" && el.querySelector(":scope > p")) {
      return true;
    }
    return false;
  }

  function findChatInput() {
    for (const sel of config.input) {
      const candidates = document.querySelectorAll(sel);
      for (const el of candidates) {
        if (el.closest("[data-halfread-host]")) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && !el.disabled && !el.readOnly) {
          return el;
        }
      }
    }
    return null;
  }

  // Never replaces words the person has already typed: then the question is copied instead.
  function fillChatInput(el, text) {
    if ((el.value ?? el.textContent ?? "").trim()) return false;
    el.focus();
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      const proto = Object.getPrototypeOf(el);
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) {
        setter.call(el, text);
      } else {
        el.value = text;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    if (el.isContentEditable) {
      // the editors on these sites follow real typing, not a changed textContent
      document.execCommand("insertText", false, text);
      return el.textContent.trim().length > 0;
    }
    return false;
  }

  function closePanel(returnFocus) {
    if (activePanel) {
      activePanel.remove();
      activePanel = null;
    }
    if (returnFocus && activeTrigger && activeTrigger.isConnected) {
      activeTrigger.focus();
    }
    activeTrigger = null;
  }

  function openPanel(triggerBtn, sentence) {
    if (activePanel && activeTrigger === triggerBtn) {
      closePanel(true);
      return;
    }
    closePanel(false);
    activeTrigger = triggerBtn;

    const words = Detect.guessWords(sentence);
    const question = Detect.buildQuestion(sentence, words);
    const searchUrl = Detect.buildSearchUrl(words);

    const host = document.createElement("div");
    host.setAttribute("data-halfread-host", "panel");
    host.style.position = "fixed";
    host.style.zIndex = "2147483647";
    host.style.top = "0";
    host.style.left = "0";
    host.style.width = "0";
    host.style.height = "0";

    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      * { box-sizing: border-box; }
      .panel {
        position: fixed;
        width: min(360px, calc(100vw - 24px));
        background: #ffffff;
        color: #0e1420;
        border: 1px solid #dde2ec;
        border-radius: 16px;
        box-shadow: 0 18px 40px -16px rgba(14, 20, 32, 0.35);
        padding: 16px;
        font: 14px/1.45 "Segoe UI", system-ui, -apple-system, sans-serif;
        z-index: 2147483647;
      }
      .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
      }
      .mark {
        font-size: 17px;
        line-height: 1;
        letter-spacing: -0.02em;
        color: #0e1420;
        font-weight: 800;
      }
      .mark span {
        color: #56627a;
        font-weight: 300;
      }
      .close {
        appearance: none;
        border: 0;
        background: transparent;
        color: #56627a;
        font: 600 18px/1 system-ui, sans-serif;
        width: 32px;
        height: 32px;
        border-radius: 8px;
        cursor: pointer;
        display: grid;
        place-items: center;
      }
      .close:hover { background: #eef1f6; color: #0e1420; }
      .close:focus-visible, .btn:focus-visible, .link-btn:focus-visible {
        outline: 3px solid #c01455;
        outline-offset: 2px;
      }
      .quote {
        margin: 0 0 12px;
        padding: 10px 12px;
        background: #eef1f6;
        border-radius: 10px;
        color: #0e1420;
        font-size: 13.5px;
        line-height: 1.45;
        max-height: 120px;
        overflow-y: auto;
        overflow-wrap: anywhere;
      }
      .actions {
        display: grid;
        gap: 8px;
      }
      .btn, .link-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        min-height: 40px;
        padding: 9px 14px;
        border-radius: 10px;
        font: 700 13.5px/1.2 "Segoe UI", system-ui, sans-serif;
        text-decoration: none;
        cursor: pointer;
        transition: background-color 0.15s ease, transform 0.15s ease;
      }
      .btn {
        border: 0;
        background: #0e1420;
        color: #ffffff;
      }
      .btn:hover { background: #c01455; }
      .link-btn {
        border: 2px solid #0e1420;
        background: #ffffff;
        color: #0e1420;
      }
      .link-btn:hover { background: #eef1f6; }
      .status {
        margin: 10px 0 0;
        font-size: 12.5px;
        color: #56627a;
        min-height: 0;
      }
      .status:empty { display: none; }
      .fallback {
        width: 100%;
        margin-top: 8px;
        padding: 8px;
        border: 1px solid #76829a;
        border-radius: 8px;
        font: 12.5px/1.4 "Segoe UI", system-ui, sans-serif;
        color: #0e1420;
        background: #ffffff;
        resize: vertical;
      }
      @media (prefers-reduced-motion: reduce) {
        .btn, .link-btn { transition: none; }
      }
    `;

    const panel = document.createElement("div");
    panel.className = "panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Check this claim");

    const top = document.createElement("div");
    top.className = "top";

    const mark = document.createElement("div");
    mark.className = "mark";
    mark.append("half");
    const markLight = document.createElement("span");
    markLight.textContent = "read";
    mark.append(markLight);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "close";
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => closePanel(true));

    top.append(mark, closeBtn);

    const quote = document.createElement("p");
    quote.className = "quote";
    quote.textContent = sentence;

    const actions = document.createElement("div");
    actions.className = "actions";

    const askBtn = document.createElement("button");
    askBtn.type = "button";
    askBtn.className = "btn";
    askBtn.textContent = "Ask it to look again";

    const searchLink = document.createElement("a");
    searchLink.className = "link-btn";
    searchLink.href = searchUrl;
    searchLink.target = "_blank";
    searchLink.rel = "noopener noreferrer";
    searchLink.textContent = "Search the file yourself";

    const status = document.createElement("p");
    status.className = "status";
    status.setAttribute("role", "status");

    askBtn.addEventListener("click", async () => {
      const box = findChatInput();
      if (box && fillChatInput(box, question)) {
        status.textContent = "Put in the chat box. Send when ready.";
        return;
      }
      try {
        await navigator.clipboard.writeText(question);
        status.textContent = "Copied. Paste it into the chat box.";
      } catch {
        status.textContent = "Copy this question into the chat box.";
        if (!panel.querySelector(".fallback")) {
          const area = document.createElement("textarea");
          area.className = "fallback";
          area.rows = 4;
          area.readOnly = true;
          area.value = question;
          panel.append(area);
          area.select();
        }
      }
    });

    actions.append(askBtn, searchLink);
    panel.append(top, quote, actions, status);
    shadow.append(style, panel);
    document.body.append(host);
    activePanel = host;

    // Position panel near the trigger without overflowing viewport
    const rect = triggerBtn.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const pad = 12;
    let left = Math.min(Math.max(pad, rect.left), Math.max(pad, window.innerWidth - panelRect.width - pad));
    let topPos = rect.bottom + 8;
    if (topPos + panelRect.height > window.innerHeight - pad) {
      topPos = Math.max(pad, rect.top - panelRect.height - 8);
    }
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(topPos)}px`;

    askBtn.focus();
  }

  function createTrigger(sentence) {
    const host = document.createElement("span");
    host.setAttribute("data-halfread-host", "trigger");
    host.style.display = "inline-block";
    host.style.marginLeft = "6px";
    host.style.verticalAlign = "baseline";

    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; display: inline-block; }
      button {
        appearance: none;
        border: 1.5px solid #0e1420;
        background: #ffffff;
        color: #0e1420;
        border-radius: 999px;
        padding: 2px 9px;
        font: 700 12px/1.4 "Segoe UI", system-ui, -apple-system, sans-serif;
        cursor: pointer;
        vertical-align: middle;
        transition: background-color 0.15s ease, color 0.15s ease;
      }
      button:hover {
        background: #0e1420;
        color: #ffffff;
      }
      button:focus-visible {
        outline: 3px solid #c01455;
        outline-offset: 2px;
      }
      @media (prefers-reduced-motion: reduce) {
        button { transition: none; }
      }
    `;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Check this";
    btn.setAttribute("aria-haspopup", "dialog");
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openPanel(btn, sentence);
    });

    shadow.append(style, btn);
    return host;
  }

  function scan() {
    if (!enabled) return;
    if (config.streaming && document.querySelector(config.streaming)) {
      scheduleScan(500);
      return;
    }

    const messages = document.querySelectorAll(assistantSelector);
    if (!messages.length) return;

    const toInsert = [];
    for (const msg of messages) {
      if (userSelector && msg.closest(userSelector)) continue;
      const blocks = msg.querySelectorAll("p, li");
      for (const el of blocks) {
        if (isInsideExcluded(el)) continue;
        if (hasExistingTrigger(el)) continue;
        const text = getBlockTextWithoutCode(el);
        if (!text) continue;
        if (checkedText.get(el) === text) continue;
        checkedText.set(el, text);
        const sentence = Detect.findDenialSentence(text);
        if (sentence) {
          toInsert.push([el, sentence]);
        }
      }
    }

    if (!toInsert.length) return;

    const BATCH = 20;
    let idx = 0;
    function flush() {
      const end = Math.min(idx + BATCH, toInsert.length);
      for (; idx < end; idx++) {
        const [el, sentence] = toInsert[idx];
        if (!el.isConnected || hasExistingTrigger(el)) continue;
        const trigger = createTrigger(sentence);
        if (el.tagName === "LI") {
          el.append(trigger);
        } else {
          el.insertAdjacentElement("afterend", trigger);
        }
      }
      if (idx < toInsert.length) {
        requestAnimationFrame(flush);
      }
    }
    requestAnimationFrame(flush);
  }

  function scheduleScan(delay = 450) {
    if (!enabled) return;
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, delay);
  }

  function removeAllInjected() {
    closePanel(false);
    checkedText = new WeakMap(); // so the buttons come back when the site is turned on again
    for (const node of document.querySelectorAll("[data-halfread-host]")) {
      node.remove();
    }
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      if (!enabled) return;
      for (const m of mutations) {
        if (m.target instanceof Element && m.target.closest("[data-halfread-host]")) continue;
        scheduleScan(450);
        return;
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && activePanel) {
      closePanel(true);
    }
  });

  document.addEventListener("click", (ev) => {
    if (!activePanel) return;
    const path = ev.composedPath ? ev.composedPath() : [];
    if (path.includes(activePanel)) return;
    if (activeTrigger && path.includes(activeTrigger)) return;
    closePanel(false);
  });

  async function init() {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
      try {
        const saved = await chrome.storage.sync.get(Detect.DEFAULT_SETTINGS);
        if (currentSite in saved) {
          enabled = Boolean(saved[currentSite]);
        }
      } catch {
        enabled = true;
      }
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "sync" || !(currentSite in changes)) return;
        enabled = Boolean(changes[currentSite].newValue);
        if (enabled) {
          scheduleScan(100);
        } else {
          removeAllInjected();
        }
      });
    }
    startObserver();
    if (enabled) scheduleScan(300);
  }

  init();
})();
