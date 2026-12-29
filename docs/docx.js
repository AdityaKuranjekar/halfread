// Plain text to a Word file and back, with no library. A .docx is a zip of XML files.
// Reading keeps the body text only: headers, footers, footnotes, comments and automatic list numbers are left out.

export const LIMITS = { file: 50 * 1024 * 1024, xml: 80 * 1024 * 1024 };

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const W_STRICT = "http://purl.oclc.org/ooxml/wordprocessingml/main";
const DOC_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// every file is stored uncompressed
function zip(files) {
  const encoder = new TextEncoder();
  const parts = [], directory = [];
  let offset = 0;
  for (const [name, content] of files) {
    const path = encoder.encode(name), data = encoder.encode(content), crc = crc32(data);
    const header = (size, signature, at) => {
      const bytes = new Uint8Array(size + path.length);
      const view = new DataView(bytes.buffer);
      view.setUint32(0, signature, true);
      view.setUint16(at - 6, 20, true); // version needed
      view.setUint16(at, 0, true); // time
      view.setUint16(at + 2, 0x21, true); // date: 1 January 1980
      view.setUint32(at + 4, crc, true);
      view.setUint32(at + 8, data.length, true);
      view.setUint32(at + 12, data.length, true);
      view.setUint16(at + 16, path.length, true);
      bytes.set(path, size);
      return { bytes, view };
    };
    const local = header(30, 0x04034b50, 10);
    const central = header(46, 0x02014b50, 12);
    central.view.setUint16(4, 20, true); // version made by
    central.view.setUint32(42, offset, true);
    parts.push(local.bytes, data);
    directory.push(central.bytes);
    offset += local.bytes.length + data.length;
  }
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, files.length, true);
  view.setUint16(10, files.length, true);
  view.setUint32(12, directory.reduce((n, d) => n + d.length, 0), true);
  view.setUint32(16, offset, true);
  const all = [...parts, ...directory, end];
  const out = new Uint8Array(all.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of all) { out.set(part, at); at += part.length; }
  return out;
}

const FORBIDDEN = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One paragraph per line; "ARTICLE N. ..." lines are headings. */
export function toDocx(text) {
  const body = String(text).replace(FORBIDDEN, "").split(/\r\n|\r|\n/).map((line) => {
    const style = /^ARTICLE \d+\./.test(line) ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : "";
    const run = line.split("\t").map((s) => (s ? `<w:t xml:space="preserve">${escape(s)}</w:t>` : "")).join("<w:tab/>");
    return `<w:p>${style}${run ? `<w:r>${run}</w:r>` : ""}</w:p>`;
  }).join("");
  const rel = (type, target) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`;
  return zip([
    ["[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${DOC_TYPE}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${DOC_TYPE}.styles+xml"/></Types>`],
    ["_rels/.rels", rel("officeDocument", "word/document.xml")],
    ["word/_rels/document.xml.rels", rel("styles", "styles.xml")],
    ["word/styles.xml", `${HEAD}<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style></w:styles>`],
    ["word/document.xml", `${HEAD}<w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`],
  ]);
}

const NOT_DOCX = "This is not a Word .docx file.";
const DAMAGED = "This Word file is damaged and cannot be read. Open it in Word, save it again and retry.";
const TOO_BIG = "This Word file is too large to read here.";
const LOCKED = "This file is password-protected, or is an old .doc file. Remove the password or save it as .docx.";

function entries(bytes, view) {
  let end = bytes.length - 22;
  const stop = Math.max(0, end - 0xffff);
  while (end >= stop && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop) throw new Error(DAMAGED);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error(TOO_BIG);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error(DAMAGED);
    const length = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length));
    out.set(name, {
      flags: view.getUint16(at + 8, true), method: view.getUint16(at + 10, true), crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), offset: view.getUint32(at + 42, true),
    });
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return out;
}

// The size the zip claims can be a lie, so the bytes are counted as they come out
async function inflate(packed, limit) {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new Error(DAMAGED); });
    if (done) break;
    size += value.length;
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new Error(TOO_BIG);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
  return out;
}

async function part(bytes, view, entry) {
  if (entry.flags & 1) throw new Error(LOCKED);
  if (entry.size > LIMITS.xml) throw new Error(TOO_BIG);
  const at = entry.offset;
  if (view.getUint32(at, true) !== 0x04034b50) throw new Error(DAMAGED);
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  if (start + entry.packed > bytes.length) throw new Error(DAMAGED);
  const packed = bytes.subarray(start, start + entry.packed);
  if (entry.method !== 0 && entry.method !== 8) throw new Error(DAMAGED);
  const data = entry.method === 8 ? await inflate(packed, LIMITS.xml) : packed;
  if (data.length !== entry.size || crc32(data) !== entry.crc) throw new Error(DAMAGED);
  const utf16 = data[0] === 0xff && data[1] === 0xfe ? "utf-16le" : data[0] === 0xfe && data[1] === 0xff ? "utf-16be" : null;
  return new TextDecoder(utf16 ?? "utf-8").decode(data);
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => {
  if (e[0] !== "#") return NAMED[e] ?? all;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : all;
});

