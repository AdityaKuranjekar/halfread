"""Search a whole document for words and related phrasings before saying something is not there."""
from __future__ import annotations

import functools
import importlib.resources
import json
import re
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

MAX_FILE_BYTES = 50 * 1024 * 1024
MAX_XML_BYTES = 80 * 1024 * 1024
MAX_PLACES = 100
QUOTE_AROUND = 80

PDF_INSTALL_HINT = (
    'PDF support needs pypdf. Install it with: '
    'pip install "halfread[pdf] @ git+https://github.com/AdityaKuranjekar/halfread"'
)

W_NS = {
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "http://purl.oclc.org/ooxml/wordprocessingml/main",
}
MC_NS = "http://schemas.openxmlformats.org/markup-compatibility/2006"

HEADING_MARKDOWN = re.compile(r"^\s*#{1,6}[ \t]+\S")
HEADING_NAMED = re.compile(
    r"^\s*(?:ARTICLE|Article|SECTION|Section|EXHIBIT|Exhibit|SCHEDULE|Schedule|"
    r"APPENDIX|Appendix|ANNEX|Annex|PART|Part)\b"
)
HEADING_NUMBERED = re.compile(r"^\s*\d{1,3}(?:\.\d{1,3})*[.)]?[ \t]+[A-Z]")


class SearchError(Exception):
    """The document could not be loaded or searched."""


@dataclass(frozen=True)
class LoadedDocument:
    path: Path
    kind: str  # "text", "docx", "pdf"
    text: str
    lines: tuple[str, ...]
    pages: tuple[str, ...] | None
    unreadable: tuple[str, ...]


@functools.lru_cache(maxsize=1)
def load_word_rows() -> tuple[tuple[str, ...], ...]:
    raw = importlib.resources.files("halfread").joinpath("words.json").read_text(encoding="utf-8")
    data = json.loads(raw)
    return tuple(tuple(row) for row in data)


def _phrase_pattern(phrase: str) -> re.Pattern[str]:
    parts = phrase.strip().split()
    body = r"\s+".join(re.escape(part) for part in parts)
    prefix = r"(?<!\w)" if re.match(r"\w", parts[0][0]) else ""
    suffix = r"(?!\w)" if re.match(r"\w", parts[-1][-1]) else ""
    return re.compile(prefix + body + suffix, re.IGNORECASE)


def expand_terms(words: str | Iterable[str]) -> tuple[list[str], list[str]]:
    """Return (given, added) terms using words.json whole-word row matching."""
    raw_list = [words] if isinstance(words, str) else list(words)
    given: list[str] = []
    seen: set[str] = set()
    for item in raw_list:
        cleaned = " ".join(str(item).split())
        if not cleaned:
            continue
        key = cleaned.casefold()
        if key not in seen:
            seen.add(key)
            given.append(cleaned)

    added: list[str] = []
    rows = load_word_rows()
    for query in given:
        for row in rows:
            if any(_phrase_pattern(term).search(query) for term in row):
                for term in row:
                    key = term.casefold()
                    if key not in seen:
                        seen.add(key)
                        added.append(term)
    return given, added


def _read_zip_member_bounded(zf: zipfile.ZipFile, name: str, limit: int) -> bytes:
    info = zf.getinfo(name)
    if info.flag_bits & 0x1:
        raise SearchError("This Word file is password-protected and cannot be read.")
    if info.file_size > limit:
        raise SearchError("This Word file is too large to read.")
    chunks: list[bytes] = []
    total = 0
    with zf.open(info, "r") as stream:
        while True:
            chunk = stream.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > limit:
                raise SearchError("This Word file is too large to read.")
            chunks.append(chunk)
    return b"".join(chunks)


def _split_tag(tag: str) -> tuple[str, str]:
    if tag.startswith("{") and "}" in tag:
        ns, _, local = tag[1:].partition("}")
        return ns, local
    return "", tag


