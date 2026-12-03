// node --test   (or npm test). No internet needed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadEngine } from "../lib/load.mjs";

const AG = loadEngine();
const data = (f) => JSON.parse(fs.readFileSync(new URL("../data/" + f, import.meta.url)));

test("India AQI follows CPCB's PM2.5 breakpoints", () => {
  for (const [aqi, pm25] of [[50, 30], [100, 60], [200, 90], [300, 120], [400, 250]]) assert.equal(AG.aqiOf(pm25, null), aqi);
  assert.equal(AG.aqiOf(45, null), 75); // halfway between 30 (50) and 60 (100)
  assert.equal(AG.aqiOf(40, 300), 250); // PM10 decides when it is worse
  assert.equal(AG.aqiOf(2000, null), 500); // capped
});

test("US AQI and the conversions back to PM2.5", () => {
  assert.equal(AG.usOf(9), 50);
  assert.equal(AG.usOf(35.4), 100);
  assert.equal(AG.usOf(55.4), 150);
  assert.ok(Math.abs(AG.fromUs(100) - 35.4) < 0.01);
  assert.ok(Math.abs(AG.fromIn(100) - 60) < 0.01);
});

test("visibility: 3.912 / (0.013 + 0.005 × PM2.5) km", () => {
  assert.ok(Math.abs(AG.visKm(0) - 3.912 / 0.013) < 1e-9);
  assert.ok(Math.abs(AG.visKm(185) - 3.912 / (0.013 + 0.005 * 185)) < 1e-9);
  assert.equal(AG.kmText(185).s, "4.2 km");
});

test("room: indoor PM2.5 and the clean air needed agree with each other", () => {
  const vol = 12 * 14 * 10 * AG.FT3, out = 185, L = 1;
  const need = AG.needCadr(out, L, vol, 35);
  assert.ok(Math.abs(AG.indoor(out, L, need, vol) - 35) < 1e-9); // that much CADR gives exactly the target
  const r = AG.roomCalc({ ...AG.ROOM_DEFAULT, L: 12, W: 14, ceil: 10, seal: "avg", lvl: 4 });
  assert.equal(r.out, 185); // Very Poor with no city saved: middle of the band
  assert.equal(r.need, Math.ceil(Math.max(need, 2 * vol) / 10) * 10); // at least 2 air changes an hour, rounded up to 10
  assert.ok(r.picks.length > 0 && r.picks.every((p) => p.x.fit));
});

test("room: clean air needs no purifier", () => {
  const r = AG.roomCalc({ ...AG.ROOM_DEFAULT, lvl: 0 });
  assert.equal(r.need, 0);
  assert.equal(r.headline, "No purifier needed");
});

test("5-year cost = price + 5 × (electricity + filters)", () => {
  const m = AG.model("mijia-4-compact"), u = { hours: 12, months: 6, rate: 8, speed: "mid", lvl: 0 };
  const c = AG.runCost(m, u), hours = 12 * 30.4 * 6;
  const elec = (m.wMid * hours * 8) / 1000;
  assert.ok(Math.abs(c.lo - (m.price + 5 * (elec + (hours / m.filterHours) * m.filterPrice))) < 1e-6);
  assert.ok(c.hi >= c.lo);
});

test("every purifier has its numbers and at least one source", () => {
  const fields = ["price", "cadr", "wMax", "wMid", "wSleep", "filterPrice", "filterHours"];
  const ids = new Set();
  for (const m of data("purifiers.json")) {
    assert.ok(/^[a-z0-9-]+$/.test(m.id) && !ids.has(m.id), "unique id: " + m.id);
    ids.add(m.id);
    for (const f of fields) assert.ok(typeof m[f] === "number" && m[f] > 0, m.id + ": " + f);
    assert.ok((m.estimated || []).every((f) => typeof f === "string"), m.id + ": estimated is a list of field names");
    assert.ok(["claimed", "measured"].includes(m.dbSleepKind), m.id + ": dbSleepKind");
    assert.ok(m.sources.length > 0 && m.sources.every((s) => /^https?:\/\//.test(s.url) && s.text), m.id + ": sources");
  }
});

test("seasons are 12 monthly PM2.5 values per city", () => {
  for (const [city, row] of Object.entries(data("seasons.json").cities)) assert.ok(row.length === 12 && row.every((v) => typeof v === "number" && v >= 0), city);
});
