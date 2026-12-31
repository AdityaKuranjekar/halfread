"""Pack extension/ into a deterministic docs/halfread-extension.zip."""

from __future__ import annotations

import argparse
import io
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "extension"
OUT_PATH = ROOT / "docs" / "halfread-extension.zip"
TOP_FOLDER = "halfread-extension"
FIXED_DATE = (2025, 1, 1, 0, 0, 0)

TEXT_SUFFIXES = {
    ".cjs",
    ".css",
    ".htm",
    ".html",
    ".js",
    ".json",
    ".mjs",
    ".svg",
    ".txt",
    ".xml",
    ".yaml",
    ".yml",
}


def iter_extension_files(src_dir: Path = SRC_DIR) -> list[tuple[str, Path]]:
    """Return sorted (posix_relpath, path) pairs from src_dir, skipping *.md."""
    items: list[tuple[str, Path]] = []
    for path in src_dir.rglob("*"):
        if not path.is_file():
            continue
        if path.suffix.lower() == ".md":
            continue
        rel = path.relative_to(src_dir).as_posix()
        items.append((rel, path))
    items.sort(key=lambda item: item[0])
    return items


def read_normalized_bytes(path: Path) -> bytes:
    """Read file bytes, normalising line endings of text files to LF."""
    data = path.read_bytes()
    if path.suffix.lower() in TEXT_SUFFIXES:
        data = data.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    return data


def build_zip_bytes(src_dir: Path = SRC_DIR) -> bytes:
    """Build deterministic ZIP_STORED archive bytes for src_dir."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED) as zf:
        for rel, path in iter_extension_files(src_dir):
            info = zipfile.ZipInfo(
                filename=f"{TOP_FOLDER}/{rel}",
                date_time=FIXED_DATE,
            )
            info.compress_type = zipfile.ZIP_STORED
            info.create_system = 3
            info.external_attr = 0o644 << 16
            zf.writestr(info, read_normalized_bytes(path))
    return buf.getvalue()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Pack extension/ into docs/halfread-extension.zip."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Exit 1 if docs/halfread-extension.zip is missing or stale.",
    )
    args = parser.parse_args(argv)

    expected = build_zip_bytes(SRC_DIR)

    if args.check:
        if not OUT_PATH.is_file() or OUT_PATH.read_bytes() != expected:
            print(f"{OUT_PATH} is stale; run scripts/pack_extension.py", file=sys.stderr)
            return 1
        return 0

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_bytes(expected)
    print(f"Wrote {OUT_PATH} ({len(expected)} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