def _extract_docx_text(xml_bytes: bytes) -> str:
    if b"<!ENTITY" in xml_bytes or b"<!DOCTYPE" in xml_bytes:
        raise SearchError("This Word file has unsupported XML declarations.")
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        raise SearchError("This Word file is damaged and cannot be read.") from None

    root_ns, _ = _split_tag(root.tag)
    if root_ns not in W_NS:
        raise SearchError("This is not a valid Word .docx file.")

    lines: list[str] = []

    def run_is_hidden(run_elem: ET.Element) -> bool:
        for child in run_elem:
            cns, clocal = _split_tag(child.tag)
            if cns in W_NS and clocal == "rPr":
                for prop in child:
                    pns, plocal = _split_tag(prop.tag)
                    if pns in W_NS and plocal == "vanish":
                        val = None
                        for attr_k, attr_v in prop.attrib.items():
                            _, alocal = _split_tag(attr_k)
                            if alocal == "val":
                                val = attr_v
                                break
                        if val not in ("0", "false", "off"):
                            return True
        return False

    def paragraph_text(p_elem: ET.Element) -> str:
        parts: list[str] = []

        def walk(node: ET.Element, in_tabs: bool = False) -> None:
            for child in node:
                cns, clocal = _split_tag(child.tag)
                if cns == MC_NS and clocal == "Fallback":
                    continue
                if cns in W_NS:
                    if clocal == "moveFrom":
                        continue
                    if clocal == "tabs":
                        walk(child, in_tabs=True)
                        continue
                    if clocal == "r":
                        if run_is_hidden(child):
                            continue
                        walk(child, in_tabs=in_tabs)
                        continue
                    if clocal == "t" and child.text:
                        parts.append(child.text)
                        continue
                    if clocal == "tab" and not in_tabs:
                        parts.append("\t")
                        continue
                    if clocal in ("br", "cr"):
                        parts.append("\n")
                        continue
                    if clocal == "noBreakHyphen":
                        parts.append("-")
                        continue
                walk(child, in_tabs=in_tabs)

        walk(p_elem)
        return "".join(parts)

    def walk_body(node: ET.Element) -> None:
        for child in node:
            cns, clocal = _split_tag(child.tag)
            if cns == MC_NS and clocal == "Fallback":
                continue
            if cns in W_NS:
                if clocal == "moveFrom":
                    continue
                if clocal == "p":
                    lines.append(paragraph_text(child))
                    continue
                if clocal == "tbl":
                    for row in child:
                        rns, rlocal = _split_tag(row.tag)
                        if rns in W_NS and rlocal == "tr":
                            cells: list[str] = []
                            for cell in row:
                                tcns, tclocal = _split_tag(cell.tag)
                                if tcns in W_NS and tclocal == "tc":
                                    cell_lines = [
                                        paragraph_text(p)
                                        for p in cell
                                        if _split_tag(p.tag)[0] in W_NS and _split_tag(p.tag)[1] == "p"
                                    ]
                                    cells.append(" ".join(x for x in cell_lines if x))
                            lines.append("\t".join(cells))
                    continue
            walk_body(child)

    body = None
    for child in root:
        cns, clocal = _split_tag(child.tag)
        if cns in W_NS and clocal == "body":
            body = child
            break
    if body is None:
        raise SearchError("This Word file is damaged and cannot be read.")
    walk_body(body)
    return "\n".join(lines)


