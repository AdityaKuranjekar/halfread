"""Use a tool of a stdio MCP server as the reader, so that there is no code to write.

One server is started for each test document, in the MCP stdio framing: one JSON-RPC
message per line. halfread opens with the ``initialize`` handshake (protocol 2025-11-25
and earlier). A server that only speaks 2026-07-28 or later answers that with an error,
and is then asked in the newer way, with the protocol version on every request.
"""
from __future__ import annotations

import json
import os
import queue
import re
import shlex
import shutil
import signal
import subprocess
import tempfile
import threading
import time
from collections import deque
from pathlib import Path

LEGACY, MODERN = "2025-11-25", "2026-07-28"
CLIENT = {"name": "halfread", "version": "0"}


class McpFailure(BaseException):
    """The server could not be asked at all. Not an ``Exception``: check() must not
    record it as a reply in which the AI was told that something went wrong."""


class ToolError(Exception):
    """The server answered with an error, so the AI is told."""


def split_command(command: str) -> list[str]:
    lexer = shlex.shlex(command, posix=True)
    lexer.whitespace_split = True
    lexer.commenters = ""
    if os.name == "nt":
        lexer.escape = ""  # a backslash is part of a Windows path
    try:
        return list(lexer)
    except ValueError as error:
        raise McpFailure(f"cannot read the --mcp command: {error}") from None


def parse_args(pairs: list[str]) -> dict:
    """``name=text`` or ``name:=json`` into the arguments of a tool call."""
    arguments = {}
    for pair in pairs:
        name, equals, value = pair.partition("=")
        if name.endswith(":") and equals:
            name = name[:-1]
            try:
                value = json.loads(value)
            except ValueError:
                raise McpFailure(f"--arg {name}:= needs JSON after it, not {value!r}") from None
        if not equals or not name:
            raise McpFailure(f"write --arg as name=value or name:=json, not {pair!r}")
        arguments[name] = value
    return arguments


def substitute(value, places: dict[str, str]):
    """Replace {file} and friends inside strings, once: what is put in is not searched again."""
    if isinstance(value, str):
        return re.sub("|".join(map(re.escape, places)), lambda m: places[m[0]], value)
    if isinstance(value, list):
        return [substitute(v, places) for v in value]
    if isinstance(value, dict):
        return {k: substitute(v, places) for k, v in value.items()}
    return value


def _contain(process: subprocess.Popen):
    """Windows: put the server in a job, so that closing the job also ends what it started
    (npx starts cmd, which starts node). The server is started paused and only runs once it is in
    the job, or a program it starts at once would stay outside. Returns the function that closes the job."""
    import ctypes
    from ctypes import wintypes

    class Basic(ctypes.Structure):
        _fields_ = [("times", ctypes.c_int64 * 2), ("LimitFlags", wintypes.DWORD),
                    ("sizes", ctypes.c_size_t * 2), ("processes", wintypes.DWORD),
                    ("affinity", ctypes.c_size_t), ("classes", wintypes.DWORD * 2)]

    class Extended(ctypes.Structure):
        _fields_ = [("basic", Basic), ("io", ctypes.c_uint64 * 6), ("memory", ctypes.c_size_t * 4)]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    job = kernel.CreateJobObjectW(None, None)
    limits = Extended()
    limits.basic.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    kernel.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits))
    kernel.AssignProcessToJobObject(job, int(process._handle))
    ctypes.WinDLL("ntdll").NtResumeProcess(wintypes.HANDLE(int(process._handle)))
    return lambda: kernel.CloseHandle(job)


