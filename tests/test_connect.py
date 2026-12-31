import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src")]

from halfread import check  # noqa: E402
from halfread.connect import CACHE_SIZE, langchain, llama_index  # noqa: E402


class FakeDoc:
    def __init__(self, page_content):
        self.page_content = page_content


class FakeLangChain:
    def __init__(self, reply):
        self.reply = reply
        self.queries = []

    def invoke(self, query):
        self.queries.append(query)
        return self.reply


class FakeNode:
    def __init__(self, text):
        self._text = text

    def get_content(self):
        return self._text


class FakeNodeWrapper:
    def __init__(self, text):
        self.node = FakeNode(text)


class FakeLlamaIndex:
    def __init__(self, reply):
        self.reply = reply
        self.queries = []

    def retrieve(self, query):
        self.queries.append(query)
        return self.reply


class LangChainConnector(unittest.TestCase):
    def test_joins_documents_with_blank_line(self):
        reader = langchain(lambda text: FakeLangChain([FakeDoc("first"), FakeDoc("second")]))
        self.assertEqual(reader("doc", "q"), "first\n\nsecond")

    def test_accepts_single_document_or_str(self):
        self.assertEqual(langchain(lambda text: FakeLangChain(FakeDoc("only")))("doc", "q"), "only")
        self.assertEqual(langchain(lambda text: FakeLangChain("plain"))("doc", "q"), "plain")
        self.assertEqual(langchain(lambda text: FakeLangChain(["a", "b"]))("doc", "q"), "a\n\nb")

    def test_empty_returns_empty_string(self):
        self.assertEqual(langchain(lambda text: FakeLangChain([]))("doc", "q"), "")
        self.assertEqual(langchain(lambda text: FakeLangChain(None))("doc", "q"), "")

    def test_caches_retriever_per_text_with_bound(self):
        calls = []

        def make(text):
            calls.append(text)
            return FakeLangChain([FakeDoc(text)])

        reader = langchain(make)
        reader("doc-a", "q1")
        reader("doc-a", "q2")
        self.assertEqual(calls, ["doc-a"])

        for i in range(CACHE_SIZE + 2):
            reader(f"doc-{i}", "q")
        before = len(calls)
        reader("doc-a", "q3")
        self.assertEqual(len(calls), before + 1)

    def test_type_errors(self):
        with self.assertRaises(TypeError):
            langchain("not-callable")
        with self.assertRaises(TypeError):
            langchain(lambda text: object())("doc", "q")
        with self.assertRaises(TypeError):
            langchain(lambda text: FakeLangChain([123]))("doc", "q")
        with self.assertRaises(TypeError):
            langchain(lambda text: FakeLangChain(FakeDoc(123)))("doc", "q")
        with self.assertRaises(TypeError):
            langchain(lambda text: FakeLangChain(42))("doc", "q")


class LlamaIndexConnector(unittest.TestCase):
    def test_joins_nodes_with_blank_line(self):
        reader = llama_index(lambda text: FakeLlamaIndex([FakeNode("first"), FakeNodeWrapper("second")]))
        self.assertEqual(reader("doc", "q"), "first\n\nsecond")

    def test_accepts_single_node(self):
        self.assertEqual(llama_index(lambda text: FakeLlamaIndex(FakeNode("one")))("doc", "q"), "one")
        self.assertEqual(llama_index(lambda text: FakeLlamaIndex(FakeNodeWrapper("two")))("doc", "q"), "two")

    def test_empty_returns_empty_string(self):
        self.assertEqual(llama_index(lambda text: FakeLlamaIndex([]))("doc", "q"), "")
        self.assertEqual(llama_index(lambda text: FakeLlamaIndex(None))("doc", "q"), "")

    def test_caches_retriever_per_text(self):
        calls = []

        def make(text):
            calls.append(text)
            return FakeLlamaIndex([FakeNode(text)])

        reader = llama_index(make)
        reader("doc-a", "q1")
        reader("doc-a", "q2")
        self.assertEqual(calls, ["doc-a"])

    def test_type_errors(self):
        with self.assertRaises(TypeError):
            llama_index(123)
        with self.assertRaises(TypeError):
            llama_index(lambda text: object())("doc", "q")
        with self.assertRaises(TypeError):
            llama_index(lambda text: FakeLlamaIndex(["not-a-node"]))("doc", "q")
        with self.assertRaises(TypeError):
            llama_index(lambda text: FakeLlamaIndex([FakeNode(123)]))("doc", "q")


class WithCheck(unittest.TestCase):
    def test_partial_retriever_is_silent_on_all_and_told_on_missing(self):
        class FirstChunk:
            def __init__(self, text):
                self.chunk = "\n".join(text.splitlines()[:5])

            def invoke(self, request):
                if "9.99" in request:
                    return []
                return [FakeDoc(self.chunk)]

        results = {(r.request, r.long_document): r.verdict for r in check(langchain(FirstChunk), filler=20)}
        self.assertEqual(results[("all", False)], "silent")
        self.assertEqual(results[("Section 9.99", False)], "told")


if __name__ == "__main__":
    unittest.main()
