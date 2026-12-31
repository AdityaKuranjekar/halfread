import json
import os
import subprocess
import sys
import tempfile
import types
import unittest
import zipfile
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from halfread import search  # noqa: E402
from halfread.search import SearchError, check, read_lines  # noqa: E402

KENYA_LINE = (
    "In Kenya, and nowhere else, the Customer must not buy the same services "
    "from anyone but the Supplier."
)


def make_docx(path: Path, paragraphs: list[str]) -> None:
    ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    body = "".join(
        f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>" for text in paragraphs
    )
    xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{ns}"><w:body>{body}</w:body></w:document>'
    )
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("word/document.xml", xml)


class SearchTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = Path(self._tmp.name)

    def test_kenya_contract_line_found_from_exclusive(self):
        contract = self.dir / "contract.txt"
        contract.write_text(
            "ARTICLE IV TERRITORY\n"
            "4.1 Scope\n"
            f"{KENYA_LINE}\n",
            encoding="utf-8",
        )
        result = check(contract, ["exclusive"])
        self.assertEqual(result["conclusion"], "Found: check these places")
        self.assertIn("exclusive", result["searched_terms"]["given"])
        self.assertIn("nowhere else", result["searched_terms"]["added"])
        self.assertIn("anyone but", result["searched_terms"]["added"])
        terms_found = {p["term"] for p in result["places"]}
        self.assertIn("nowhere else", terms_found)
        self.assertIn("anyone but", terms_found)
        self.assertTrue(all(p["line"] == 3 for p in result["places"]))
        self.assertTrue(all("Kenya" in p["quote"] for p in result["places"]))
        self.assertEqual(result["places"][0]["heading"], "4.1 Scope")
        self.assertGreater(result["characters_searched"], 0)
        self.assertEqual(result["unreadable"], [])

    def test_whole_word_case_and_whitespace(self):
        doc = self.dir / "notes.md"
        doc.write_text(
            "# Notes\n"
            "Console output is not an exclusivity term.\n"
            "Buy from ANYONE\n   BUT the vendor.\n",
            encoding="utf-8",
        )
        result = check(doc, ["sole"])
        terms_found = {p["term"] for p in result["places"]}
        self.assertNotIn("sole", terms_found)  # must not match "Console"
        self.assertIn("exclusivity", terms_found)
        self.assertIn("anyone but", terms_found)

    def test_no_match_never_claims_absent(self):
        doc = self.dir / "plain.txt"
        doc.write_text("Hello world.\nNothing special here.\n", encoding="utf-8")
        result = check(doc, ["unicorn"])
        self.assertEqual(result["counts"]["total_matches"], 0)
        self.assertEqual(
            result["conclusion"],
            "No match for these words. This does not prove it is absent",
        )
        self.assertNotIn("it is absent", result["conclusion"].lower().replace("does not prove it is absent", ""))

    def test_docx_loading_and_size_limit(self):
        docx = self.dir / "agreement.docx"
        make_docx(docx, ["ARTICLE 1 TERRITORY", KENYA_LINE])
        result = check(docx, ["exclusive"])
        self.assertEqual(result["conclusion"], "Found: check these places")
        self.assertTrue(any(p["term"] == "nowhere else" for p in result["places"]))

        big = self.dir / "bomb.docx"
        make_docx(big, ["A" * 5000])
        with mock.patch.object(search, "MAX_XML_BYTES", 1024):
            with self.assertRaises(SearchError) as ctx:
                check(big, ["A"])
            self.assertIn("too large", str(ctx.exception).lower())

    def test_pdf_missing_pypdf_error_message(self):
        pdf = self.dir / "sample.pdf"
        pdf.write_bytes(b"%PDF-1.4\n")
        with mock.patch.dict(sys.modules, {"pypdf": None}):
            with self.assertRaises(SearchError) as ctx:
                check(pdf, ["exclusive"])
            self.assertIn(
                'pip install "halfread[pdf] @ git+https://github.com/AdityaKuranjekar/halfread"',
                str(ctx.exception),
            )

    def test_pdf_with_mocked_pypdf_reports_pages_and_unreadable(self):
        pdf = self.dir / "sample.pdf"
        pdf.write_bytes(b"%PDF-1.4\n")

        class FakePage:
            def __init__(self, text):
                self._text = text

            def extract_text(self):
                return self._text

        class FakeReader:
            def __init__(self, _path):
                self.pages = [FakePage("Intro page"), FakePage("   "), FakePage(KENYA_LINE)]

        fake_mod = types.SimpleNamespace(PdfReader=FakeReader)
        with mock.patch.dict(sys.modules, {"pypdf": fake_mod}):
            result = check(pdf, ["exclusive"])
        self.assertEqual(result["conclusion"], "Found: check these places")
        self.assertEqual(result["unreadable"], ["page 2"])
        self.assertTrue(all(p["page"] == 3 for p in result["places"]))

    def test_read_lines_header_and_cap(self):
        doc = self.dir / "lines.txt"
        doc.write_text("\n".join(f"line {i}" for i in range(1, 251)), encoding="utf-8")
        out = read_lines(doc, start=10, count=5)
        self.assertTrue(out.startswith("lines 10 to 14 of 250\n"))
        self.assertIn("10: line 10", out)
        self.assertIn("14: line 14", out)
        with self.assertRaises(SearchError):
            read_lines(doc, start=1, count=201)


class ServeSubprocessTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.base = Path(self._tmp.name)
        self.root = self.base / "root"
        self.root.mkdir()
        self.outside = self.base / "secret.txt"
        self.outside.write_text("Top secret outside root.\n", encoding="utf-8")
        self.contract = self.root / "contract.txt"
        self.contract.write_text(f"SECTION 1\n{KENYA_LINE}\nEnd.\n", encoding="utf-8")

    def _start_server(self):
        env = {**os.environ, "PYTHONPATH": str(ROOT / "src")}
        proc = subprocess.Popen(
            [sys.executable, "-m", "halfread", "--serve", "--root", str(self.root)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            env=env,
        )
        self.addCleanup(self._stop_server, proc)
        return proc

    def _stop_server(self, proc):
        try:
            if proc.stdin and not proc.stdin.closed:
                proc.stdin.close()
        except OSError:
            pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        for s in (proc.stdout, proc.stderr):
            if s:
                s.close()

    def _rpc(self, proc, payload: str | dict) -> dict:
        line = payload if isinstance(payload, str) else json.dumps(payload)
        proc.stdin.write(line + "\n")
        proc.stdin.flush()
        raw = proc.stdout.readline()
        if not raw:  # only then: reading stderr of a running server would wait for ever
            self.fail(f"server closed stdout unexpectedly; stderr={proc.stderr.read()}")
        return json.loads(raw)

    def test_full_handshake_tools_bad_json_and_path_escape(self):
        proc = self._start_server()

        # 1. initialize echoes supported version
        init = self._rpc(
            proc,
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "test"}},
            },
        )
        self.assertEqual(init["id"], 1)
        self.assertEqual(init["result"]["protocolVersion"], "2025-11-25")

        # 2. notification produces no output
        proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
        proc.stdin.flush()

        # 3. ping
        pong = self._rpc(proc, {"jsonrpc": "2.0", "id": 2, "method": "ping"})
        self.assertEqual(pong, {"jsonrpc": "2.0", "id": 2, "result": {}})

        # 4. tools/list
        listed = self._rpc(proc, {"jsonrpc": "2.0", "id": 3, "method": "tools/list"})
        names = [t["name"] for t in listed["result"]["tools"]]
        self.assertEqual(names, ["check_not_found", "read_lines"])

        # 5. bad JSON returns parse error and server stays alive
        bad = self._rpc(proc, "{not valid json")
        self.assertEqual(bad["error"]["code"], -32700)

        # 6. check_not_found finds Kenya line from "exclusive"
        found = self._rpc(
            proc,
            {
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {
                    "name": "check_not_found",
                    "arguments": {"file": "contract.txt", "words": ["exclusive"]},
                },
            },
        )
        self.assertFalse(found["result"]["isError"])
        data = json.loads(found["result"]["content"][0]["text"])
        self.assertEqual(data["conclusion"], "Found: check these places")
        self.assertTrue(any(p["term"] == "nowhere else" for p in data["places"]))

        # 7. read_lines returns "lines a to b of n"
        lines_resp = self._rpc(
            proc,
            {
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {
                    "name": "read_lines",
                    "arguments": {"file": "contract.txt", "start": 1, "count": 2},
                },
            },
        )
        self.assertFalse(lines_resp["result"]["isError"])
        self.assertIn("lines 1 to 2 of 3", lines_resp["result"]["content"][0]["text"])

        # 8. path escape via .. and absolute path refused
        for bad_path in ("../secret.txt", str(self.outside)):
            esc = self._rpc(
                proc,
                {
                    "jsonrpc": "2.0",
                    "id": 6,
                    "method": "tools/call",
                    "params": {
                        "name": "read_lines",
                        "arguments": {"file": bad_path, "start": 1, "count": 10},
                    },
                },
            )
            self.assertTrue(esc["result"]["isError"], bad_path)
            self.assertIn("root", esc["result"]["content"][0]["text"].lower())

        # 9. symlink escape refused (if OS allows creating symlinks)
        link = self.root / "link.txt"
        try:
            link.symlink_to(self.outside)
        except OSError:
            pass
        else:
            esc = self._rpc(
                proc,
                {
                    "jsonrpc": "2.0",
                    "id": 7,
                    "method": "tools/call",
                    "params": {
                        "name": "check_not_found",
                        "arguments": {"file": "link.txt", "words": ["secret"]},
                    },
                },
            )
            self.assertTrue(esc["result"]["isError"])
            self.assertIn("root", esc["result"]["content"][0]["text"].lower())

        proc.stdin.close()
        self.assertEqual(proc.wait(timeout=5), 0)

    def test_existing_halfread_mcp_route_does_not_crash(self):
        env = {**os.environ, "PYTHONPATH": str(ROOT / "src")}
        cmd = f'"{sys.executable}" -m halfread --serve --root "{{dir}}"'
        run = subprocess.run(
            [
                sys.executable,
                "-m",
                "halfread",
                "--mcp",
                cmd,
                "--tool",
                "read_lines",
                "--arg",
                "file={file}",
                "--arg",
                "start:=1",
                "--arg",
                "count:=200",
                "--timeout",
                "15",
            ],
            cwd=ROOT,
            capture_output=True,
            text=True,
            env=env,
            timeout=45,
        )
        # 0, 1, or 2 are normal CLI exits; no traceback or crash
        self.assertIn(run.returncode, (0, 1, 2), run.stderr)
        self.assertNotIn("Traceback", run.stderr)


if __name__ == "__main__":
    unittest.main()
