// Try the engine from the command line.
//   node examples/try.mjs aqi 185                 India AQI, US AQI, cigarettes and visibility for a PM2.5
//   node examples/try.mjs room 12x14 --pm 185     purifier size for a room (feet), with --ceiling 10 --seal tight|avg|leaky
//                                                 --budget 10000 --sensitive (target 25 instead of 35) --level 0-5 instead of --pm
//   node examples/try.mjs cost mijia-4-compact    5-year cost, with --hours 12 --months 6 --rate 8 --speed sleep|mid|max --level 0-5
//   node examples/try.mjs air Delhi               live air for a place (needs the internet)
//   node examples/try.mjs list                    the purifiers and their ids
import { loadEngine } from "../lib/load.mjs";

const [cmd, arg, ...rest] = process.argv.slice(2);
const opt = {};
for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) opt[rest[i].slice(2)] = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true;
const num = (v, d) => (v == null || v === true ? d : +v);

if (cmd === "aqi") {
  const AG = loadEngine(), pm = +arg;
  console.log(`PM2.5 ${pm} µg/m³ (24-hour average)
India AQI   ${AG.aqiOf(pm, null)} (${AG.BANDS6[AG.aqiBand(AG.aqiOf(pm, null))]})
US AQI      ${AG.usOf(pm)}
Cigarettes  ${(pm / 22).toFixed(1)} a day (Berkeley Earth's 22 µg/m³ = 1 cigarette)
WHO limit   ${(pm / 15).toFixed(1)}× (15 µg/m³)
You can see about ${AG.kmText(pm).s}`);
} else if (cmd === "room") {
  const [L, W] = String(arg || "12x14").split(/x/i).map(Number);
  const pm = opt.pm != null ? +opt.pm : null, AG = loadEngine({ pm });
  const S = { ...AG.ROOM_DEFAULT, L, W, ceil: num(opt.ceiling, 10), seal: opt.seal || "avg", budget: num(opt.budget, 0), sens: !!opt.sensitive, lvl: opt.level != null ? +opt.level : pm != null ? AG.pmBand(pm) : null };
  const r = AG.roomCalc(S);
  console.log(r.headline + "\n" + r.summary + "\n");
  for (const [k, v] of r.working) console.log(k.padEnd(30) + v);
  if (r.note) console.log("\n" + r.note);
  console.log("");
  for (const p of r.picks) { const c = r.card(p.x); console.log(`${p.labels.join(", ")}: ${p.x.m.name}\n   ${c.price} · ${c.line}\n   about ${c.inRoom} µg/m³ in the room (${c.bandName}) · ${c.ach}`); }
  console.log("\nAll purifiers:");
  for (const x of r.all) console.log("  " + r.status(x).padEnd(24) + x.m.name + " — " + x.m.cadr + " m³/h, room about " + Math.round(x.in) + " µg/m³");
} else if (cmd === "cost") {
  const AG = loadEngine(), v = AG.costView({ model: arg || "mijia-4-compact", hours: num(opt.hours, 12), months: num(opt.months, 6), rate: num(opt.rate, 8), lvl: num(opt.level, 3), speed: opt.speed || "mid" });
  console.log(`${v.m.name}
5 years      ${v.five}
Buy          ${v.buy}
Filters      ${v.filters} (${v.filterCount.text})
Electricity  ${v.electricity} (${v.month}); ${v.watts}
${v.filterLine}

Others in this budget, cheapest over 5 years first:`);
  for (const p of v.peers) console.log("  " + (p.on ? "→ " : "  ") + p.m.name + ": " + p.range);
} else if (cmd === "air") {
  const AG = loadEngine();
  await AG.stations(); /* the site waits 9 s at most for the station list; here we wait for it */
  const place = (await AG.candidates(arg || "Delhi"))[0];
  if (!place) { console.log("No such place."); process.exit(1); }
  const a = await AG.getAir(place);
  if (!a) { console.log("Neither CPCB nor Open-Meteo answered."); process.exit(1); }
  console.log(`${place.name}: India AQI ${a.aqi} (${a.bandName}), PM2.5 ${Math.round(a.d25)}
${a.cigs.text} a day · ${a.who} the WHO limit · you can see about ${a.km.s}
Do you need a purifier? ${a.verdict.join(" ")}
Source: ${a.source}`);
  for (const [k, v] of a.facts.slice(2)) console.log(k + ": " + v);
  process.exit(0);
} else if (cmd === "list") {
  for (const m of loadEngine().models) console.log(m.id.padEnd(22) + m.name + " — ₹" + m.price + ", " + m.cadr + " m³/h");
} else {
  console.log("Usage: node examples/try.mjs aqi <pm2.5> | room <L>x<W> [--pm N] | cost <purifier id> | air <place> | list");
}