def _load_docx(path: Path) -> LoadedDocument:
    size = path.stat().st_size
    if size > MAX_FILE_BYTES:
        raise SearchError("This Word file is too large to read.")
    try:
        zf = zipfile.ZipFile(path, "r")
    except zipfile.BadZipFile:
        raise SearchError("This is not a valid Word .docx file.") from None
    with zf:
        main = "word/document.xml"
        names = set(zf.namelist())
        if "_rels/.rels" in names:
            rels_bytes = _read_zip_member_bounded(zf, "_rels/.rels", 1024 * 1024)
            if b"<!ENTITY" not in rels_bytes and b"<!DOCTYPE" not in rels_bytes:
                try:
                    rels_root = ET.fromstring(rels_bytes)
                    for rel in rels_root:
                        if rel.attrib.get("Type", "").endswith("/officeDocument"):
                            target = rel.attrib.get("Target", "").lstrip("/")
                            if target in names:
                                main = target
                            break
                except ET.ParseError:
                    pass
        if main not in names:
            raise SearchError("This is not a valid Word .docx file.")
        xml_bytes = _read_zip_member_bounded(zf, main, MAX_XML_BYTES)
    text = _extract_docx_text(xml_bytes)
    lines = tuple(text.splitlines())
    unreadable = ("headers, footers, footnotes, comments and hidden text (not searched in Word files)",)
    if not text.strip():
        unreadable = ("document body (no readable text)", *unreadable)
    return LoadedDocument(path=path, kind="docx", text=text, lines=lines, pages=None, unreadable=unreadable)


def _load_pdf(path: Path) -> LoadedDocument:
    try:
        import pypdf  # type: ignore[import-not-found]
    except ImportError:
        raise SearchError(PDF_INSTALL_HINT) from None
    size = path.stat().st_size
    if size > MAX_FILE_BYTES:
        raise SearchError("This PDF file is too large to read.")
    try:
        reader = pypdf.PdfReader(str(path))
        pages: list[str] = []
        unreadable: list[str] = []
        for idx, page in enumerate(reader.pages, 1):
            page_text = page.extract_text() or ""
            pages.append(page_text)
            if not page_text.strip():
                unreadable.append(f"page {idx}")
    except Exception as error:
        raise SearchError(f"Could not read PDF: {error}") from None
    full_text = "\n".join(pages)
    lines = tuple(full_text.splitlines())
    return LoadedDocument(
        path=path,
        kind="pdf",
        text=full_text,
        lines=lines,
        pages=tuple(pages),
        unreadable=tuple(unreadable),
    )


def _load_text(path: Path) -> LoadedDocument:
    size = path.stat().st_size
    if size > MAX_FILE_BYTES:
        raise SearchError("This file is too large to read.")
    try:
        text = path.read_text(encoding="utf-8-sig")
    except UnicodeDecodeError:
        raise SearchError(f"{path.name} is not UTF-8 text.") from None
    except OSError as error:
        raise SearchError(f"Could not read {path.name}: {error.strerror or error}") from None
    lines = tuple(text.splitlines())
    unreadable = ("document body (no readable text)",) if not text.strip() else ()
    return LoadedDocument(path=path, kind="text", text=text, lines=lines, pages=None, unreadable=unreadable)


def load_document(file: str | Path) -> LoadedDocument:
    path = Path(file)
    if not path.is_file():
        raise SearchError(f"File not found: {path.name}")
    suffix = path.suffix.lower()
    if suffix == ".docx":
        return _load_docx(path)
    if suffix == ".pdf":
        return _load_pdf(path)
    if suffix == ".doc":
        raise SearchError("Old .doc files are not supported. Save it as .docx or .txt first.")
    return _load_text(path)


def _is_heading(line: str) -> bool:
    stripped = line.strip()
    if not stripped or len(stripped) > 100:
        return False
    if HEADING_MARKDOWN.match(stripped) or HEADING_NAMED.match(stripped) or HEADING_NUMBERED.match(stripped):
        return True
    if len(stripped) <= 60 and any(c.isalpha() for c in stripped) and stripped.isupper() and not stripped.endswith("."):
        return True
    return False


def _nearest_heading(lines: tuple[str, ...], line_index_zero: int) -> str | None:
    for i in range(min(line_index_zero, len(lines) - 1), -1, -1):
        if _is_heading(lines[i]):
            return lines[i].strip()[:100]
    return None


