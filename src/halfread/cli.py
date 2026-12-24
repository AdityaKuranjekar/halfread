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
    p.add_argument("reader", help="file.py:function or module:function, called as function(text, request)")
    p.add_argument("--path", action="store_true", help="call function(file_path, request) instead")
    p.add_argument("--markdown", action="store_true", help="use # headings in the test document")
    p.add_argument("--json", action="store_true", help="print the results as JSON")
    args = p.parse_args(argv)

    reader = load(args.reader)
    if args.path:
        reader = from_path(reader, ".md" if args.markdown else ".txt")
    results = check(reader, markdown=args.markdown)
    silent = sum(r.verdict == SILENT for r in results)
    if args.json:
        print(json.dumps([asdict(r) for r in results], indent=2))
    else:
        for r in results:
            request = r.request + (" (long file)" if r.long_document else "")
            print(f"{LABEL[r.verdict]} {request:24} {r.detail}")
        print(f"\n{silent} of {len(results)} requests got wrong or partial text with no warning.")
    if not any(r.verdict == RIGHT for r in results):
        print("halfread: not one request got the right text, so this is not a pass. Is the function called as "
              "function(text, request)? Use --path if it takes a file path, --markdown if it needs # headings.",
              file=sys.stderr)
        return 2
    return 1 if silent else 0