// comments, CDATA, declarations, tags (a ">" may stand inside quotes), then text
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([^\s/>]+)((?:[^>"'/]|"[^"]*"|'[^']*'|\/(?!>))*)(\/?)>|([^<]+)/g;

function read(xml) {
  const ns = new RegExp(`xmlns(?::([\\w.-]+))?=["'](?:${W}|${W_STRICT})["']`).exec(xml);
  if (!ns) throw new Error(NOT_DOCX);
  const prefix = ns[1] ? `${ns[1]}:` : "";
  const lines = [];
  const tables = []; // the open tables, each { cells, cell }
  const paragraphs = []; // a text box puts a paragraph inside a paragraph
  const runs = []; // the open runs, each { paragraph, length }: a hidden run is cut out again when it is found to be hidden
  let skip = 0, tabStops = 0, inText = false, closed = false;
  // inside a table a line belongs to the current cell
  const emit = (line) => (tables.length ? tables.at(-1).cell.push(line) : lines.push(line));
  const add = (s) => { if (!skip && paragraphs.length) paragraphs[paragraphs.length - 1] += s; };
  for (const [, cdata, close, tag, attributes, empty, chars] of xml.matchAll(TOKEN)) {
    if (chars !== undefined || cdata !== undefined) {
      if (inText) add(cdata ?? unescape(chars));
      continue;
    }
    if (!tag) continue;
    if (tag === "mc:Fallback") { if (!empty) skip += close ? -1 : 1; continue; } // a second copy of a text box
    if (!tag.startsWith(prefix)) continue;
    const name = tag.slice(prefix.length);
    if (name === "moveFrom") { if (!empty) skip += close ? -1 : 1; }
    else if (name === "tabs") { if (!empty) tabStops += close ? -1 : 1; }
    else if (name === "t") inText = !close && !empty;
    else if (name === "r") {
      if (close) {
        const run = runs.pop();
        if (run?.hidden && paragraphs.length === run.paragraph) paragraphs[run.paragraph - 1] = paragraphs[run.paragraph - 1].slice(0, run.length);
      } else if (!empty) runs.push({ paragraph: paragraphs.length, length: paragraphs.at(-1)?.length ?? 0 });
    } else if (name === "vanish" && !close) {
      if (runs.length && !/val=["'](?:0|false|off)["']/.test(attributes)) runs.at(-1).hidden = true;
    } else if (close) {
      const table = tables.at(-1);
      if (name === "p") {
        const line = paragraphs.pop() ?? "";
        if (!skip) emit(line);
      } else if (name === "tc" && table) table.cells.push(table.cell.splice(0).filter(Boolean).join(" "));
      else if (name === "tr" && table) {
        const row = table.cells.splice(0).join("\t");
        tables.pop();
        if (!skip) emit(row);
        tables.push(table);
      } else if (name === "tbl") tables.pop();
      else if (name === "body") closed = true;
    } else if (name === "p") { if (!empty) paragraphs.push(""); else if (!skip) emit(""); }
    else if (name === "tbl" && !empty) tables.push({ cells: [], cell: [] });
    else if (name === "tab" && !tabStops) add("\t");
    else if (name === "br" || name === "cr") add("\n");
    else if (name === "noBreakHyphen") add("-");
    else if (name === "body" && empty) closed = true;
  }
  if (!closed) throw new Error(DAMAGED);
  return lines.join("\n");
}

/** The body text of a .docx: paragraphs as lines, table rows as lines with tabs between cells. */
export async function fromDocx(arrayBuffer) {
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  if (bytes.length > LIMITS.file) throw new Error(TOO_BIG);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) throw new Error(LOCKED);
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error(NOT_DOCX);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const files = entries(bytes, view);
    let main = "word/document.xml";
    if (files.has("_rels/.rels")) {
      const rels = await part(bytes, view, files.get("_rels/.rels"));
      const found = [...rels.matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].find((m) => /\/officeDocument["']/.test(m[0]));
      const target = found && /Target=["']\/?([^"']+)["']/.exec(found[0])?.[1];
      if (target) main = target;
    }
    if (!files.has(main)) throw new Error(NOT_DOCX);
    return read(await part(bytes, view, files.get(main)));
  } catch (error) {
    // reading past the end of a cut-off file
    if (error instanceof RangeError) throw new Error(DAMAGED);
    throw error;
  }
}
