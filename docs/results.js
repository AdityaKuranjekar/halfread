// The results page: filter by tool, or order by facts found. The rows are already in the page, so it works without JavaScript.
// Pure helpers are exported for the tests; the page code runs only in a browser. Run: node --test tests/test_results.mjs

export function rate(row) {
  return Number(row.dataset.found) / Number(row.dataset.total);
}

// The rows to show: those of one tool group (or all), in the order asked for. Sorting is stable, so ties keep date order.
export function pick(rows, tool = "all", order = "date") {
  const shown = rows.filter((row) => tool === "all" || row.dataset.group === tool);
  return order === "found" ? shown.sort((a, b) => rate(b) - rate(a)) : shown.sort((a, b) => rows.indexOf(a) - rows.indexOf(b));
}

if (typeof document !== "undefined") {
  const body = document.getElementById("rows");
  const all = [...body.rows];
  const tool = document.getElementById("tool");
  const order = document.getElementById("order");
  const none = document.getElementById("none");

  function show() {
    const chosen = pick(all, tool.value, order.value);
    all.forEach((row) => { row.hidden = true; });
    chosen.forEach((row) => { row.hidden = false; body.append(row); });
    none.textContent = chosen.length ? "" : "No runs for this tool yet.";
  }

  tool.addEventListener("change", show);
  order.addEventListener("change", show);
}
