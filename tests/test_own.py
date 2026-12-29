"""--document: your own file. A correct reader must get no SILENT, and an unclear file no verdict."""
import asyncio
import contextlib
import io
import re
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from halfread import check  # noqa: E402
from halfread.cli import main  # noqa: E402
from halfread.own import Unclear, questions  # noqa: E402

FAKE = Path(__file__).with_name("fake_mcp.py")

BODY = "The parties agree that the {} duty runs for the whole term and binds every successor of either side."
TITLES = ["Term", "Fees", "Audit", "Notices", "Liability", "Insurance"]


def contract(heading="{n}. {title}.", titles=TITLES, start="SUPPLY AGREEMENT\n\nThis is made between two firms.\n"):
    parts = [f"{heading.format(n=n, title=t)}\n{BODY.format(t.lower())}\n" for n, t in enumerate(titles, 1)]
    return start + "\n" + "\n".join(parts) + "\nSigned by both on the date above.\n"


def whole(text, request):
    if request.endswith("999"):
        raise LookupError(request)
    return text


def half(text, request):
    return text[:len(text) // 2]


def asked(text):
    return list(questions(text)[0].answers)


def silent(reader, text):
    return [r.request for r in check(reader, document=questions(text)[0]) if r.verdict == "silent"]


class Questions(unittest.TestCase):
    def assert_judges(self, text):
        self.assertEqual(silent(whole, text), [])
        self.assertIn("all", silent(half, text))

    def test_numbered_headings_of_several_styles(self):
        for heading in ("{n}. {title}.", "{n}) {title}", "Section {n}. {title}", "SECTION {n} {title}",
                        "{n}.0 {title}", "7.{n} {title}", "ARTICLE {n} - {title}", "## {title}", "# {n}. {title}"):
            text = contract(heading)
            with self.subTest(heading):
                self.assertGreaterEqual(len(asked(text)), 6, asked(text))
                self.assert_judges(text)

    def test_exact_text_of_a_section(self):
        document = questions(contract())[0]
        self.assertEqual(document.answers["Section 2"], ("2. Fees.", BODY.format("fees")))
        self.assertNotIn("Section 6", document.answers)  # nothing says where the last one ends
        self.assertEqual(list(document.answers)[-1], "Section 999")

        def lookup(text, request):
            number = request.split()[-1]
            found = re.search(rf"(?ms)^{number}\. .*?(?=^\d+\. |\Z)", text)
            if not found:
                return f"Section {number} not found."
            return text if request == "all" else found[0]
        self.assertEqual([r.verdict for r in check(lambda t, r: t if r == "all" else lookup(t, r), document=document)
                          if r.verdict == "silent"], [])

    def test_a_table_of_contents_is_not_a_section(self):
        toc = "".join(f"{n}. {t}\n" for n, t in enumerate(TITLES, 1))
        for contents in (toc, toc.replace("\n", "\n\n"), toc.replace("\n", " ........ 4\n"),
                         "".join(f"{n}. {t}\n{n + 3}\n\n" for n, t in enumerate(TITLES, 1))):
            text = contract(start=f"TABLE OF CONTENTS\n\n{contents}\nRECITALS\n\nTwo firms make this.\n")
            with self.subTest(contents):
                document = questions(text)[0]
                self.assertEqual(document.answers["Section 2"], ("2. Fees.", BODY.format("fees")))
                self.assert_judges(text)

    def test_a_repeated_number_is_skipped(self):
        text = contract() + "\nAPPENDIX\n\n2. Prices.\n" + BODY.format("price") + "\n"
        found = asked(text)
        self.assertNotIn("Section 2", found)
        self.assertIn("Section 3", found)
        self.assert_judges(text)

    def test_a_section_with_an_unnumbered_part_after_it_is_skipped(self):
        for title in ("EXHIBIT B", "Schedule 1 to this agreement", "GENERAL TERMS"):
            text = contract().replace("3. Audit.", f"{title}\n\n3. Audit.")
            with self.subTest(title):
                self.assertNotIn("Section 2", asked(text))

    def test_a_sentence_that_wrapped_is_not_a_heading(self):
        text = contract().replace("binds every successor", "binds, as set out in\nSection 5. The same binds every successor", 1)
        document = questions(text)[0]
        self.assertIn("Section 5", document.answers)
        self.assertEqual(len(document.answers["Section 1"]), 3)

    def test_page_numbers_are_not_headings(self):
        text = contract().replace("\n\n", "\n\n{}.\n\n").format(*range(20, 40))
        self.assertEqual(questions(text)[0].answers["Section 2"][0], "2. Fees.")

    def test_crlf_bom_and_typed_marks(self):
        text = contract(heading="Section {n} \u2014 {title}").replace("The parties", "The \u201cparties\u201d")
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, "c.txt")
            path.write_bytes(text.replace("\n", "\r\n").encode("utf-8-sig"))
            from halfread.own import read_document
            document = read_document(path)[0]
        self.assertNotIn("\r", document.text)
        self.assertNotIn("\ufeff", document.text)
        plain = lambda t, r: whole(t, r).replace("\u2014", "-").replace("\u201c", '"').replace("\u201d", '"')
        self.assertEqual([r.verdict for r in check(plain, document=document) if r.verdict == "silent"], [])

    def test_all_capitals(self):
        self.assert_judges(contract().upper())

    def test_words_of_the_document_are_not_a_warning(self):
        text = contract(titles=["Errors", "Invalid Claims", "Remaining Fees", "Not Found", "Truncated", "Unknown"])
        self.assert_judges(text)
        self.assertEqual(len(silent(half, text)), len([1 for r in check(half, document=questions(text)[0])
                                                       if r.verdict != "right" and not r.request.endswith("999")]) + 1)

    def test_reply_types_and_async(self):
        async def later(text, request):
            await asyncio.sleep(0)
            return whole(text, request)

        def stream(text, request):
            yield from whole(text, request)

        for reader in (later, stream, lambda t, r: whole(t, r).encode(), lambda t, r: whole(t, r).splitlines(),
                       lambda t, r: {"text": whole(t, r)}):
            self.assertEqual(silent(reader, contract()), [])
        self.assertEqual(len(silent(lambda t, r: None, contract())), len(asked(contract())) - 1)

    def test_at_most_ten_sections_spread_over_the_file(self):
        found = asked(contract(titles=[f"Clause{n}" for n in range(1, 41)]))
        self.assertEqual(len(found), 12)
        self.assertEqual((found[1], found[-2]), ("Section 1", "Section 39"))

    def test_too_little_that_is_certain(self):
        for text in ("", "\n\n", "Just a letter.\n" * 40, contract(titles=["Term", "Fees"]),
                     contract(heading="{title}"), "1. One\n2. Two\n3. Three\n"):
            with self.subTest(text[:40]):
                self.assertRaises(Unclear, questions, text)

    def test_a_large_file_is_quick(self):
        text = contract(titles=[f"Clause{n}" for n in range(1, 900)]).replace(
            "either side.", "either side. " + "It also binds heirs. " * 45)
        self.assertGreater(len(text), 900_000)
        started = time.perf_counter()
        self.assert_judges(text)
        self.assertLess(time.perf_counter() - started, 60)


