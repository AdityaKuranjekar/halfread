"""A time budget for check() itself, set about ten times above a laptop's usual time."""
import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from halfread import check  # noqa: E402

BUDGET = 2.0  # seconds


def numbered(text, request):
    """A fast reader whose every line differs from the document's, and which drops the end."""
    return "\n".join(f"{i}: {line}" for i, line in enumerate(text.splitlines()[:-5]))


class Speed(unittest.TestCase):
    def test_full_check_of_a_fast_reader(self):
        for reader in (lambda text, request: text, numbered):
            started = time.perf_counter()
            check(reader)
            self.assertLess(time.perf_counter() - started, BUDGET)


if __name__ == "__main__":
    unittest.main()
