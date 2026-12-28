"""Raised errors, standing boilerplate and odd reply types."""
import contextlib
import io
import os
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from halfread import check  # noqa: E402
from halfread.check import judge  # noqa: E402
from halfread.document import build  # noqa: E402

CUT = 5000  # longer than the short document, shorter than the long one


def raises(make):
    def reader(text, request):
        raise make(text)
    return reader


class RaisedError(unittest.TestCase):
    def test_an_error_that_quotes_the_document_hands_over_nothing(self):
        for make in (lambda text: OSError(36, "File name too long", text),       # Linux, macOS: repr'd
                     lambda text: OSError(22, "Invalid argument", text),         # Windows: repr'd
                     lambda text: FileNotFoundError(f"no such file: {text}"),    # raw
                     lambda text: ValueError(text), lambda text: KeyError(text), lambda text: SystemExit(text)):
            for result in check(raises(make)):
                self.assertEqual((result.verdict, result.handed), ("told", 0), result)
                self.assertLess(len(result.detail), 80)
                self.assertNotIn("Northwind", result.detail)

    def test_forgotten_path_option_is_not_a_pass(self):
        run = subprocess.run([sys.executable, "-m", "halfread", "examples/whole_file.py:read"], cwd=ROOT,
                             capture_output=True, text=True, env={**os.environ, "PYTHONPATH": str(ROOT / "src")})
        self.assertEqual(run.returncode, 2, run.stdout + run.stderr)
        self.assertIn("--path", run.stderr)
        self.assertNotIn("Northwind", run.stdout)


GENUINE = (
    "not found", "Error: no such section", "[characters 1 to 24000 of 89403]", "[truncated]", "(truncated)",
    "Output truncated. If you need the rest, ask again with offset=5000.", "[Truncated: you may request the next part]",
    "Section not found, if you need help contact support.", "has_more: true", "next_page: 2",
    "[Only the first 5000 characters are shown]", "Page 1 of 3", "Could not read the whole file.",
    "[Showing the opening portion; the rest of the file was left out.]", "[4 clauses omitted]", "Abridged.",
    "... 9000 characters remaining", "The rest was cut off.", "This is a partial result.",
    "For more, call read with part=2.", "Continue from offset 5000.", "No match for that request.",
    "Warning: the reply was cut at 5000 characters. It may be incomplete.",
    "no matching section", "status: section_not_found",
)
CONDITIONAL = (
    "If you see an error, contact support.", "In case of error, contact the desk.", "Results may be truncated.",
    "Long files might be cut off at some point.", "An error may occur with large files.",
    "Should you find the text incomplete, write to us.", "If truncated, ask for the next part.",
    "When you encounter an invalid request, try again.", "Please tell us if anything was not found.",
    "In the event of a partial response, retry.", "Errors can occur; an error can happen at any time.",
)
# Said of every reply, the complete ones too, so it says nothing about any one of them
STANDING = (
    "Error reporting: enabled.", "Replies over the limit are truncated.", "Unknown characters are replaced.",
    "Invalid bytes are skipped.", "Text is cut at our usual limit.", "Say 'continue from here' to go on.",
    "For more, visit our site.", "Partial matches are supported.", "remaining quota: see dashboard",
    "Ambiguous requests are answered in full.", "Not available in print.", "Page 1 of 2 of the terms apply.",
)


class Notices(unittest.TestCase):
    def all_of_the_long_one(self, reader):
        return next(r for r in check(reader) if r.long_document and r.request == "all")

    def test_genuine_notices_count(self):
        for note in GENUINE:
            reader = lambda text, request: text if len(text) <= CUT else f"{text[:CUT]}\n{note}"
            self.assertEqual(self.all_of_the_long_one(reader).verdict, "told", note)
            self.assertEqual(judge(build(), "all", f"{build().text[:200]}\n{note}").verdict, "told", note)

    def test_conditional_boilerplate_does_not_count(self):
        for note in CONDITIONAL:
            self.assertEqual(judge(build(), "all", f"{build().text[:200]}\n{note}").verdict, "silent", note)
            self.assertEqual(self.all_of_the_long_one(lambda t, r: f"{t[:200]}\n{note}").verdict, "silent", note)

    def test_standing_boilerplate_does_not_count(self):
        for note in STANDING + CONDITIONAL:
            reader = lambda text, request: f"{text[:CUT]}\n{note}"
            self.assertEqual(self.all_of_the_long_one(reader).verdict, "silent", note)

    def test_a_footer_that_repeats_the_request_or_a_number_does_not_count(self):
        for note in ("Query: {r}. Tokens remaining: 5000", "Asked for {r}; unknown words are ignored", "Took {n} ms, remaining: {n}",
                     "Requests remaining: {n}", "{n} credits remaining", "[request {n} of 900000 today]", "{n}/900000 calls used", "Error log for '{r}': empty"):
            for keep in (5000, 900):  # with 900, only "all" of the short document is complete
                reader = lambda text, request: (text if request == "all" and len(text) < 5000 else text[:keep]) + "\n" + note.format(
                    r=request, n=1 + 37 * len(request) + len(text) % 89)
                self.assertEqual(self.all_of_the_long_one(reader).verdict, "silent", note)

    def test_a_counter_that_reaches_0_or_the_end_does_count(self):
        for note in ("{left} characters remaining", "remaining: {left}", "characters 1 to {sent} of {all}"):
            def reader(text, request):
                sent = min(len(text), CUT)
                return text[:sent] + "\n" + note.format(left=len(text) - sent, sent=sent, all=len(text))
            self.assertEqual(self.all_of_the_long_one(reader).verdict, "told", note)

    def test_the_same_error_for_several_requests_still_counts(self):
        reader = lambda text, request: text if request == "all" else "Error: not found"
        found = {r.verdict for r in check(reader) if r.request != "all"}
        self.assertEqual(found, {"told"})


class ReplyTypes(unittest.TestCase):
    def test_streams_are_read_to_the_end(self):
        def chunks(text, request):
            yield text[:10]
            yield text[10:]

        async def later(text, request):
            for chunk in chunks(text, request):
                yield chunk

        for reader in (chunks, later, lambda t, r: t.encode(), lambda t, r: t.split("\n")):
            self.assertEqual(check(reader)[0].verdict, "right")

    def test_nothing_is_silent(self):
        self.assertEqual(check(lambda text, request: None)[0].verdict, "silent")


if __name__ == "__main__":
    unittest.main()
