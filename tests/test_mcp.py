import contextlib
import io
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from halfread import mcp  # noqa: E402
from halfread.cli import main  # noqa: E402
from halfread.mcp import McpFailure, parse_args, split_command, substitute  # noqa: E402

FAKE = Path(__file__).with_name("fake_mcp.py")


def alive(pid):
    if os.name == "nt":
        import ctypes
        kernel = ctypes.windll.kernel32
        handle = kernel.OpenProcess(0x100000, False, pid)  # SYNCHRONIZE
        if not handle:
            return False
        try:
            return kernel.WaitForSingleObject(handle, 0) == 0x102  # still running
        finally:
            kernel.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    status = Path(f"/proc/{pid}/stat")
    return not (status.exists() and status.read_text().rsplit(")", 1)[1].split()[0] == "Z")


class Mcp(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.note = self.folder / "children"
        temp = self.folder / "temp with space"
        temp.mkdir()
        patch = mock.patch.object(tempfile, "tempdir", str(temp))
        patch.start()
        self.addCleanup(patch.stop)
        self.temp = temp

    def run_it(self, mode, *extra, tool="read_section"):
        command = f'"{sys.executable}" "{FAKE}" {mode} "{self.note}"'
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--mcp", command, "--tool", tool, "--arg", "path={file}", "--arg", "section={request}", *extra])
        self.assertEqual(list(self.temp.iterdir()), [], "temporary folders are left behind")
        children = [int(x) for x in self.note.read_text().split()]
        end = time.monotonic() + 3
        while any(map(alive, children)) and time.monotonic() < end:
            time.sleep(0.02)
        self.assertFalse(any(map(alive, children)), "a process started by the server is still running")
        return code, out.getvalue(), err.getvalue(), len(children)

    def test_good_server_passes_and_is_started_once_per_document(self):
        code, out, err, started = self.run_it("good")
        self.assertEqual((code, started), (0, 2), out + err)

    def test_server_without_initialize(self):
        self.assertEqual(self.run_it("modern")[0], 0)

    @unittest.skipUnless(os.name == "nt", "only Windows needs a job")
    def test_a_child_started_at_once_does_not_escape(self):
        contain = mcp._contain

        def late(process):
            time.sleep(0.7)  # time enough for the server to start its child
            return contain(process)

        with mock.patch.object(mcp, "_contain", late):
            self.assertEqual(self.run_it("good")[0], 0)

    def test_silent_server(self):
        code, out, _, _ = self.run_it("silent")
        self.assertEqual(code, 2, out)
        self.assertIn("SILENT", out)

    def test_error_reply_is_told_not_silent(self):
        code, out, err, _ = self.run_it("errors")
        self.assertEqual(code, 2)
        self.assertNotIn("SILENT", out)
        self.assertIn("disk on fire", err)

    def test_an_error_that_quotes_the_document_hands_over_nothing(self):
        for mode in ("echo", "refuses"):
            with self.subTest(mode):
                self.note.unlink(missing_ok=True)
                code, out, _, _ = self.run_it(mode)
                self.assertEqual(code, 2, out)
                self.assertNotIn("ok ", out)
                self.assertNotIn("Northwind", out)

    def test_hanging_server_times_out(self):
        code, out, err, _ = self.run_it("hangs", "--timeout", "8")
        self.assertEqual((code, out), (2, ""))
        self.assertIn("did not answer tools/call within 8 seconds", err)

    def test_last_stderr_lines_of_a_noisy_server_are_shown(self):
        code, _, err, _ = self.run_it("crashes")
        self.assertEqual(code, 2)
        self.assertIn("the server stopped before it answered tools/list", err)
        self.assertEqual(err.count("server stderr: "), 5, err[:500])
        self.assertTrue(err.rstrip().endswith("server stderr: cannot open the database"), err[-300:])
        self.assertLess(len(err), 1000)

    def test_wrong_tool_name_lists_the_tools(self):
        code, _, err, _ = self.run_it("good", tool="read")
        self.assertEqual(code, 2)
        self.assertIn("read_section(path, section)", err)

    def test_substitution_stays_inside_values(self):
        arguments = parse_args(["a={file}", 'b:=["{request}", 2]', "c=x=y"])
        places = {"{file}": 'C:\\a "b"\\{request}', "{request}": '"; rm -rf /'}
        self.assertEqual(substitute(arguments, places), {"a": places["{file}"], "b": [places["{request}"], 2], "c": "x=y"})
        self.assertRaises(McpFailure, parse_args, ["n:=oops"])

    def test_command_splitting(self):
        self.assertEqual(split_command('npx "a b" {dir} #1'), ["npx", "a b", "{dir}", "#1"])
        if os.name == "nt":
            self.assertEqual(split_command(r"C:\x\node.exe s.js"), [r"C:\x\node.exe", "s.js"])


if __name__ == "__main__":
    unittest.main()
