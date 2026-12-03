// Refreshes this repo from the Air Purifier Guide's source (the build folder of the live site).
// Usage: node tools/export.mjs <path to the guide's build folder, the one that holds js/engine.js>
// It copies js/engine.js unchanged and writes the data the engine uses to data/*.json.
// Shop links lose their affiliate tag and the data.gov.in key is left out (get your own; see README).
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const src = process.argv[2];
if (!src || !fs.existsSync(path.join(src, "js/engine.js"))) {
  console.error("Usage: node tools/export.mjs <guide build folder containing js/engine.js>");
  process.exit(1);
}
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ctx = { window: {}, console };
vm.createContext(ctx);
for (const f of ["js/data.js", "js/data-more.js"]) vm.runInContext(fs.readFileSync(path.join(src, f), "utf8"), ctx, { filename: f });
const A = ctx.window.AGDATA, D = A.D;

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const untag = (u) => {
  try {
    const x = new URL(u);
    x.searchParams.delete("tag");
    return x.toString().replace(/\?$/, "");
  } catch { return u; }
};
const sources = (html) => [...String(html || "").matchAll(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g)].map((m) => ({ text: decode(m[2].replace(/<[^>]+>/g, "")), url: untag(decode(m[1])) }));

/* The numbers the engine reads, in the order of the live site. Shop and photo fields are site-only. */
const KEEP = ["id", "name", "band", "pick", "unavailable", "price", "cadr", "cadrSleep", "hchoCadr", "dbSleep", "dbSleepKind", "dbSleepMeasured", "wMax", "wMid", "wSleep", "filterPrice", "filterHours", "carbonInside", "filterNote", "estimated"];
const purifiers = D.models.map((m) => {
  const o = {};
  for (const k of KEEP) if (m[k] !== undefined) o[k] = m[k];
  o.specs = Object.fromEntries((A.products[m.id]?.specs || []).map(([k, v]) => [decode(k), decode(String(v).replace(/<[^>]+>/g, ""))]));
  o.sources = sources(A.products[m.id]?.sources);
  return o;
});

const write = (name, value) => fs.writeFileSync(path.join(root, "data", name), JSON.stringify(value, null, 2) + "\n");
write("purifiers.json", purifiers);
write("india-aqi.json", { note: "CPCB National AQI breakpoints: [AQI top, PM2.5 top, PM10 top, band, health note]. PM in µg/m³, 24-hour averages.", bands: D.naqi });
write("cities.json", { note: "The quick list of places: [name, latitude, longitude]. Any town in India works on the site; these are the ones search knows before the station list loads.", cities: D.cities });
write("seasons.json", { note: "Monthly average PM2.5 (µg/m³), January to December, by city. Source: IQAir.", year: D.seasonYear, cities: D.season });
write("wording.json", { verdicts: A.air.verdicts, visibility: A.air.visibility, cigNote: A.air.cigNote });
fs.copyFileSync(path.join(src, "js/engine.js"), path.join(root, "engine.js"));
console.log("engine.js copied; data/: " + purifiers.length + " purifiers, " + D.cities.length + " cities, " + Object.keys(D.season).length + " city seasons.");
