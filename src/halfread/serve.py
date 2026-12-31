"""Stdio MCP server for halfread: check_not_found and read_lines."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import TextIO

from .search import SearchError, check, read_lines

SERVER_INFO = {"name": "halfread", "version": "0.6.0"}
SUPPORTED_VERSIONS = {"2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"}
DEFAULT_VERSION = "2025-11-25"

TOOLS = [
    {
        "name": "check_not_found",
        "description": (
            "Search a whole document (.txt, .md, .docx, or .pdf with pypdf) for words and "
            "related phrasings before saying something is not there."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "file": {
                    "type": "string",
                    "description": "Path to the document inside the server root folder.",
                },
                "words": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Words or short phrases to search for.",
                },
            },
            "required": ["file", "words"],
        },
    },
    {
        "name": "read_lines",
        "description": "Read up to 200 lines of a document so you can check a match in context.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "file": {
                    "type": "string",
                    "description": "Path to the document inside the server root folder.",
                },
                "start": {
                    "type": "integer",
                    "minimum": 1,
                    "default": 1,
                    "description": "1-based line number to start from.",
                },
                "count": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 200,
                    "default": 50,
                    "description": "Number of lines to read (up to 200).",
                },
            },
            "required": ["file"],
        },
    },
]


def resolve_in_root(root: Path, file_arg: str) -> Path:
    """Resolve file_arg inside root, refusing escapes through '..' or symlinks."""
    if not isinstance(file_arg, str) or not file_arg.strip() or "\x00" in file_arg:
        raise SearchError("Give a valid file path.")
    root_resolved = root.resolve()
    raw = Path(file_arg)
    candidate = (raw if raw.is_absolute() else root_resolved / raw).resolve()
    if not candidate.is_relative_to(root_resolved) or candidate == root_resolved:
        raise SearchError("Refused: file must stay inside the root folder.")
    if not candidate.is_file():
        raise SearchError(f"File not found: {file_arg}")
    return candidate


def _rpc_result(msg_id, result: dict) -> dict:
    return {"jsonrpc": "2.0", "id": msg_id, "result": result}


def _rpc_error(msg_id, code: int, message: str) -> dict:
    return {"jsonrpc": "2.0", "id": msg_id, "error": {"code": code, "message": message}}


def _tool_error(text: str) -> dict:
    return {"content": [{"type": "text", "text": text}], "isError": True}


def _handle_tool_call(root: Path, params: dict) -> tuple[dict | None, tuple[int, str] | None]:
    name = params.get("name")
    arguments = params.get("arguments")
    if not isinstance(name, str) or not name:
        return None, (-32602, "Tool name is required.")
    if arguments is None:
        arguments = {}
    if not isinstance(arguments, dict):
        return None, (-32602, "Tool arguments must be an object.")

    if name == "check_not_found":
        file_arg = arguments.get("file")
        words = arguments.get("words")
        if not isinstance(file_arg, str):
            return _tool_error("file must be a string."), None
        if not isinstance(words, list) or not words or not all(isinstance(w, str) for w in words):
            return _tool_error("words must be a non-empty list of strings."), None
        try:
            resolved = resolve_in_root(root, file_arg)
            data = check(resolved, words)
            data["file"] = file_arg
        except SearchError as error:
            return _tool_error(str(error)), None
        return {
            "content": [{"type": "text", "text": json.dumps(data, indent=2, ensure_ascii=False)}],
            "structuredContent": data,
            "isError": False,
        }, None

    if name == "read_lines":
        file_arg = arguments.get("file")
        start = arguments.get("start", 1)
        count = arguments.get("count", 50)
        if not isinstance(file_arg, str):
            return _tool_error("file must be a string."), None
        try:
            resolved = resolve_in_root(root, file_arg)
            text = read_lines(resolved, start=start, count=count)
        except SearchError as error:
            return _tool_error(str(error)), None
        return {"content": [{"type": "text", "text": text}], "isError": False}, None

    return None, (-32602, f"Unknown tool: {name}")


def handle_message(root: Path, message: object) -> dict | None:
    """Handle one parsed JSON-RPC message. Returns a response dict, or None for notifications."""
    if not isinstance(message, dict):
        return _rpc_error(None, -32600, "Invalid Request")
    method = message.get("method")
    has_id = "id" in message
    msg_id = message.get("id")

    if not has_id:
        return None  # notification: ignore without replying

    if not isinstance(method, str):
        return _rpc_error(msg_id, -32600, "Invalid Request")

    params = message.get("params")
    if params is None:
        params = {}
    if not isinstance(params, dict):
        return _rpc_error(msg_id, -32602, "Invalid params")

    if method == "initialize":
        requested = params.get("protocolVersion")
        version = requested if requested in SUPPORTED_VERSIONS else DEFAULT_VERSION
        return _rpc_result(
            msg_id,
            {
                "protocolVersion": version,
                "capabilities": {"tools": {}},
                "serverInfo": SERVER_INFO,
            },
        )
    if method == "ping":
        return _rpc_result(msg_id, {})
    if method == "tools/list":
        return _rpc_result(msg_id, {"tools": TOOLS})
    if method == "tools/call":
        result, err = _handle_tool_call(root, params)
        if err is not None:
            return _rpc_error(msg_id, err[0], err[1])
        return _rpc_result(msg_id, result or {})

    return _rpc_error(msg_id, -32601, f"Method not found: {method}")


def serve(
    root: str | Path = ".",
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
) -> int:
    """Run the stdio MCP loop: one JSON-RPC message per line, protocol only on stdout."""
    root_path = Path(root).resolve()
    if stdin is None and hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    if stdout is None and hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    in_stream = stdin if stdin is not None else sys.stdin
    out_stream = stdout if stdout is not None else sys.stdout

    for raw_line in in_stream:
        line = raw_line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            response = _rpc_error(None, -32700, "Parse error")
        else:
            response = handle_message(root_path, message)
        if response is not None:
            out_stream.write(json.dumps(response) + "\n")
            out_stream.flush()
    return 0
