"""Tiny local LangChain retriever. No model, embedding, or API key.

Run with: halfread examples/langchain_reader.py:read
"""
import re

from langchain_core.documents import Document
from langchain_core.retrievers import BaseRetriever

from halfread.connect import langchain


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9.]+", text.lower()))


class TopKRetriever(BaseRetriever):
    chunks: list[str]
    k: int = 3

    def _get_relevant_documents(self, query: str, *, run_manager=None) -> list[Document]:
        terms = _words(query)
        scored = [
            (len(terms & _words(chunk)), chunk)
            for chunk in self.chunks
        ]
        hits = [chunk for score, chunk in sorted(scored, key=lambda x: x[0], reverse=True) if score > 0]
        return [Document(page_content=chunk) for chunk in hits[: self.k]]


def make(text: str) -> TopKRetriever:
    lines = [line for line in text.splitlines() if line.strip()]
    chunks = ["\n".join(lines[i : i + 5]) for i in range(0, len(lines), 5)]
    return TopKRetriever(chunks=chunks, k=3)


read = langchain(make)
