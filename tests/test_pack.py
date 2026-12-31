"""Tests for scripts/pack_extension.py and docs/halfread-extension.zip."""

from __future__ import annotations

import subprocess
import sys
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "pack_extension.py"
ZIP_PATH = ROOT / "docs" / "halfread-extension.zip"
EXT_DIR = ROOT / "extension"

sys.path.insert(0, str(ROOT / "scripts"))
import pack_extension  # noqa: E402


class TestPackExtension(unittest.TestCase):
    def test_zip_matches_extension_folder(self) -> None:
        self.assertTrue(ZIP_PATH.is_file(), f"Missing {ZIP_PATH}")
        expected = pack_extension.build_zip_bytes(EXT_DIR)
        self.assertEqual(ZIP_PATH.read_bytes(), expected)
        # Rebuilding again yields identical bytes (deterministic).
        self.assertEqual(pack_extension.build_zip_bytes(EXT_DIR), expected)

    def test_check_flag_succeeds(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(SCRIPT), "--check"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_manifest_in_top_folder(self) -> None:
        with zipfile.ZipFile(ZIP_PATH, "r") as zf:
            names = zf.namelist()
            self.assertIn("halfread-extension/manifest.json", names)
            for name in names:
                self.assertTrue(
                    name.startswith("halfread-extension/"),
                    f"Entry outside top folder: {name}",
                )
            for info in zf.infolist():
                self.assertEqual(info.compress_type, zipfile.ZIP_STORED)

    def test_no_markdown_files_inside(self) -> None:
        with zipfile.ZipFile(ZIP_PATH, "r") as zf:
            md_files = [n for n in zf.namelist() if n.lower().endswith(".md")]
            self.assertEqual(md_files, [])


if __name__ == "__main__":
    unittest.main()
