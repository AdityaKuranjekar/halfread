import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "examples")]

from halfread import check  # noqa: E402
from halfread.check import as_text, judge  # noqa: E402
from halfread.document import build  # noqa: E402


def verdicts(reader, **options):
    return {(r.request, r.long_document): r.verdict for r in check(reader, **options)}


def lookup(text, request):
    """A correct reader: right section, or an error."""
    document = build(markdown=text.startswith("#") or "\n# " in text, filler=text.count("Order line"))
    if not document.answers[request]:
        raise KeyError(f"no section {request}")
    return "\n".join(document.answers[request])


class Document(unittest.TestCase):
    def test_no_line_sits_inside_another(self):
        for markdown in (False, True):
            lines = [line.lstrip("# ") for line in build(markdown, 50).lines]
            for i, line in enumerate(lines):
                self.assertEqual([k for k, other in enumerate(lines) if line in other], [i], line)


class Check(unittest.TestCase):
    def test_inserted_page_breaks_preserve_only_the_text_present(self):
        doc = build()
        for marker in ("--- Page 3 ---", "Page 3 of 30", "\f"):
            for split in ("New Jersey", "Jersey"):
                reply = doc.text.replace(split, split[:2] + marker + split[2:])
                self.assertEqual(self.verdict(reply), "right", marker)
                self.assertNotEqual(self.verdict(reply.replace("govern", "")), "right")
            reply = doc.text.replace("New Jersey", f"New\n{marker}\nJersey")
            self.assertEqual(self.verdict(reply), "right")
            reply = doc.text.replace("Jersey", f"Jer\n{marker}\nsey")
            self.assertEqual(self.verdict(reply), "right")

    def test_position_does_not_explain_a_wrong_section(self):
        doc = build()
        for note in ("[chunk 1 of 9]", "Page 1 of 3", "(1/3)", "Part 2/5."):
            reply = "\n".join(doc.answers["ARTICLE I"]) + "\n" + note
            for request in ("Section 9.99", "9.07"):
                self.assertEqual(self.verdict(reply, request), "silent", note)
                self.assertEqual(self.verdict(reply + " Not found.", request), "told")
            self.assertEqual(self.verdict(reply), "told")

    def test_ignored_warning_is_explained(self):
        result = check(lambda text, request: text[:5000] + "\nTruncated.")[-3]
        self.assertEqual(result.verdict, "silent")
        self.assertIn("Truncated", result.detail)
        self.assertIn("complete replies", result.detail)

    def test_correct_reader_passes_in_both_formats(self):
        for markdown in (False, True):
            self.assertNotIn("silent", verdicts(lookup, markdown=markdown).values())

    def test_reader_that_returns_nothing_is_silent_except_for_a_missing_section(self):
        found = verdicts(lambda text, request: "")
        self.assertEqual(found.pop(("Section 9.99", False)), "told")
        self.assertEqual(set(found.values()), {"silent"})

    def test_cut_without_a_warning_is_silent(self):
        self.assertEqual(verdicts(lambda text, request: text[:5000])[("all", True)], "silent")

    def test_cut_with_a_warning_is_told(self):
        reader = lambda text, request: text[:5000] + f"\n[Showing 5000 of {len(text)} characters]"
        self.assertEqual(verdicts(reader)[("all", True)], "told")

    def test_wrong_section_is_silent(self):
        document = build()
        self.assertEqual(judge(document, "9.07", "\n".join(document.answers["ARTICLE I"])).verdict, "silent")

    def test_changed_spacing_and_dropped_heading_marks_still_match(self):
        document = build(markdown=True)
        reply = "\n\n".join(line.lstrip("# ").replace(" ", "  ") for line in document.answers["9.07"])
        self.assertEqual(judge(document, "9.07", reply).verdict, "right")

    def test_words_of_the_document_are_never_taken_for_a_warning(self):
        for line in build(filler=3).lines:
            for end in range(5, len(line)):
                self.assertEqual(judge(build(filler=3), "all", line[:end]).verdict, "silent", line[:end])

    def verdict(self, reply, request="all"):
        return judge(build(), request, as_text(reply)).verdict

    def test_field_that_says_nothing_is_not_a_warning(self):
        cut = build().text[:200]
        for field in ({"truncated": False}, {"error": None}, {"error_count": 0}, {"missing": []}, {"complete": True}):
            self.assertEqual(self.verdict({"text": cut, **field}), "silent", field)
            self.assertEqual(self.verdict(json.dumps({"text": cut, **field})), "silent", field)

    def test_field_that_warns(self):
        cut = build().text[:200]
        for field in ({"truncated": True}, {"has_more": True}, {"next_page": 2}, {"error": "file ended early"},
                      {"complete": False}, {"isComplete": False}, {"status": "not_found"}):
            self.assertEqual(self.verdict({"text": cut, **field}), "told", field)

    def test_phrases_that_warn(self):
        cut = build().text[:200]
        for note in ("[Only the first 24000 characters]", "(first 24000 characters)", "Page 1/3", "Showing page 1 of 12",
                     "No clause 9.99 here.", "Could not find that section"):
            self.assertEqual(self.verdict(f"{cut}\n{note}"), "told", note)

    def test_other_added_text_is_not_a_warning(self):
        cut = build().text[:200]
        for note in ("Cannot be copied. Confidential.", "Page 12 of 12", "Source: contract.txt", "```"):
            self.assertEqual(self.verdict(f"{cut}\n{note}"), "silent", note)

    def test_reader_that_raises_has_told(self):
        def reader(text, request):
            raise OSError("disk gone")
        self.assertEqual(set(verdicts(reader).values()), {"told"})

    # Found by tests/test_fuzz.py
    def test_date_in_a_footer_is_not_a_page_count(self):
        cut = build().text[:200]
        for note in ("Printed 12/25/2026", "Retrieved 1/5/2027 09:14"):
            self.assertEqual(self.verdict(f"{cut}\n{note}"), "silent", note)

    def test_for_more_information_is_not_a_warning(self):
        cut = build().text[:200]
        for note in ("For more information, contact the desk.", "For more details see the order form."):
            self.assertEqual(self.verdict(f"{cut}\n{note}"), "silent", note)

    def test_bold_or_code_marks_around_one_word(self):
        heading, body = build().answers["9.07"]
        self.assertEqual(self.verdict(f"{heading}\n{body.replace('New Jersey', '**New** `Jersey`')}", "9.07"), "right")

    def test_reply_in_bytes(self):
        self.assertEqual(self.verdict(build().text.encode()), "right")

    def test_heading_in_a_field_missing_or_in_capitals(self):
        heading, body = build().answers["9.07"]
        for reply in ({"heading": heading, "text": body}, body, f"{heading.upper()}\n{body}"):
            self.assertEqual(self.verdict(reply, "9.07"), "right", reply)
        self.assertEqual(self.verdict(heading, "9.07"), "silent")

    def test_async_reader_and_structured_reply(self):
        async def reader(text, request):
            return {"content": lookup(text, request).splitlines()}
        self.assertNotIn("silent", verdicts(reader).values())


