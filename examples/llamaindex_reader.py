"""Tiny local LlamaIndex retriever. No model, embedding, or API key.

Run with: halfread examples/llamaindex_reader.py:read
"""
import re

from llama_index.core.retrievers import BaseRetriever
from llama_index.core.schema import NodeWithScore, QueryBundle, TextNode

from halfread.connect import llama_index


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9.]+", text.lower()))


class TopKRetriever(BaseRetriever):
    def __init__(self, chunks: list[str], k: int = 3) -> None:
        super().__init__()
        self._chunks = chunks
        self._k = k

    def _retrieve(self, query_bundle: QueryBundle) -> list[NodeWithScore]:
        terms = _words(query_bundle.query_str)
        scored = [
            (len(terms & _words(chunk)), chunk)
            for chunk in self._chunks
        ]
        hits = [(score, chunk) for score, chunk in sorted(scored, key=lambda x: x[0], reverse=True) if score > 0]
        return [
            NodeWithScore(node=TextNode(text=chunk), score=float(score))
            for score, chunk in hits[: self._k]
        ]


def make(text: str) -> TopKRetriever:
    lines = [line for line in text.splitlines() if line.strip()]
    chunks = ["\n".join(lines[i : i + 5]) for i in range(0, len(lines), 5)]
    return TopKRetriever(chunks=chunks, k=3)


read = llama_index(make)