def _make_quote(text: str, start: int, end: int) -> str:
    left_cut = max(0, start - QUOTE_AROUND)
    right_cut = min(len(text), end + QUOTE_AROUND)
    before = " ".join(text[left_cut:start].split())
    matched = " ".join(text[start:end].split())
    after = " ".join(text[end:right_cut].split())
    if left_cut > 0 and " " in before:
        before = before.split(" ", 1)[1]
    if right_cut < len(text) and " " in after:
        after = after.rsplit(" ", 1)[0]
    lead = " " if before and text[start - 1 : start].isspace() else ""
    trail = " " if after and text[end : end + 1].isspace() else ""
    return f"{before}{lead}{matched}{trail}{after}".strip()


def _line_number_at(text: str, offset: int) -> int:
    return text.count("\n", 0, offset) + 1


def check(file: str | Path, words: str | Iterable[str]) -> dict:
    """Search a whole document for the given phrases and related phrasings."""
    given, added = expand_terms(words)
    if not given:
        raise SearchError("Give at least one word or phrase to search for.")

    doc = load_document(file)
    all_terms = given + added
    patterns = [(term, _phrase_pattern(term)) for term in all_terms]

    matches: list[tuple[int, int, dict]] = []
    counts_by_term: dict[str, int] = {}

    if doc.kind == "pdf" and doc.pages is not None:
        for page_num, page_text in enumerate(doc.pages, 1):
            page_lines = tuple(page_text.splitlines())
            for term, pattern in patterns:
                for m in pattern.finditer(page_text):
                    counts_by_term[term] = counts_by_term.get(term, 0) + 1
                    line_in_page = _line_number_at(page_text, m.start())
                    heading = _nearest_heading(page_lines, line_in_page - 1)
                    place: dict = {
                        "page": page_num,
                        "term": term,
                        "quote": _make_quote(page_text, m.start(), m.end()),
                    }
                    if heading:
                        place["heading"] = heading
                    matches.append((page_num, m.start(), place))
    else:
        for term, pattern in patterns:
            for m in pattern.finditer(doc.text):
                counts_by_term[term] = counts_by_term.get(term, 0) + 1
                line_num = _line_number_at(doc.text, m.start())
                heading = _nearest_heading(doc.lines, line_num - 1)
                place = {
                    "line": line_num,
                    "term": term,
                    "quote": _make_quote(doc.text, m.start(), m.end()),
                }
                if heading:
                    place["heading"] = heading
                matches.append((line_num, m.start(), place))

    matches.sort(key=lambda item: (item[0], item[1]))
    total_matches = len(matches)
    places = [item[2] for item in matches[:MAX_PLACES]]

    conclusion = (
        "Found: check these places"
        if total_matches > 0
        else "No match for these words. This does not prove it is absent"
    )

    return {
        "file": str(file),
        "searched_terms": {
            "given": given,
            "added": added,
        },
        "places": places,
        "counts": {
            "total_matches": total_matches,
            "places_shown": len(places),
            "by_term": counts_by_term,
        },
        "unreadable": list(doc.unreadable),
        "characters_searched": len(doc.text),
        "conclusion": conclusion,
    }


def read_lines(file: str | Path, start: int = 1, count: int = 50) -> str:
    """Return up to 200 lines of a document with a clear line-range header."""
    if not isinstance(start, int) or isinstance(start, bool) or start < 1:
        raise SearchError("start must be a positive integer (1 or more).")
    if not isinstance(count, int) or isinstance(count, bool) or count < 1 or count > 200:
        raise SearchError("count must be an integer from 1 to 200.")
    doc = load_document(file)
    total = len(doc.lines)
    if total == 0:
        return "lines 0 to 0 of 0"
    if start > total:
        raise SearchError(f"start line {start} is past the end of the file ({total} lines).")
    selected = doc.lines[start - 1 : start - 1 + count]
    end = start + len(selected) - 1
    body = "\n".join(f"{num}: {line}" for num, line in enumerate(selected, start))
    return f"lines {start} to {end} of {total}\n\n{body}"
