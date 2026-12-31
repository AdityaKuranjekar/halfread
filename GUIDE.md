# Developer guide

How to check your own document reader with halfread. The [README](README.md) says what it is and shows what we found.

- [Check your own reader](#check-your-own-reader)
- [Check with your own document](#check-with-your-own-document)
- [Add it to your build](#add-it-to-your-build)
- [Check an MCP server](#check-an-mcp-server)
- [Develop](#develop)

## Check your own reader

Install it first. You need Python 3.10 or newer, and nothing else.

```
pip install git+https://github.com/AdityaKuranjekar/halfread
```

Start with a working sample. The first command creates `my_reader.py` and leaves any existing file untouched.

```
halfread --init
halfread my_reader.py:read
```

The sample returns the whole document for `all` and explains that it cannot look up sections. Replace the sample call with your own function and run the second command again. Return what your AI would see. For example, your file could look like this.

```python
# my_reader.py
from my_app import get_section

def read(text, request):
    return get_section(text, request)
```

If your function takes a file path, write `def read(path, request):` and add `--path`. If it finds sections by `#` headings, add `--markdown`. For a class, create the object inside `read` and call its method there.

| Option | Use it when |
|---|---|
| `--path` | your function takes a file path instead of the text |
| `--markdown` | your reader finds sections by `#` headings |
| `--json` | another program will read the result |
| `--report FILE.html` | you want a picture of which lines came back |
| `--document FILE` | you want to check with your own .txt or .md file |

Each request ends in one of three ways:

- **ok**: everything asked for was handed over. Extra text is allowed and counted, so a reader that always returns the whole file is ok until it cuts a long one.
- **told**: it was not, but the reply says so. A raised error, "not found" or "characters 1 to 24000 of 89403" are all fine.
- **SILENT**: wrong or partial text, and nothing that says so. The command exits with 1, so it can fail a build.

If no request at all gets the right text, it exits with 2. That usually means the function was called the wrong way. It also exits with 2 if your function cannot be loaded.

halfread brings its own invented contract. No line in it repeats, so it can see exactly which lines your reader returned. One section number does: 2.01 is in an article and again in an exhibit at the end. A reader that returns only one of the two, and does not say there is another, is SILENT.

## Check with your own document

```
halfread my_reader.py:read --document contract.txt
```

halfread looks for numbered (5. or 5.2), ARTICLE and `#` headings. It asks for "all", up to 10 sections, and one section that does not exist. A reader that returns the whole file for that last one, with no "not found", is SILENT. It only picks a section when it can tell where it starts and ends, and says how many headings it skipped. If fewer than two are certain, it exits with 2.

The file must be UTF-8 and under 1,000,000 characters. This works with `--path`, `--markdown`, `--json` and `--mcp`. Your reader gets your text. With `--path` or `--mcp` it is written to a temporary file, which is deleted afterwards.

## Add it to your build

On GitHub Actions, add these steps to a workflow:

```yaml
- uses: actions/checkout@v7
- uses: actions/setup-python@v7
  with:
    python-version: "3.14"
# install your own project here, if your reader imports it
- uses: AdityaKuranjekar/halfread@v0.5.0
  with:
    reader: my_reader.py:read
    options: --markdown   # leave out if you need no options
```

The step fails when halfread exits with 1 or 2, and the results appear in the run's summary. It uses the `python` that is already set up, so your reader can import your own packages.

Anywhere else, install it without cloning and run the same command:

```
pip install git+https://github.com/AdityaKuranjekar/halfread
```

## Check an MCP server

If your AI reads documents through an [MCP](https://modelcontextprotocol.io) server, you can check it without writing any code. Install halfread as above, then give it the command that starts your server, the tool to call, and the tool's arguments. `some-server` and `read_section` stand for yours:

```
halfread --mcp "npx -y some-server@1.0.0 {dir}" --tool read_section --arg "path={file}" --arg "section={request}"
```

halfread writes its invented contract into a temporary folder, starts your server, calls the tool once for each request, then stops the server and deletes the folder. It fills in three placeholders, so type them as they are:

| Placeholder | halfread puts in |
|---|---|
| `{dir}` | the temporary folder, for servers that must be told which folder they may read |
| `{file}` | the contract inside that folder |
| `{request}` | what is asked for, such as `all` or `Section 9.07` |

Give one `--arg name=value` for each argument of the tool. The value is sent as text. For a number, `true` or a list, write `:=` and JSON, such as `--arg limit:=100`. If you do not know the tool's name, type any name and halfread lists the tools your server offers.

Results read as above. An error from the tool counts as **told**. halfread exits with 2, and no verdict, if the server does not start, stops, or takes more than 60 seconds to answer (`--timeout` changes that). Add `--markdown` if your tool finds sections by `#` headings.

It only works with servers that run on your computer and talk over stdio, not ones reached by a web address. It runs the command you give it, with your permissions. A tool that has no argument for choosing a section can only be asked for the same thing every time, so most of the requests say little about it.

## Let your AI search with halfread

`halfread --serve --root FOLDER` starts an MCP server with two tools.

| Tool | What it does |
|---|---|
| `check_not_found` | Searches the whole file for your words and for related words. Returns the places, the words it tried, and anything it couldn't read. |
| `read_lines` | Returns up to 200 lines, and says which lines they are and how many there are in total. |

It opens only files inside `FOLDER`. For PDFs, install the `pdf` extra. The related words are in [`words.json`](src/halfread/words.json). They're a short list, so a missing match never proves that something isn't in the document.

## Check a LangChain or LlamaIndex retriever

`halfread.connect` has `langchain(make)` and `llama_index(make)`. `make(text)` must build your retriever from the text and return it. Try the examples, which need no model or key.

```sh
pip install langchain-core
halfread examples/langchain_reader.py:read
```

## Develop

```
python -m unittest discover -s tests
node --test tests/test_page.mjs tests/test_own_page.mjs tests/test_home_page.mjs
```

The checker is tested too. `tests/test_fuzz.py` damages or restyles correct replies in 4,000 random ways where the right verdict is known. If one fails, it prints the seed so you can replay it. A full check must also finish within 2 seconds.

The pages are plain HTML and JavaScript in `docs/`. The first one copies the Swarms lookup rules, and `tools/check_parity.py` compares it with the real Python code.
