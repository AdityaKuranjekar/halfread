import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class Words(unittest.TestCase):
    def test_the_page_and_the_package_share_one_list(self):
        ours = json.loads((ROOT / "src/halfread/words.json").read_text(encoding="utf-8"))
        page = (ROOT / "docs/words.js").read_text(encoding="utf-8")
        self.assertEqual(ours, json.loads(re.search(r"= (\[.*\]);", page, re.S).group(1)))


if __name__ == "__main__":
    unittest.main()
