from __future__ import annotations

import argparse
import html
import importlib
import importlib.util
import inspect
import json
import os
import sys
import tempfile
from pathlib import Path

from .check import RIGHT, SILENT, check, resolve
from .mcp import McpFailure, McpReader, parse_args
from .own import Unclear, read_document
from .report import LABEL, render

STARTER = '''# Run this sample with halfread my_reader.py:read.
def sample(text, request):
    if request == "all":
        return text
    return "Section lookup is not available."


def read(text, request):
    # Replace the next line with a call to your reader. For example, import
    # get_section from your app above and return get_section(text, request).
    return sample(text, request)
'''


def summary(path, results):
    def cell(value):
        return html.escape(" ".join(value.split())).replace("|", "&#124;")

    with open(path, "a", encoding="utf-8") as stream:
        print("\n### halfread\n\n| Request | Result | Detail |\n| --- | --- | --- |", file=stream)
        for r in results:
            request = r.request + (" (long file)" if r.long_document else "")
            print(f"| {cell(request)} | {LABEL[r.verdict]} | {cell(r.detail)} |", file=stream)
        print(file=stream)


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
        raise SystemExit(f"halfread: {where} has no function {name!r}. Put the function name after the colon, "
                         "as in my_reader.py:read.")
    try:
        signature = inspect.signature(reader)
    except (TypeError, ValueError):
        return reader  # Some built-ins have no signature.
    try:
        signature.bind("", "")
    except TypeError:
        raise SystemExit(f"halfread: {name}{signature} cannot take two positional arguments. "
                         "Use def read(text, request) to call your function. This is not a pass.") from None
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
    p.add_argument("--init", action="store_true", help="create a working sample in my_reader.py")
    p.add_argument("--serve", action="store_true", help="run the stdio MCP server")
    p.add_argument("--root", metavar="FOLDER", help="with --serve: only read files inside this folder")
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
    p.add_argument("--report", metavar="FILE.html", help="write a self-contained HTML map of the lines returned")
    args = p.parse_args(argv)

    if args.serve:
        if args.init or args.reader or args.mcp or args.report:
            p.error("run --serve on its own")
        from .serve import serve
        return serve(args.root or ".")
    if args.root:
        p.error("--root goes with --serve")
    if args.init:
        if args.reader or args.mcp or args.report:
            p.error("run --init on its own")
        try:
            with open("my_reader.py", "x", encoding="utf-8") as stream:
                stream.write(STARTER)
        except FileExistsError:
            p.error("my_reader.py already exists. Choose another folder or rename the file first.")
        except OSError as error:
            p.error(f"cannot create my_reader.py: {error}")
        print("Created my_reader.py. Run halfread my_reader.py:read to try it.")
        return 0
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
        noun = "heading was" if skipped == 1 else "headings were"
        print(f"halfread: {certain} sections of {args.document} have a certain start and end. "
              f"Checking {len(document.answers) - 2} of them. {skipped} {noun} skipped.", file=sys.stderr)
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
        hints = set()

        def read(source, request):
            reply = resolve(reader(source, request))
            if inspect.isawaitable(reply):
                if inspect.iscoroutine(reply):
                    reply.close()
                hints.add("The async reader returned another awaitable. Use return await your_reader(text, request).")
                return None
            if reply is None:
                hints.add("The reader returned None. Return the reply from your function instead of printing it.")
            return reply

        results = check(from_path(read, suffix) if args.path else read, markdown=args.markdown, document=document)
        for hint in sorted(hints):
            print(f"halfread: {hint}", file=sys.stderr)
    silent = sum(r.verdict == SILENT for r in results)
    headline = f"{silent} of {len(results)} requests got wrong or partial text with no warning."
    if args.report:
        try:
            Path(args.report).write_text(render(headline, results, document, args.markdown), encoding="utf-8")
        except OSError as error:
            print(f"halfread: could not write {args.report}: {error}", file=sys.stderr)
            return 2
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        try:
            summary(path, results)
        except OSError as error:
            print(f"halfread: could not write the step summary: {error}", file=sys.stderr)
    if args.json:
        print(json.dumps([{k: v for k, v in vars(r).items() if k != "handed_lines"} for r in results], indent=2))
    else:
        for r in results:
            request = r.request + (" (long file)" if r.long_document else "")
            print(f"{LABEL[r.verdict]:7} {request:24} {r.detail}")
        print(f"\n{headline}")
        if silent:
            print("Run the reader with a SILENT request and compare its reply with the original text.")
            print("Return the full requested text or tell the caller what is missing or cut short.")
    if not any(r.verdict == RIGHT for r in results):
        if mcp:
            first = f" The first error was: {mcp.errors[0][:300]}" if mcp.errors else ""
            print("halfread: not one request got the right text, so this is not a pass. Check the tool name and "
                  "the --arg values, and add --markdown if the tool needs # headings." + first, file=sys.stderr)
            return 2
        raised = sorted({r.detail[10:] for r in results if r.detail.startswith("it raised ")})
        if all(r.detail.startswith("it raised ") for r in results):
            print(f"halfread: every call raised an error ({', '.join(raised)}). "
                  "Call the reader directly with a sample document and 'all' to see the traceback. "
                  "For an async reader, await the call.", file=sys.stderr)
        print("halfread: not one request got the right text, so this is not a pass. Is the function called as "
              "function(text, request)? Use --path if it takes a file path, --markdown if it needs # headings.",
              file=sys.stderr)
        return 2
    return 1 if silent else 0
