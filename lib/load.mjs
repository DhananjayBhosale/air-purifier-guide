// Runs engine.js (written for the browser) in Node with the data in data/, and returns its functions (window.AG).
// Nothing is fetched unless you call getAir(); the room and cost maths work offline.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const json = (f) => JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8"));

export function loadEngine({ search = "", pm = null } = {}) {
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() };
  const wording = json("wording.json");
  const window = {
    AGDATA: {
      D: {
        naqi: json("india-aqi.json").bands,
        cities: json("cities.json").cities,
        season: json("seasons.json").cities,
        seasonYear: json("seasons.json").year,
        models: json("purifiers.json"),
        /* data.gov.in key for the CPCB feed: only needed if the site's own feed is down. Free at data.gov.in. */
        cpcb: process.env.DATA_GOV_KEY || "",
      },
      air: wording,
      products: {},
    },
  };
  const ctx = vm.createContext({ window, localStorage, location: { search, hostname: "" }, navigator: {}, URLSearchParams, URL, Blob, Intl, fetch, AbortSignal, setTimeout, clearTimeout, console });
  vm.runInContext(fs.readFileSync(path.join(root, "engine.js"), "utf8"), ctx, { filename: "engine.js" });
  /* pm: an outdoor PM2.5 to size the room for, as if the Air page had just shown it (the site keeps it as "ag-place"). */
  if (pm != null) localStorage.setItem("ag-place", JSON.stringify({ v: 2, name: "Your air", lat: 1, lon: 1, pm, band: window.AG.pmBand(pm), at: Date.now() }));
  return window.AG;
}