class CommandLine(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def run_it(self, *args, text=None, name="c.txt"):
        path = self.folder / name
        path.write_text(contract() if text is None else text, encoding="utf-8")
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--document", str(path), *args])
        return code, out.getvalue(), err.getvalue()

    def reader(self, body, args="text, request"):
        path = self.folder / "my_reader.py"
        path.write_text(f"from pathlib import Path\ndef read({args}):\n"
                        f"    if request.endswith('999'): return 'not found'\n    {body}\n", encoding="utf-8")
        sys.modules.pop("my_reader", None)
        return f"{path}:read"

    def test_exit_codes_with_each_option(self):
        self.assertIn("1 heading was skipped", self.run_it(self.reader("return text"))[2])
        by_path = self.reader("return Path(path).read_text(encoding='utf-8')", "path, request")
        for args in (["--path"], ["--path", "--markdown"], ["--path", "--json"]):
            code, out, err = self.run_it(by_path, *args)
            self.assertEqual(code, 0, out + err)
            self.assertIn("certain start and end", err)
        code, out, _ = self.run_it(self.reader("return text[:300]"), "--json")
        self.assertEqual(code, 1, out)
        self.assertIn('"silent"', out)
        code, out, err = self.run_it(self.reader("return text"), text=contract("## {title}"), name="c.md")
        self.assertEqual(code, 0, out + err)
        self.assertIn("Term", out)

    def test_mcp(self):
        for mode, expected in (("whole", 0), ("half", 1)):
            command = f'"{sys.executable}" "{FAKE}" {mode}'
            code, out, err = self.run_it("--mcp", command, "--tool", "read_section", "--arg", "path={file}",
                                         "--arg", "section={request}")
            self.assertEqual(code, expected, out + err)

    def test_no_verdict(self):
        for text in ("", "one line", "x" * 5_000_000):
            code, out, err = self.run_it(self.reader("return text"), text=text)
            self.assertEqual((code, out), (2, ""), err)
            self.assertTrue(err.startswith("halfread: "), err)
        for data, name in ((b"\xff\xfe1\x00", "utf16.txt"), (None, "missing.txt")):
            if data:
                (self.folder / name).write_bytes(data)
            with contextlib.redirect_stderr(io.StringIO()) as err:
                self.assertEqual(main(["--document", str(self.folder / name), self.reader("return text")]), 2)
            self.assertTrue(err.getvalue().startswith("halfread: "))

    def test_a_console_that_cannot_show_a_character(self):
        out = io.TextIOWrapper(io.BytesIO(), encoding="ascii")
        with mock.patch.object(sys, "stdout", out), contextlib.redirect_stderr(io.StringIO()):
            path = self.folder / "u.txt"
            path.write_text(contract("## {title} \u2713"), encoding="utf-8")
            self.assertEqual(main(["--document", str(path), self.reader("return 'x \\u2713'")]), 2)


if __name__ == "__main__":
    unittest.main()