class Server:
    def __init__(self, command: list[str], timeout: float, places: dict[str, str]):
        if not command:
            raise McpFailure("the --mcp command is empty")
        program = shutil.which(command[0]) or command[0]
        argv = [program, *(substitute(a, places) for a in command[1:])]
        # Windows runs .cmd files such as npx through cmd.exe, which reads & | < > ^ in an
        # argument that has no space as its own syntax. No shell=True is needed.
        if program.lower().endswith((".cmd", ".bat")):
            for before, after in zip(command[1:], argv[1:]):
                if before != after and " " not in after and set("&|<>^") & set(after):
                    raise McpFailure(f"unsafe to pass {after!r} to {command[0]}: set TEMP to a plain folder")
        self.timeout, self.next_id, self.modern = timeout, 0, False
        try:
            self.process = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                            start_new_session=os.name != "nt",
                                            creationflags=0x4 if os.name == "nt" else 0)  # CREATE_SUSPENDED
        except OSError as error:
            raise McpFailure(f"cannot start {command[0]!r}: {error}") from None
        self.release = _contain(self.process) if os.name == "nt" else None
        self.lines: queue.Queue = queue.Queue()
        self.log: deque[bytes] = deque(maxlen=5)  # the last lines the server wrote to stderr
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.log_reader = threading.Thread(target=self._read_log, daemon=True)
        self.reader.start()
        self.log_reader.start()

    def _read(self):
        try:
            for line in self.process.stdout:
                self.lines.put(line)
        finally:
            self.lines.put(None)

    def _read_log(self):
        while line := self.process.stderr.readline(10_000):  # a limit, in case a server never ends its line
            if line.strip():
                self.log.append(line)

    def fail(self, message: str) -> McpFailure:
        self.log_reader.join(0.5)  # a server that has just stopped may have left lines to read
        tail = [line.decode("utf-8", "replace").strip()[:200] for line in list(self.log)]
        return McpFailure("\n".join([message, *("  server stderr: " + line for line in tail)]))

    def send(self, message: dict):
        try:
            self.process.stdin.write(json.dumps({"jsonrpc": "2.0", **message}).encode() + b"\n")
            self.process.stdin.flush()
        except OSError:
            pass  # the server has gone; reading its output will say so

    def request(self, method: str, params: dict) -> dict:
        """The whole response, which holds "result" or "error"."""
        self.next_id += 1
        if self.modern:
            params = {**params, "_meta": {"io.modelcontextprotocol/protocolVersion": MODERN,
                                          "io.modelcontextprotocol/clientCapabilities": {},
                                          "io.modelcontextprotocol/clientInfo": CLIENT}}
        self.send({"id": self.next_id, "method": method, "params": params})
        deadline, stopped = time.monotonic() + self.timeout, f"the server stopped before it answered {method}"
        while True:
            left = deadline - time.monotonic()
            try:
                line = self.lines.get(timeout=min(1, max(0, left)))
            except queue.Empty:
                if self.process.poll() is not None:  # something it started may keep its output open
                    raise self.fail(stopped) from None
                if left > 1:
                    continue
                raise self.fail(f"the server did not answer {method} within {self.timeout:g} seconds "
                                "(--timeout changes the limit)") from None
            if line is None:
                raise self.fail(stopped)
            try:
                message = json.loads(line.decode("utf-8", "replace"))
            except ValueError:
                continue  # not allowed on stdout, but some servers log there
            if not isinstance(message, dict):
                continue
            if "method" in message:
                if "id" in message:  # a request from the server
                    answer = {"result": {}} if message["method"] == "ping" else \
                             {"error": {"code": -32601, "message": "not supported"}}
                    self.send({"id": message["id"], **answer})
            elif message.get("id") == self.next_id:
                return message

    def open(self):
        answer = self.request("initialize", {"protocolVersion": LEGACY, "capabilities": {}, "clientInfo": CLIENT})
        if "error" in answer:
            self.modern = True
        else:
            self.send({"method": "notifications/initialized"})

    def tools(self) -> list[dict]:
        found, params = [], {}
        for _ in range(100):
            answer = self.request("tools/list", params)
            if "error" in answer:
                raise self.fail(f"the server would not list its tools: {answer['error'].get('message')}")
            found += answer["result"].get("tools", [])
            cursor = answer["result"].get("nextCursor")
            if not cursor:
                break
            params = {"cursor": cursor}
        return found

    def call(self, tool: str, arguments: dict) -> str:
        answer = self.request("tools/call", {"name": tool, "arguments": arguments})
        if "error" in answer:
            raise ToolError(str(answer["error"].get("message")))
        result = answer.get("result") or {}
        if result.get("resultType", "complete") != "complete":
            raise ToolError(f"the tool did not finish: {result['resultType']}")
        parts = []
        for item in result.get("content") or []:
            if item.get("type") == "text":
                parts.append(item.get("text", ""))
            elif item.get("type") == "resource":
                parts.append((item.get("resource") or {}).get("text", ""))
        if not parts and result.get("structuredContent") is not None:
            parts.append(json.dumps(result["structuredContent"]))
        text = "\n".join(parts)
        if result.get("isError"):
            raise ToolError(text)
        return text

    def close(self):
        """Close its input and wait, as the spec says; then end it and everything it started."""
        try:
            try:
                self.process.stdin.close()
            except OSError:
                pass
            try:
                self.process.wait(2)
            except subprocess.TimeoutExpired:
                pass
        finally:
            if os.name == "nt":
                self.release()
            else:
                try:
                    os.killpg(self.process.pid, signal.SIGKILL)
                except (ProcessLookupError, PermissionError):
                    pass
            self.process.kill()
            self.process.wait()
            for reader, stream in ((self.reader, self.process.stdout), (self.log_reader, self.process.stderr)):
                reader.join(2)
                if not reader.is_alive():
                    stream.close()


class McpReader:
    """``read(text, request)`` for check(), answered by one tool of an MCP server."""

    def __init__(self, command: str, tool: str, arguments: dict, suffix: str = ".txt", timeout: float = 60):
        self.command, self.tool, self.arguments = split_command(command), tool, arguments
        self.suffix, self.timeout = suffix, timeout
        self.open: dict[str, tuple] = {}  # document text -> (server, folder, places)
        self.errors: list[str] = []
        used = json.dumps(arguments) + command
        if "{file}" not in used and "{dir}" not in used:
            raise McpFailure("neither {file} nor {dir} is used, so the server would never see the test document")

    def _start(self, text: str):
        folder = tempfile.TemporaryDirectory(prefix="halfread-", ignore_cleanup_errors=True)
        directory = os.path.realpath(folder.name)  # some servers refuse short or linked paths
        path = Path(directory, "contract" + self.suffix)
        path.write_text(text, encoding="utf-8", newline="\n")
        places = {"{dir}": directory, "{file}": str(path)}
        try:
            server = Server(self.command, self.timeout, places)
        except BaseException:
            folder.cleanup()
            raise
        self.open[text] = server, folder, places  # from here close() ends it
        server.open()
        tools = server.tools()
        if self.tool not in [t.get("name") for t in tools]:
            offered = "\n".join(f"  {t.get('name')}({', '.join(t.get('inputSchema', {}).get('properties', {}))})"
                                for t in tools)
            raise McpFailure(f"the server has no tool {self.tool!r}. It offers:\n{offered or '  no tools'}")
        return self.open[text]

    def __call__(self, text: str, request: str) -> str:
        server, _, places = self.open.get(text) or self._start(text)
        try:
            return server.call(self.tool, substitute(self.arguments, {**places, "{request}": request}))
        except ToolError as error:
            self.errors.append(str(error))
            raise

    def close(self):
        while self.open:
            server, folder, _ = self.open.popitem()[1]
            try:
                server.close()
            finally:
                folder.cleanup()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
