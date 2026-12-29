function pageText(items) {
  let text = "", previous;
  for (const item of items) {
    if (item.str) {
      if (previous && !text.endsWith("\n")) {
        const [, , , , x, y] = item.transform;
        const height = Math.max(previous.height, item.height);
        if (Math.abs(y - previous.transform[5]) > height * 0.6) text += "\n";
        else if (x - previous.transform[4] - previous.width > height * 0.15 &&
                 !/\s$/.test(text) && !/^\s/.test(item.str)) text += " ";
      }
      text += item.str;
      previous = item;
    }
    if (item.hasEOL) text += "\n";
  }
  return text.trim().normalize("NFC");
}

export async function fromPdf(arrayBuffer, progress = () => {}, signal) {
  const { getDocument, GlobalWorkerOptions } = await import("./pdfjs/pdf.min.mjs");
  GlobalWorkerOptions.workerSrc = new URL("./pdfjs/pdf.worker.min.mjs", import.meta.url).href;
  signal?.throwIfAborted();
  const task = getDocument({ data: arrayBuffer, isEvalSupported: false });
  const pages = [];
  let text = "";
  try {
    const doc = await task.promise;
    for (let n = 1; n <= doc.numPages; n++) {
      signal?.throwIfAborted();
      progress(n, doc.numPages);
      if (n > 1) text += "\n\n";
      pages.push(text.length);
      try {
        const page = await doc.getPage(n);
        text += pageText((await page.getTextContent()).items);
        page.cleanup();
      } catch { /* one bad page stays empty, and the reader is told it could not be searched */ }
      if (n % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error.name === "PasswordException") throw new Error("This PDF is password-protected. Choose a copy without a password.");
    throw new Error("We can't open this PDF. It may be damaged.", { cause: error });
  } finally {
    await task.destroy();
  }
  if (!text.trim()) throw new Error("This PDF is a picture of the pages. We can't read words in it.");
  return { text, pages };
}