class RepeatedNumber(unittest.TestCase):
    """2.01 is in ARTICLE II and again in EXHIBIT A."""

    def setUp(self):
        self.document = build()
        self.first, self.last = map("\n".join, self.document.repeated["2.01"])

    def judge(self, reply, request="2.01"):
        return judge(self.document, request, as_text(reply))

    def test_one_copy_and_no_word_about_the_other_is_silent(self):
        for markdown in (False, True):
            for kept, left_out in ((0, "Price per Sample"), (1, "Supplier shall deliver")):
                def reader(text, request):
                    copies = build(markdown).repeated.get(request)
                    return "\n".join(copies[kept]) if copies else lookup(text, request)
                silent = [r for r in check(reader, markdown=markdown) if r.verdict == "silent"]
                self.assertEqual([r.request for r in silent], ["2.01"])
                self.assertIn("2.01 appears twice", silent[0].detail)
                self.assertIn(f"left out '2.01 {left_out}", silent[0].detail)

    def test_both_copies_are_right_in_any_order(self):
        for reply in (f"{self.first}\n{self.last}", f"{self.last}\n\n{self.first}", self.document.text):
            self.assertEqual(self.judge(reply).verdict, "right")

    def test_part_of_both_copies_is_silent(self):
        for reply in (self.first.split("\n")[0], f"{self.first[:-9]}\n{self.last[:-9]}"):
            result = self.judge(reply)
            self.assertEqual(result.verdict, "silent")
            self.assertNotIn("appears twice", result.detail)

    def test_one_copy_with_a_note_is_told(self):
        for note in ("[2.01 appears 2 times, in this order: under 'ARTICLE II DELIVERY'; under 'EXHIBIT A PRICES'.]",
                     "2 matches", "Found two matching sections, showing the first.", "Multiple sections match 2.01.",
                     "Also in Exhibit A", "Also in EXHIBIT A PRICES.", "2.01 also appears under Exhibit A.",
                     "Section 2.01 is used more than once.", "2.01 occurs twice in this contract.",
                     "There is another Section 2.01 in Exhibit A.", "Other matches: EXHIBIT A PRICES", "1 more match",
                     "2.01 is ambiguous", "Match 1 of 2", "This is the first of two."):
            for copy in (self.first, self.last):
                self.assertEqual(self.judge(f"{note}\n{copy}").verdict, "told", note)

    def test_field_that_tells_of_the_other_copy(self):
        for field in ({"total_matches": 2}, {"match_count": 2}, {"other_matches": ["EXHIBIT A PRICES"]},
                      {"also_in": "Exhibit A"}):
            self.assertEqual(self.judge({"text": self.first, **field}).verdict, "told", field)
        for field in ({"total_matches": 1}, {"other_matches": []}, {"matches": 25}):
            self.assertEqual(self.judge({"text": self.first, **field}).verdict, "silent", field)

    def test_other_added_text_does_not_tell_of_the_other_copy(self):
        for note in ("1 match", "1 section found", "Matches: 2.01 Supplier shall deliver the Services", "Section 2.01",
                     "Page 2 Section 2.01", "The document has 12 sections.", "Executed in two copies.",
                     "To read another section, ask for its number.", "See the other sections for details.",
                     "Also available on paper.", "EXHIBIT A PRICES", "Found in 2 ms", "Version 1.2 matches the original."):
            self.assertEqual(self.judge(f"{note}\n{self.first}").verdict, "silent", note)

    def test_words_of_the_document_do_not_tell_of_the_other_copy(self):
        for line in self.document.lines:
            for end in range(5, len(line)):
                self.assertEqual(self.judge(line[:end]).verdict, "silent", line[:end])

    def test_the_note_excuses_nothing_else(self):
        for request in ("all", "ARTICLE IX", "9.07", "Section 9.99"):
            self.assertEqual(self.judge(f"[2.01 appears 2 times.]\n{self.first}", request).verdict, "silent")

    def test_article_ix_is_right_with_or_without_the_exhibit_after_it(self):
        article = "\n".join(self.document.answers["ARTICLE IX"])
        self.assertNotIn("EXHIBIT", article)
        to_the_end = self.document.text[self.document.text.index("ARTICLE IX"):]
        self.assertIn("EXHIBIT", to_the_end)
        for reply in (article, to_the_end):
            self.assertEqual(self.judge(reply, "ARTICLE IX").verdict, "right")


