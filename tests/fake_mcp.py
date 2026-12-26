"""A tiny stdio MCP server for the tests: python fake_mcp.py MODE [NOTE_FILE]

good    reads a section of a file          silent  answers every call with no text
errors  answers every call with isError    hangs   never answers a call
modern  like good, but has no initialize handshake
crashes writes a lot to stderr, then stops
whole   answers with the whole file      half     with its first half
echo    answers with isError and the whole file    refuses  the same as a JSON-RPC error
"""
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from halfread.document import build  # noqa: E402

mode = sys.argv[1]
if len(sys.argv) > 2:  # note who was started, and start a child of our own, as npx does
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    with open(sys.argv[2], "a", encoding="utf-8") as note:
        note.write(f"{child.pid}\n")


def reply(message, **body):
    print(json.dumps({"jsonrpc": "2.0", "id": message["id"], **body}), flush=True)


def read(path, section):
    text = Path(path).read_text(encoding="utf-8")
    document = build(filler=text.count("Order line"))
    lines = document.answers.get(section)
    return "\n".join(lines) if lines else f"No section {section!r}."


for line in sys.stdin:
    message = json.loads(line)
    method = message.get("method")
    if "id" not in message:
        continue
    if method == "initialize" and mode != "modern":
        reply(message, result={"protocolVersion": "2025-11-25", "capabilities": {"tools": {}}})
    elif mode == "modern" and "_meta" not in message.get("params", {}):
        reply(message, error={"code": -32602, "message": "unsupported"})
    elif mode == "crashes":
        sys.stderr.write("noise " * 500_000 + "\n" + "still starting\n" * 20_000 + "cannot open the database\n")
        sys.exit(3)
    elif method == "tools/list":
        reply(message, result={"tools": [{"name": "read_section",
                                          "inputSchema": {"properties": {"path": {}, "section": {}}}}]})
    elif method == "tools/call" and mode in ("echo", "refuses"):
        text = "cannot open " + Path(message["params"]["arguments"]["path"]).read_text(encoding="utf-8")
        if mode == "echo":
            reply(message, result={"content": [{"type": "text", "text": text}], "isError": True})
        else:
            reply(message, error={"code": -32000, "message": text})
    elif method == "tools/call" and mode in ("whole", "half"):
        arguments = message["params"]["arguments"]
        whole = Path(arguments["path"]).read_text(encoding="utf-8")
        asked = arguments["section"]
        text = f"No section {asked}: not found." if asked.endswith("999") else \
            whole if mode == "whole" else whole[:len(whole) // 2]
        reply(message, result={"content": [{"type": "text", "text": text}]})
    elif method == "tools/call" and mode != "hangs":
        arguments = message["params"]["arguments"]
        text = "" if mode == "silent" else "disk on fire" if mode == "errors" else \
            read(arguments["path"], arguments["section"])
        reply(message, result={"content": [{"type": "text", "text": text}], "isError": mode == "errors"})
