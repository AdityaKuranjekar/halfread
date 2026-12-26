from __future__ import annotations

import argparse
import importlib
import importlib.util
import json
import sys
import tempfile
from dataclasses import asdict
from pathlib import Path

from .check import RIGHT, SILENT, check
from .mcp import McpFailure, McpReader, parse_args
from .own import Unclear, read_document

LABEL = {"right": "ok     ", "told": "told   ", "silent": "SILENT "}


def load(target: str):
    """'my_reader.py:read' or 'package.module:read'"""
    where, _, name = target.rpartition(":")
    if not where or not name:
        raise SystemExit(f"halfread: write the reader as file.py:function or module:function, not {target!r}")
    if where.endswith(".py"):
        path = Path(where).resolve()
        if not path.is_file():
            raise SystemExit(f"halfread: no file {where}")
        sys.path.insert(0, str(path.parent))
        spec = importlib.util.spec_from_file_location(path.stem, path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[path.stem] = module
        spec.loader.exec_module(module)
    else:
        sys.path.insert(0, "")
        module = importlib.import_module(where)
    reader = getattr(module, name, None)
    if not callable(reader):
        raise SystemExit(f"halfread: {where} has no function {name!r}")
    return reader


def from_path(reader, suffix: str):
    """For readers that take a file path instead of the text."""
    def read(text: str, request: str):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, "contract" + suffix)
            path.write_text(text, encoding="utf-8")
            return reader(str(path), request)
    return read


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="halfread", description="Ask your document reader for known sections. "
                                "Fails when it hands back the wrong text, or only part of it, without saying so.")
    p.add_argument("reader", nargs="?", help="file.py:function or module:function, called as function(text, request)")
    p.add_argument("--mcp", metavar="COMMAND", help="ask a stdio MCP server instead, started with this command")
    p.add_argument("--tool", help="with --mcp: the tool to call")
    p.add_argument("--arg", action="append", default=[], metavar="NAME=VALUE",
                   help="with --mcp: one argument of the tool (NAME:=JSON for a number, list...), "
                        "using {file}, {dir} and {request}")
    p.add_argument("--timeout", type=float, default=60, help="with --mcp: seconds to wait for each answer")
    p.add_argument("--path", action="store_true", help="call function(file_path, request) instead")
    p.add_argument("--markdown", action="store_true", help="use # headings in the test document")
    p.add_argument("--document", metavar="FILE",
                   help="ask about sections of your own UTF-8 .txt or .md file, not the built-in contract")
    p.add_argument("--json", action="store_true", help="print the results as JSON")
    args = p.parse_args(argv)

    if bool(args.reader) == bool(args.mcp):
        p.error("give either a reader function or --mcp")
    for stream in (sys.stdout, sys.stderr):  # a console that cannot show a character must not end with 1
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    suffix = ".md" if args.markdown else ".txt"
    document = mcp = None
    if args.document:
        try:
            document, certain, skipped = read_document(args.document)
        except Unclear as reason:
            print(f"halfread: {reason}", file=sys.stderr)
            return 2
        if args.document.lower().endswith((".md", ".markdown")):
            suffix = ".md"
        print(f"halfread: {certain} sections of {args.document} have a certain start and end, asking for "
              f"{len(document.answers) - 2} of them; {skipped} headings were skipped.", file=sys.stderr)
    if args.mcp:
        if not args.tool or args.path:
            p.error("--mcp needs --tool, and does not use --path")
        if not any("{request}" in value for value in args.arg):
            print("halfread: no --arg holds {request}, so the tool gets the same call for every section.", file=sys.stderr)
        try:
            with McpReader(args.mcp, args.tool, parse_args(args.arg), suffix, args.timeout) as mcp:
                results = check(mcp, markdown=args.markdown, document=document)
        except McpFailure as error:
            print(f"halfread: {error}", file=sys.stderr)
            return 2
    else:
        if args.tool or args.arg:
            p.error("--tool and --arg go with --mcp")
        try:
            reader = load(args.reader)
        except (Exception, SystemExit) as error:  # 1 means a silent wrong answer, so do not exit with it here
            reason = error if isinstance(error, SystemExit) else f"halfread: {args.reader} did not load: {type(error).__name__}: {error}"
            print(reason, file=sys.stderr)
            return 2
        if args.path:
            reader = from_path(reader, suffix)
        results = check(reader, markdown=args.markdown, document=document)
    silent = sum(r.verdict == SILENT for r in results)
    if args.json:
        print(json.dumps([asdict(r) for r in results], indent=2))
    else:
        for r in results:
            request = r.request + (" (long file)" if r.long_document else "")
            print(f"{LABEL[r.verdict]} {request:24} {r.detail}")
        print(f"\n{silent} of {len(results)} requests got wrong or partial text with no warning.")
    if not any(r.verdict == RIGHT for r in results):
        if mcp:
            first = f" The first error was: {mcp.errors[0][:300]}" if mcp.errors else ""
            print("halfread: not one request got the right text, so this is not a pass. Check the tool name and "
                  "the --arg values, and add --markdown if the tool needs # headings." + first, file=sys.stderr)
            return 2
        raised = sorted({r.detail[10:] for r in results if r.detail.startswith("it raised ")})
        if all(r.detail.startswith("it raised ") for r in results):
            print(f"halfread: every call raised an error ({', '.join(raised)}).", file=sys.stderr)
        print("halfread: not one request got the right text, so this is not a pass. Is the function called as "
              "function(text, request)? Use --path if it takes a file path, --markdown if it needs # headings.",
              file=sys.stderr)
        return 2
    return 1 if silent else 0
