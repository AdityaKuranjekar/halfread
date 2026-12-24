"""Recompute the 100-contract result from the saved answers. No downloads, no AI calls: python evidence/score.py"""
import json
from pathlib import Path

rows = json.loads(Path(__file__).with_name("j_results.json").read_text(encoding="utf-8"))
for arm, name in (("a", "original"), ("b", "fixed")):
    there = [row[arm][clause] for row in rows for clause, is_there in row["gold"].items() if is_there is True]
    absent = [row[arm][clause] for row in rows for clause, is_there in row["gold"].items() if is_there is None]
    print(f"{name:9} wrongly 'not found': {there.count(False)} of {len(there)} ({there.count(False) / len(there):.0%})"
          f"   wrongly 'found': {absent.count(True)} of {len(absent)} ({absent.count(True) / len(absent):.0%})")
