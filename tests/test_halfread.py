import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "examples")]

from halfread import check  # noqa: E402
from halfread.check import judge  # noqa: E402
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

    def test_async_reader_and_structured_reply(self):
        async def reader(text, request):
            return {"content": lookup(text, request).splitlines()}
        self.assertNotIn("silent", verdicts(reader).values())


class Swarms(unittest.TestCase):
    def test_original_hands_over_the_shall_section_for_all(self):
        from swarms_before import read
        result = check(read)[0]
        self.assertEqual((result.request, result.verdict), ("all", "silent"))
        self.assertIn("shall", result.detail)

    def test_fixed_has_no_silent_reply(self):
        from swarms_after import read
        for markdown in (False, True):
            self.assertNotIn("silent", verdicts(read, markdown=markdown).values())


class CommandLine(unittest.TestCase):
    def run_it(self, *args):
        return subprocess.run([sys.executable, "-m", "halfread", *args], cwd=ROOT, capture_output=True, text=True,
                              env={**__import__("os").environ, "PYTHONPATH": "src"})

    def test_exit_code(self):
        self.assertEqual(self.run_it("examples/swarms_before.py:read").returncode, 1)
        self.assertEqual(self.run_it("examples/swarms_after.py:read").returncode, 0)

    def test_path_reader(self):
        out = self.run_it("examples/whole_file.py:read", "--path")
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_bad_target_is_explained(self):
        self.assertIn("no file", self.run_it("nope.py:read").stderr)


if __name__ == "__main__":
    unittest.main()
