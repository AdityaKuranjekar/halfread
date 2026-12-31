(function (root) {
  "use strict";

  const OWN_URL = "https://adityakuranjekar.github.io/halfread/own.html";

  const SITES = {
    chatgpt: "chatgpt.com",
    claude: "claude.ai",
    gemini: "gemini.google.com",
  };

  const DEFAULT_SETTINGS = {
    chatgpt: true,
    claude: true,
    gemini: true,
  };

  const IGNORE_PATTERNS = [
    /\b(?:http\s*)?404\b/i,
    /\b(?:command|module|package|symbol|key|route|endpoint|executable|binary|page)\s+not\s+found\b/i,
    /\b(?:enoent|filenotfounderror|modulenotfounderror|keyerror|referenceerror|typeerror)\b/i,
    /^\s*(?:if|when|whenever|unless)\b[^.?!]{0,80}\bnot\s+found\b/i,
    /\bnot\s+found\s+to\s+be\b/i,
    /\bno\s+(?:errors?|issues?|bugs?|warnings?|problems?|matches?\s+found\s+in\s+code|syntax\s+errors?)\s+(?:were\s+)?found\b/i,
    /\bfound\s+no\s+(?:errors?|issues?|bugs?|warnings?|problems?|syntax\s+errors?)\b/i,
  ];

  const DOC_NOUN =
    "(?:contract|document|file|agreement|text|pdf|report|policy|record|attachment|upload|excerpt|snippet|transcript|manual|handbook|lease|deed|filing|paper|manuscript|draft|table|summary)";

  const CLAUSE_NOUN =
    "(?:clause|provision|section|term|terms|mention|reference|detail|details|information|rule|cap|limit|penalty|warranty|indemnity|notice|deadline|fee|price|date|right|requirement|policy|schedule|exhibit|appendix)";

  const DENIAL_PATTERNS = [
    /\b(?:is|are|was|were|be|been)?\s*not\s+found\b/i,
    new RegExp(
      `\\b(?:is|are|was|were|isn['’]t|aren['’]t|wasn['’]t|weren['’]t)?\\s*not\\s+(?:present\\s+)?in\\s+(?:the|this|that|your)?\\s*(?:provided\\s+|attached\\s+|uploaded\\s+|given\\s+|shared\\s+)?${DOC_NOUN}\\b`,
      "i"
    ),
    /\b(?:does\s+not|doesn['’]t|did\s+not|didn['’]t|do\s+not|don['’]t|never)\s+(?:mention|contain|specify|include|state|address|cover|provide|list|show|reference|discuss|appear|indicate)\b/i,
    new RegExp(
      `\\b(?:does\\s+not|doesn['’]t|did\\s+not|didn['’]t)\\s+have\\s+(?:any|a|an)\\s+${CLAUSE_NOUN}\\b`,
      "i"
    ),
    /\b(?:cannot|can['’]t|could\s+not|couldn['’]t|unable\s+to|wasn['’]t\s+able\s+to|was\s+not\s+able\s+to|failed\s+to|did\s+not|didn['’]t)\s+(?:find|locate|see|spot)\b/i,
    /\bno\s+(?:mention|reference|record|indication|evidence|sign|trace|clause|provision|section|term|language|information|details?)\s+(?:of|to|about|for|regarding|on|in)\b/i,
    new RegExp(
      `\\b(?:there\\s+(?:is|are)|there['’]s)\\s+no\\s+${CLAUSE_NOUN}\\b`,
      "i"
    ),
    /\b(?:is|are|was|were|isn['’]t|aren['’]t|wasn['’]t|weren['’]t)\s+(?:not\s+(?:mentioned|stated|specified|included|listed|shown|present|addressed|covered|provided|defined|disclosed|found)|missing\s+from|absent\s+from|omitted\s+from)\b/i,
    /\bnowhere\s+in\s+(?:the|this|that|your)\b/i,
    new RegExp(
      `\\bnothing\\s+in\\s+(?:the|this|that|your)\\s+(?:provided\\s+|attached\\s+|uploaded\\s+|given\\s+|shared\\s+)?${DOC_NOUN}\\b`,
      "i"
    ),
  ];

  const STOP_WORDS = new Set([
    "a", "an", "and", "any", "are", "as", "at", "be", "been", "being", "but", "by",
    "can", "cannot", "cant", "could", "couldnt", "did", "didnt", "do", "does",
    "doesnt", "dont", "for", "from", "had", "has", "have", "here", "i", "if",
    "in", "into", "is", "isnt", "it", "its", "me", "my", "no", "none", "nor",
    "not", "nothing", "nowhere", "of", "on", "or", "our", "out", "over", "so",
    "some", "such", "than", "that", "the", "their", "them", "there", "theres",
    "these", "they", "this", "those", "to", "too", "up", "us", "very", "was",
    "wasnt", "we", "were", "werent", "what", "when", "where", "which", "while",
    "who", "with", "within", "without", "would", "you", "your",
    // denial and document boilerplate
    "absent", "actually", "address", "addressed", "addresses", "agreement",
    "also", "apparently", "appear", "appeared", "appears", "attached",
    "attachment", "based", "clearly", "clause", "clauses", "concerning",
    "contain", "contained", "contains", "contract", "cover", "covered", "covers",
    "defined", "detail", "details", "directly", "disclosed", "discuss",
    "document", "draft", "either", "evidence", "excerpt", "explicitly", "failed",
    "file", "filing", "find", "found", "given", "handbook", "include", "included",
    "includes", "indicate", "indication", "info", "information", "language",
    "lease", "list", "listed", "lists", "locate", "manual", "manuscript",
    "mention", "mentioned", "mentions", "missing", "neither", "never", "omitted",
    "page", "pages", "paper", "part", "pdf", "policy", "present", "provide",
    "provided", "provides", "provision", "provisions", "really", "record",
    "records", "reference", "references", "regarding", "report", "said", "says",
    "section", "sections", "see", "seem", "seemed", "seems", "shared", "show",
    "shown", "shows", "sign", "snippet", "specifically", "specified", "specifies",
    "specify", "spot", "state", "stated", "states", "still", "summary", "table",
    "term", "terms", "text", "trace", "transcript", "unable", "upload", "uploaded",
    "whether",
  ]);

  function siteForHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    if (host === "chatgpt.com" || host.endsWith(".chatgpt.com")) return "chatgpt";
    if (host === "claude.ai" || host.endsWith(".claude.ai")) return "claude";
    if (host === "gemini.google.com") return "gemini";
    return null;
  }

  function splitSentences(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return [];
    const parts = [];
    let start = 0;
    const abbrev = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|No|Art|Sec|Inc|Ltd|Corp|Co|vs|etc|e\.g|i\.e|U\.S|U\.K|p|pp|v)$/i;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (ch !== "." && ch !== "?" && ch !== "!") continue;
      if (ch === "." && i > 0 && i + 1 < clean.length && /\d/.test(clean[i - 1]) && /\d/.test(clean[i + 1])) {
        continue;
      }
      if (ch === "." && abbrev.test(clean.slice(start, i))) continue;
      let end = i + 1;
      while (end < clean.length && /["'”’)\]]/.test(clean[end])) end++;
      if (end < clean.length && !/\s/.test(clean[end])) continue;
      const chunk = clean.slice(start, end).trim();
      if (chunk) parts.push(chunk);
      start = end;
      while (start < clean.length && /\s/.test(clean[start])) start++;
      i = start - 1;
    }
    if (start < clean.length) {
      const tail = clean.slice(start).trim();
      if (tail) parts.push(tail);
    }
    return parts;
  }

  function isDenialSentence(sentence) {
    const s = String(sentence || "").replace(/\s+/g, " ").trim();
    if (s.length < 6 || s.length > 600) return false;
    for (const re of IGNORE_PATTERNS) {
      if (re.test(s)) return false;
    }
    for (const re of DENIAL_PATTERNS) {
      if (re.test(s)) return true;
    }
    return false;
  }

  function findDenialSentence(text, options) {
    if (options && options.isUser) return null;
    if (options && options.isCode) return null;
    const sentences = splitSentences(text);
    for (const s of sentences) {
      if (isDenialSentence(s)) return s;
    }
    return null;
  }

  function cleanWord(token) {
    return token
      .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "")
      .replace(/[’']/g, "");
  }

  function pickWords(phrase, limit) {
    const out = [];
    const seen = new Set();
    const tokens = String(phrase || "").split(/\s+/);
    for (const raw of tokens) {
      const cleaned = raw.replace(/^[^a-zA-Z0-9-]+|[^a-zA-Z0-9-]+$/g, "");
      if (!cleaned) continue;
      const key = cleanWord(cleaned).toLowerCase();
      if (!key || key.length < 2) continue;
      if (STOP_WORDS.has(key)) continue;
      if (/^\d+$/.test(key)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned.toLowerCase());
      if (out.length >= limit) break;
    }
    return out;
  }

  function guessWords(sentence) {
    const s = String(sentence || "").trim();
    if (!s) return "";

    // 1. Prefer a short quoted phrase inside the sentence
    const quoteRe = /["“'‘`]([^"”'’`]{2,50})["”'’`]/g;
    let m;
    while ((m = quoteRe.exec(s)) !== null) {
      const picked = pickWords(m[1], 4);
      if (picked.length) return picked.join(" ");
    }

    // 2. Try the phrase right after a denial cue
    const afterCue = [
      /\b(?:mention|reference|record|indication|evidence|clause|provision|section|term|information|details?)\s+(?:of|to|about|for|regarding|on)\s+([^.,;:!?()]{2,80})/i,
      /\b(?:mention|contain|specify|include|state|address|cover|provide|list|show|find|locate|see|spot)\s+([^.,;:!?()]{2,80})/i,
      /\bno\s+([^.,;:!?()]{2,60}?)(?:\s+(?:in|within|from|on|at)\b|$)/i,
    ];
    for (const re of afterCue) {
      const match = re.exec(s);
      if (match) {
        const picked = pickWords(match[1], 4);
        if (picked.length) return picked.join(" ");
      }
    }

    // 3. Try the subject before "is/was not found / not mentioned / missing / absent"
    const beforeCue = /^([^.,;:!?()]{2,70}?)\s+(?:is|are|was|were|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|not\s+found|missing|absent|omitted)\b/i;
    const beforeMatch = beforeCue.exec(s);
    if (beforeMatch) {
      const picked = pickWords(beforeMatch[1], 4);
      if (picked.length) return picked.join(" ");
    }

    // 4. Fallback to the first 1-4 meaningful words anywhere in the sentence
    return pickWords(s, 4).join(" ");
  }

  function buildQuestion(sentence, words) {
    const quotedSentence = String(sentence || "").replace(/\s+/g, " ").trim();
    const target = String(words || "").trim();
    const topic = target ? ` for "${target}"` : "";
    const intro = quotedSentence ? `You said: "${quotedSentence}"\n\n` : "";
    return (
      `${intro}Please search the whole document again${topic} using at least three other wordings. ` +
      `Name the pages or sections you read. ` +
      `If you weren't given the whole document, say "cannot tell".`
    );
  }

  function buildSearchUrl(words) {
    const clean = String(words || "").trim();
    if (!clean) return OWN_URL;
    return `${OWN_URL}#words=${encodeURIComponent(clean)}`;
  }

  const api = {
    OWN_URL,
    SITES,
    DEFAULT_SETTINGS,
    siteForHost,
    splitSentences,
    isDenialSentence,
    findDenialSentence,
    guessWords,
    buildQuestion,
    buildSearchUrl,
  };

  root.HalfreadDetect = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