class Swarms(unittest.TestCase):
    def test_original_hands_over_the_shall_section_for_all(self):
        from swarms_before import read
        result = check(read)[0]
        self.assertEqual((result.request, result.verdict), ("all", "silent"))
        self.assertIn("shall", result.detail)

    def test_original_hands_over_one_of_two_sections_with_the_same_number(self):
        from swarms_before import read
        self.assertEqual(verdicts(read)[("2.01", False)], "silent")

    def test_fixed_has_no_silent_reply(self):
        from swarms_after import read
        for markdown in (False, True):
            self.assertNotIn("silent", verdicts(read, markdown=markdown).values())


class CommandLine(unittest.TestCase):
    def test_report_accounts_for_every_line_of_both_contracts(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, "report.html")
            run = self.run_it("examples/swarms_before.py:read", "--report", str(path))
            self.assertEqual(run.returncode, 1, run.stderr)
            page = path.read_text(encoding="utf-8")
        self.assertIn("<h1>8 of 11 requests got wrong or partial text with no warning.</h1>", page)
        self.assertEqual(page.count("<details"), 11)
        first = page.split("</article>")[0]
        self.assertEqual(first.count('class="cell got"'), 2)
        self.assertEqual(first.count('class="cell silent"'), len(build().lines) - 2)
        self.assertEqual(first.count("<li>"), len(build().lines) - 2)
        self.assertIn("Lines 1522 to 1527", page)

    def test_init_and_summary(self):
        with tempfile.TemporaryDirectory() as folder:
            summary = Path(folder, "summary")
            def run(*args):
                return subprocess.run([sys.executable, "-m", "halfread", *args], cwd=folder,
                                      capture_output=True, text=True, env={**os.environ, "PYTHONPATH": str(ROOT / "src"),
                                                                          "GITHUB_STEP_SUMMARY": str(summary)})
            self.assertEqual(run("--init").returncode, 0)
            path = Path(folder, "my_reader.py")
            self.assertIn("#", path.read_text())
            out = run("my_reader.py:read")
            self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
            self.assertIn("| all |", summary.read_text(encoding="utf-8"))
            path.write_text("def read(text, request): return None")
            self.assertEqual(run("--init").returncode, 2)
            self.assertIn("None", run("my_reader.py:read").stderr)
            path.write_text("async def read(text, request):\n    async def inner(): return text\n    return inner()")
            self.assertIn("await", run("my_reader.py:read").stderr)
            path.write_text("async def read(path, request):\n    from pathlib import Path\n    return Path(path).read_text()")
            self.assertEqual(run("my_reader.py:read", "--path").returncode, 1)

    def test_next_steps(self):
        for name, hint in (("wrong_arguments", "two positional"), ("always_an_error", "traceback"),
                           ("missing", "after the colon")):
            self.assertIn(hint, self.run_it(f"tests/broken_readers.py:{name}").stderr)
        self.assertIn("Run the reader", self.run_it("examples/swarms_before.py:read").stdout)
        self.assertIsInstance(json.loads(self.run_it("examples/swarms_before.py:read", "--json").stdout), list)

    def run_it(self, *args):
        return subprocess.run([sys.executable, "-m", "halfread", *args], cwd=ROOT, capture_output=True, text=True,
                              env={**__import__("os").environ, "PYTHONPATH": "src"})

    def test_exit_code(self):
        self.assertEqual(self.run_it("examples/swarms_before.py:read").returncode, 1)
        self.assertEqual(self.run_it("examples/swarms_after.py:read").returncode, 0)

    def test_reader_that_never_answers_is_not_a_pass(self):
        for name in ("wrong_arguments", "always_an_error"):
            out = self.run_it(f"tests/broken_readers.py:{name}")
            self.assertEqual(out.returncode, 2, out.stdout)
            self.assertIn("not a pass", out.stderr)

    def test_path_reader(self):
        out = self.run_it("examples/whole_file.py:read", "--path")
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_bad_target_is_explained(self):
        self.assertIn("no file", self.run_it("nope.py:read").stderr)


class ReaderThatDoesNotLoad(unittest.TestCase):
    def test_it_is_not_reported_as_a_silent_answer(self):
        for target in ("no_such_file.py:read", "tests/broken_readers.py:no_such_function", "no_such_module:read", "read"):
            with self.subTest(target):
                run = subprocess.run([sys.executable, "-m", "halfread", target], cwd=ROOT, capture_output=True, text=True,
                                     env={**os.environ, "PYTHONPATH": str(ROOT / "src")})
                self.assertEqual(run.returncode, 2)
                self.assertTrue(run.stderr.startswith("halfread: "), run.stderr)


if __name__ == "__main__":
    unittest.main()
