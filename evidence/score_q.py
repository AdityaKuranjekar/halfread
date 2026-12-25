"""Recompute test Q from the saved answers. No downloads, no AI calls: python evidence/score_q.py"""
import json
from pathlib import Path

from q_two_lines import score

score(json.loads(Path(__file__).with_name("q_results.json").read_text(encoding="utf-8")))
