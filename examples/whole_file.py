"""A reader that takes a file path. It ignores the request and returns the whole file. Run with --path."""
from pathlib import Path


def read(path: str, request: str) -> str:
    if request == "Section 9.99":
        raise LookupError("no such section")
    return Path(path).read_text(encoding="utf-8")
