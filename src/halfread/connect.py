"""Connectors for LangChain and LlamaIndex retrievers.

halfread calls a reader as ``reader(text, request)``. Pass a function
``make(text)`` that builds your retriever from the document text, and
``langchain(make)`` or ``llama_index(make)`` returns a reader halfread
can check.

A top-k retriever returns only a few chunks, so asking for ``all`` will
usually come back SILENT. That's what halfread is for: it shows where a
reader hands over part of a document without saying so, so you can tell
the AI how much it was given.
"""
from __future__ import annotations

from collections.abc import Callable, Iterable
from functools import lru_cache
from typing import Any

CACHE_SIZE = 8


def _check_make(make: Any) -> None:
    if not callable(make):
        raise TypeError(f"make must be callable, got {type(make).__name__}")


def _text_from_langchain(item: Any) -> str:
    if isinstance(item, str):
        return item
    content = getattr(item, "page_content", None)
    if isinstance(content, str):
        return content
    raise TypeError(
        f"LangChain retriever returned {type(item).__name__}, expected a str or Document with str .page_content"
    )


def _text_from_llamaindex(item: Any) -> str:
    get_content = getattr(item, "get_content", None)
    if not callable(get_content):
        node = getattr(item, "node", None)
        get_content = getattr(node, "get_content", None)
    if not callable(get_content):
        raise TypeError(
            f"LlamaIndex retriever returned {type(item).__name__}, expected a node with .get_content() or .node.get_content()"
        )
    content = get_content()
    if not isinstance(content, str):
        raise TypeError(f"get_content() must return str, got {type(content).__name__}")
    return content


def _join(items: Any, extract: Callable[[Any], str], single_check: Callable[[Any], bool]) -> str:
    if items is None:
        return ""
    if single_check(items):
        return extract(items)
    if isinstance(items, (bytes, bytearray, dict)) or not isinstance(items, Iterable):
        raise TypeError(f"retriever returned {type(items).__name__}, expected an iterable of results")
    parts = [extract(item) for item in items]
    return "\n\n".join(parts)


def langchain(make: Callable[[str], Any]) -> Callable[[str, str], str]:
    """Wrap a LangChain retriever factory ``make(text)`` as a halfread reader.

    The retriever is built once per document text and reused from a small
    bounded cache. Calls ``retriever.invoke(request)`` and joins each
    document's ``.page_content`` (or a plain ``str``) with a blank line.
    """
    _check_make(make)
    build = lru_cache(maxsize=CACHE_SIZE)(make)

    def read(text: str, request: str) -> str:
        retriever = build(text)
        invoke = getattr(retriever, "invoke", None)
        if not callable(invoke):
            raise TypeError(
                f"make(text) returned {type(retriever).__name__}, expected a LangChain retriever with .invoke()"
            )
        result = invoke(request)
        return _join(
            result,
            _text_from_langchain,
            lambda x: isinstance(x, str) or hasattr(x, "page_content"),
        )

    return read


def llama_index(make: Callable[[str], Any]) -> Callable[[str, str], str]:
    """Wrap a LlamaIndex retriever factory ``make(text)`` as a halfread reader.

    The retriever is built once per document text and reused from a small
    bounded cache. Calls ``retriever.retrieve(request)`` and joins each
    node's ``.get_content()`` (or ``.node.get_content()``) with a blank line.
    """
    _check_make(make)
    build = lru_cache(maxsize=CACHE_SIZE)(make)

    def read(text: str, request: str) -> str:
        retriever = build(text)
        retrieve = getattr(retriever, "retrieve", None)
        if not callable(retrieve):
            raise TypeError(
                f"make(text) returned {type(retriever).__name__}, expected a LlamaIndex retriever with .retrieve()"
            )
        result = retrieve(request)
        return _join(
            result,
            _text_from_llamaindex,
            lambda x: callable(getattr(x, "get_content", None))
            or callable(getattr(getattr(x, "node", None), "get_content", None)),
        )

    return read
