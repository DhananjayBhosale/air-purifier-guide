/* Air Purifier Guide engine for the design concepts: every number the live site shows, with no DOM code.
   The formulas, data sources, cache keys and wording are ported from the live page scripts (16 Nov 2026).
   Load data.js first. Exposes window.AG. One change from live: a ₹0 electricity rate stays 0 (live turns it into ₹8). */
(() => {
  "use strict";
  const A = window.AGDATA, D = A.D;

  /* ---------- small helpers ---------- */
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  /* Prices and floor areas are integers, in the Indian 3/2 digit grouping.
     This avoids waking ICU on the critical path. Keep the native formatter for
     fractional/non-finite values and -0, preserving the old API's full output. */
  let numberFormat;
  const formatNumber = (n) => {
    if (!Number.isSafeInteger(n) || Object.is(n, -0)) return (numberFormat || (numberFormat = new Intl.NumberFormat("en-IN"))).format(n);
    const s = String(Math.abs(n)), cut = s.length - 3;
    return (n < 0 ? "-" : "") + (cut > 0 ? s.slice(0, cut).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + s.slice(cut) : s);
  };
  const rupees = (n) => "₹" + formatNumber(Math.round(n));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const est = (m, f) => ((m.estimated || []).includes(f) ? " (est.)" : "");
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const median = (a) => { const v = a.filter((x) => x != null && x >= 5).sort((x, y) => x - y); return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : null; };
  const hr = (h) => (h % 12 || 12) + (h < 12 ? " AM" : " PM");
  const km = (a, b, c, d) => { const R = Math.PI / 180, x = Math.sin(((c - a) * R) / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin(((d - b) * R) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  let timeFormat;
  const clock = (iso) => { const t = Date.parse(iso); return t ? (timeFormat || (timeFormat = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }))).format(new Date(t)) : ""; };
  const stationName = (name) => name.replace(/\s+-\s+[^-]+$/, "").trim();
  const modelShort = (m) => m.name.replace(/\s*\(.*\)\s*$/, "").replace(/\s*Smart Air Purifier\s*/i, " ").replace(/\s*Air Purifier\s*/i, " ").replace(/\s+/g, " ").trim();
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* ---------- scales ---------- */
  const BANDS6 = ["Good", "Satisfactory", "Moderate", "Poor", "Very Poor", "Severe"];
  const MID = [15, 45, 75, 105, 185, 300];
  const PMTOP = [30, 60, 90, 120, 250, 1e9];
  const pmBand = (pm) => PMTOP.findIndex((t) => pm <= t);
  const sub = (v, col) => { let lo = 0, loI = 0; for (const b of D.naqi) { if (v <= b[col]) return Math.round(loI + ((b[0] - loI) * (v - lo)) / (b[col] - lo)); lo = b[col]; loI = b[0]; } return 500; };
  const aqiOf = (pm25, pm10) => Math.min(500, Math.max(sub(pm25, 1), pm10 == null ? 0 : sub(pm10, 2)));
  const aqiBand = (aqi) => { for (let i = 0; i < D.naqi.length; i++) if (aqi <= D.naqi[i][0]) return i; return D.naqi.length - 1; };
  const US = [[50, 0, 9], [100, 9.1, 35.4], [150, 35.5, 55.4], [200, 55.5, 125.4], [300, 125.5, 225.4], [500, 225.5, 325.4]];
  const fromUs = (a) => { let loI = 0; for (const [top, lo, hi] of US) { if (a <= top) return lo + ((hi - lo) * (a - loI)) / (top - loI); loI = top + 1; } return 325 + (a - 500); };
  const fromIn = (a) => { let lo = 0, loI = 0; for (const b of D.naqi) { if (a <= b[0]) return lo + ((b[1] - lo) * (a - loI)) / (b[0] - loI); lo = b[1]; loI = b[0]; } return 380; };
  const usOf = (pm) => { let loI = 0; for (const [top, l, hi] of US) { if (pm <= hi) return Math.round(loI + ((top - loI) * (pm - l)) / (hi - l)); loI = top + 1; } return 500; };
  /* Where a PM2.5 value sits on the live site's rulers (square-root scale to 300), 0..100. */
  const rulerAt = (pm) => Math.sqrt(Math.min(300, pm) / 300) * 100;

  /* ---------- how far you can see ---------- */
  const extinction = (pm) => 0.013 + 0.005 * Math.max(0, pm);
  const visKm = (pm) => 3.912 / extinction(pm);
  function kmText(pm) {
    const v = visKm(pm);
    if (v < 1) { const m = Math.round(v * 20) * 50; return { n: String(m), u: "m", s: m + " m" }; }
    const n = v < 10 ? v.toFixed(1) : v < 50 ? String(Math.round(v)) : String(Math.round(v / 5) * 5);
    return { n, u: "km", s: n + " km" };
  }
  /* Which of the skyline distances (9, 5, 2.5, 1.2 km, 400 m) are lost in the haze. */
  const LAYERS = [9, 5, 2.5, 1.2, 0.4];
  const hiddenLayers = (pm) => LAYERS.filter((d) => Math.exp(-extinction(pm) * d) < 0.02);
  const visibilityHtml = (pm) => { const kx = extinction(pm), k = kmText(pm); return [A.air.visibility[0], "Here: 0.013 + 0.005 × " + Math.round(pm) + " = " + kx.toFixed(3) + " per km, so 3.912 ÷ " + kx.toFixed(3) + " ≈ " + k.s + ".", A.air.visibility[1]]; };

  /* ---------- places and live data (CPCB via data.gov.in, Open-Meteo) ---------- */
  const ALIAS = { "bangalore": "bengaluru", "gurgaon": "gurugram", "bombay": "mumbai", "calcutta": "kolkata", "madras": "chennai", "allahabad": "prayagraj", "mysore": "mysuru", "trivandrum": "thiruvananthapuram", "banaras": "varanasi", "benares": "varanasi", "new delhi": "delhi", "vizag": "visakhapatnam", "baroda": "vadodara", "pondicherry": "puducherry", "goa": "panaji (goa)", "panaji": "panaji (goa)", "cochin": "kochi" };
  const norm = (s) => { const t = String(s).trim().toLowerCase().replace(/\s+/g, " "); return ALIAS[t] || t; };
  const CPCB = "https://api.data.gov.in/resource/3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69?format=json&limit=1000&api-key=";
  const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : null; };
  const isoIST = (t) => { const m = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2})/.exec(t || ""); return m ? m[3] + "-" + m[2] + "-" + m[1] + "T" + m[4] + ":" + m[5] + ":00+05:30" : ""; };
  async function feed(pol, fields) {
    let all = [];
    for (let off = 0; off < 3000; off += 1000) {
      const r = await fetch(CPCB + encodeURIComponent(D.cpcb) + "&offset=" + off + "&filters%5Bpollutant_id%5D=" + encodeURIComponent(pol) + "&fields=" + fields, { signal: limit(12000) });
      if (!r.ok) throw new Error("http " + r.status);
      const j = await r.json();
      if (!Array.isArray(j.records)) throw new Error(j.error || "no records");
      all = all.concat(j.records);
      if (all.length >= (+j.total || 0) || j.records.length < 1000) break;
    }
    return all;
  }
  /* A request that gives up after ms (older browsers without AbortSignal.timeout simply wait). */
  const limit = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
  /* The site's own copy of the feed (worker/air.ts): one small file, kept at the edge, refreshed every 15 minutes. */
  const SITE_FEED = "https://dhananjaytech.com/apps/air-purifier-guide/api/stations";
  async function fromSite() {
    const r = await fetch(SITE_FEED, { signal: limit(10000) });
    if (!r.ok) throw new Error("http " + r.status);
    const j = await r.json();
    const stations = (Array.isArray(j.stations) ? j.stations : []).filter((s) => Array.isArray(s) && s[0] && s[3] != null && s[4] != null && s[7] != null);
    if (stations.length < 20) throw new Error("too few stations");
    return { at: +j.fetched || Date.now(), stations };
  }
  /* The site's copy first; if it cannot answer, the data.gov.in feed itself. */
  const fetchStations = () => fromSite().catch(() => fromFeed());
  async function fromFeed() {
    const [p25, p10] = await Promise.all([feed("PM2.5", "station,city,state,latitude,longitude,last_update,avg_value,max_value,min_value"), feed("PM10", "station,avg_value").catch(() => [])]);
    const pm10 = new Map(p10.map((r) => [r.station, num(r.avg_value)]));
    const stations = p25.map((r) => [r.station, r.city || "", r.state || "", num(r.latitude), num(r.longitude), isoIST(r.last_update), num(r.max_value), num(r.avg_value), pm10.get(r.station) ?? null, num(r.min_value)]).filter((s) => s[0] && s[3] != null && s[4] != null && s[7] != null);
    if (stations.length < 20) throw new Error("too few stations");
    return { at: Date.now(), stations };
  }
  /* For a few minutes each hour the feed lists only part of the country (a full list has about 375 stations), and a
     city with stations then falls back to a model estimate that reads far too low. A short list is kept for 3 minutes
     instead of 30, never replaces a full list under 3 hours old, and is asked for again after a minute. */
  const FULL = 200, isFull = (s) => !!s && s.stations.length >= FULL;
  async function loadStations() {
    const kept = load("ag-cpcb2"), ok = kept && Array.isArray(kept.stations), age = ok ? Date.now() - kept.at : Infinity;
    if (age < (isFull(kept) ? 30 : 3) * 60000) return kept;
    try {
      const got = await fetchStations();
      if (!isFull(got) && isFull(kept) && age < 180 * 60000) return kept;
      keep("ag-cpcb2", got); return got;
    } catch (e) { if (ok && age < 180 * 60000) return kept; throw e; }
  }
  let stationsP = null;
  const stations = (force) => {
    if (force) stationsP = null;
    if (!stationsP) { const p = (stationsP = loadStations().catch(() => null)); p.then((s) => { if (!isFull(s)) setTimeout(() => { if (stationsP === p) stationsP = null; }, 60000); }); }
    return stationsP;
  };
  /* What the page waits for: the station list, or after 9 s a kept list under 3 hours old, or none (then the Open-Meteo
     estimate is shown and the page asks again once the list arrives; see core.js loadAir). r.late says it gave up. */
  const WAIT = 9000;
  let soonFor = null, soonAt = 0; /* the 9 s run once per request for the list, however many steps wait on it */
  async function stationsSoon() {
    const p = stations();
    if (soonFor !== p) { soonFor = p; soonAt = Date.now(); }
    let late = false;
    const timer = new Promise((ok) => setTimeout(() => { late = true; const k = load("ag-cpcb2"); ok(k && Array.isArray(k.stations) && Date.now() - k.at < 180 * 60000 ? k : null); }, Math.max(0, WAIT - (Date.now() - soonAt))));
    const sts = await Promise.race([p, timer]);
    return { sts, late };
  }
  /* A station counts as fresh by the clock (agreed fix; live compares with the download time). */
  const fresh = (sts) => (sts ? sts.stations.filter((s) => Date.parse(s[5]) > Date.now() - 4 * 3600000) : []);
  const stAqi = (s) => aqiOf(s[7], s[8]);
  const cityKey = (s) => s[1] + "|" + s[2];
  function feedCities(sts) {
    const m = new Map();
    for (const s of fresh(sts)) { const k = cityKey(s); const c = m.get(k) || { key: k, city: s[1], state: s[2], lat: 0, lon: 0, n: 0 }; c.lat += s[3]; c.lon += s[4]; c.n++; m.set(k, c); }
    return [...m.values()].map((c) => ({ ...c, lat: c.lat / c.n, lon: c.lon / c.n }));
  }
  const feedPlace = (c, many) => ({ name: c.city + (many || c.state !== c.city ? ", " + c.state.replace(/_/g, " ") : ""), lat: c.lat, lon: c.lon, city: c.key, tag: c.n + (c.n === 1 ? " station" : " stations") });
  /* Up to 6 places for a typed name: a listed city, a CPCB city or station, then Open-Meteo geocoding. */
  async function candidates(q) {
    const s = norm(q);
    if (!s) return [];
    const { sts } = await stationsSoon(), fc = feedCities(sts);
    const exact = D.cities.find((c) => norm(c[0]) === s);
    if (exact) {
      const f = fc.filter((c) => norm(c.city) === norm(exact[0].replace(/\s*\(.*\)$/, ""))).sort((a, b) => km(exact[1], exact[2], a.lat, a.lon) - km(exact[1], exact[2], b.lat, b.lon))[0];
      return [{ name: exact[0], lat: exact[1], lon: exact[2], city: f && km(exact[1], exact[2], f.lat, f.lon) < 60 ? f.key : null }];
    }
    const list = [], seen = new Set();
    const add = (p) => { const k = p.name.toLowerCase(); if (!seen.has(k) && list.length < 6) { seen.add(k); list.push(p); } };
    const same = fc.filter((c) => norm(c.city) === s);
    if (same.length === 1) return [feedPlace(same[0])];
    same.forEach((c) => add(feedPlace(c, true)));
    for (const st of fresh(sts)) if (list.length < 4 && stationName(st[0]).toLowerCase().includes(s)) add({ name: stationName(st[0]), lat: st[3], lon: st[4], station: st[0], tag: "station" });
    if (list.length === 1 && stationName(list[0].station || "").toLowerCase() === s) return list;
    D.cities.filter((c) => c[0].toLowerCase().startsWith(s)).forEach((c) => add({ name: c[0], lat: c[1], lon: c[2], city: (fc.find((f) => norm(f.city) === norm(c[0]) && km(c[1], c[2], f.lat, f.lon) < 60) || {}).key || null }));
    fc.filter((c) => c.city.toLowerCase().startsWith(s) && norm(c.city) !== s).forEach((c) => add(feedPlace(c)));
    try {
      const r = await fetch("https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&countryCode=IN&name=" + encodeURIComponent(q.trim()));
      const j = r.ok ? await r.json() : {};
      for (const g of j.results || []) {
        const f = fc.find((c) => norm(c.city) === norm(g.name) && km(g.latitude, g.longitude, c.lat, c.lon) < 40);
        if (f) add(feedPlace(f, true));
        else add({ name: g.name + (g.admin2 && g.admin2 !== g.name ? ", " + g.admin2 : "") + (g.admin1 && g.admin1 !== g.name ? ", " + g.admin1 : ""), lat: g.latitude, lon: g.longitude });
      }
    } catch {}
    return list;
  }
  const isListedCity = (q) => D.cities.some((c) => norm(c[0]) === norm(q));
  function reading(place, sts) {
    const f = fresh(sts);
    if (!f.length) return null;
    const one = (s, d) => ({ kind: "station", s, d, aqi: stAqi(s), d25: s[7], d10: s[8], max: s[6], min: s[9] != null && s[9] >= 5 ? s[9] : null, when: s[5] });
    if (place.station) { const s = f.find((x) => x[0] === place.station); if (s) return one(s, 0); }
    if (place.city) {
      const g = f.filter((s) => cityKey(s) === place.city);
      if (g.length === 1) return one(g[0], km(place.lat, place.lon, g[0][3], g[0][4]));
      if (g.length) { const a = g.map(stAqi); return { kind: "city", n: g.length, aqi: Math.round(avg(a)), lo: Math.min(...a), hi: Math.max(...a), d25: avg(g.map((s) => s[7])), d10: avg(g.map((s) => s[8])), max: median(g.map((s) => s[6])), min: median(g.map((s) => s[9])), when: g.map((s) => s[5]).sort().pop() }; }
    }
    let best = null;
    for (const s of f) { const d = km(place.lat, place.lon, s[3], s[4]); if (!best || d < best.d) best = { s, d }; }
    return best.d <= 25 ? one(best.s, best.d) : { kind: null, far: best };
  }
  async function forecast(place) {
    const u = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" + place.lat.toFixed(3) + "&longitude=" + place.lon.toFixed(3) + "&current=pm2_5,pm10&hourly=pm2_5,pm10&timezone=Asia%2FKolkata&past_days=1&forecast_days=3";
    const r = await fetch(u, { signal: limit(15000) });
    if (!r.ok) throw new Error("http " + r.status);
    return r.json();
  }
  function matched(pm, iNow, c) {
    const past = pm.slice(Math.max(0, iNow - 23), iNow + 1).filter((v) => v != null);
    if (c.src === "model" || !past.length) return pm;
    const mmin = Math.min(...past), mmax = Math.max(...past), mavg = avg(past);
    if (c.src !== "own" && c.min != null && c.max != null && c.max > c.min && mmax - mmin > 1) {
      const k = (c.max - c.min) / (mmax - mmin);
      return pm.map((v) => (v == null ? null : Math.min(c.max * 1.5, Math.max(c.min * 0.5, 1, c.min + (v - mmin) * k))));
    }
    const k = mavg > 0 ? c.d25 / mavg : 1;
    return pm.map((v) => (v == null ? null : v * k));
  }
  function bestWindow(times, pm, from) {
    let best = null;
    for (let i = from + 1; i + 2 < Math.min(pm.length, from + 25); i++) {
      const h = +times[i].slice(11, 13);
      if (h < 7 || h > 20) continue;
      const a = avg([pm[i], pm[i + 1], pm[i + 2]]);
      if (a != null && (!best || a < best[1])) best = [i, a];
    }
    return best;
  }
  function season(place) {
    const row = D.season && D.season[(place.city || "").split("|")[0] || place.name];
    if (!row) return null;
    const worst = row.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 3), worstPm = avg(worst.map((x) => x[0]));
    return {
      year: D.seasonYear,
      months: row.map((pm, i) => ({ month: MONTHS[i], pm, band: pmBand(pm), bandName: BANDS6[pmBand(pm)], km: kmText(pm), worst: worst.some((x) => x[1] === i) })),
      bad: row.filter((v) => v > 60).length,
      worstIdx: worst.map((x) => x[1]), worstPm: Math.round(worstPm), worstBand: pmBand(worstPm),
      worstNames: worst.map((x) => x[1]).sort((a, b) => a - b).map((i) => MONTHS[i]).join(", "),
    };
  }

  /* The model (Open-Meteo, CAMS) reads too low in most Indian cities, by a factor that changes with the region and the
     day. Where a place has no station within 25 km, the model is asked for the same 24 hours at the 5 nearest stations
     within 150 km, and its value at the place is multiplied by the stations' own reading ÷ the model there, averaged
     (geometric mean) with weights 1/distance² (each ratio kept within 0.5–6). In a test on 24 Nov 2026 (86 cities with
     stations, each estimated from its neighbours with its own stations hidden) this gave the right AQI band for 50% of
     them and within one band for 88%, against 21% and 55% for the model alone. */
  async function corrected(sts, j) {
    const lat = j.latitude, lon = j.longitude, key = ((j.current && j.current.time) || "").slice(0, 13);
    const near = fresh(sts).map((s) => ({ s, d: km(lat, lon, s[3], s[4]) })).filter((o) => o.d <= 150).sort((a, b) => a.d - b.d).slice(0, 5);
    if (!near.length) return null;
    const u = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" + near.map((o) => o.s[3].toFixed(3)).join(",") + "&longitude=" + near.map((o) => o.s[4].toFixed(3)).join(",") + "&hourly=pm2_5,pm10&timezone=Asia%2FKolkata&past_days=1&forecast_days=1";
    const r = await fetch(u, { signal: limit(10000) });
    if (!r.ok) return null;
    let out = await r.json(); if (!Array.isArray(out)) out = [out];
    const day = (x, f) => { const t = x.hourly.time; let i = t.findIndex((v) => v.slice(0, 13) === key); if (i < 0) i = 24; return avg(x.hourly[f].slice(Math.max(0, i - 23), i + 1)); };
    let n = 0, w = 0, l25 = 0, w10 = 0, l10 = 0;
    near.forEach((o, i) => {
      const x = out[i]; if (!x || !x.hourly) return;
      const m25 = day(x, "pm2_5"), m10 = day(x, "pm10"), wt = 1 / Math.max(5, o.d) ** 2;
      if (m25 > 0) { l25 += wt * Math.log(clamp(o.s[7] / m25, 0.5, 6)); w += wt; n++; }
      if (m10 > 0 && o.s[8] != null) { l10 += wt * Math.log(clamp(o.s[8] / m10, 0.5, 6)); w10 += wt; }
    });
    if (!w) return null;
    return { k: Math.exp(l25 / w), k10: w10 ? Math.exp(l10 / w10) : null, n, d: Math.round(near[Math.min(n, near.length) - 1].d), nearest: Math.round(near[0].d) };
  }

  /* Everything the Air page shows for one place. Resolves to null when neither source answers. */
  async function getAir(place) {
    const [j, soon] = await Promise.all([forecast(place).catch(() => null), stationsSoon()]), sts = soon.sts;
    /* A listed city saved while the station list was slow has no feed city: find it now, so it reads all its stations. */
    if (sts && !place.city && !place.station && isListedCity(place.name)) { const c = (await candidates(place.name).catch(() => []))[0]; if (c && c.city) place.city = c.city; }
    const got = reading(place, sts), r = got && got.kind ? got : null;
    let md = null, times = null, pm = null, iNow = 0;
    if (j && j.hourly) {
      times = j.hourly.time; pm = j.hourly.pm2_5;
      const key = ((j.current && j.current.time) || "").slice(0, 13);
      iNow = times.findIndex((t) => t.slice(0, 13) === key);
      if (iNow < 0) iNow = 24;
      const p25 = pm.slice(Math.max(0, iNow - 23), iNow + 1).filter((v) => v != null), a10 = avg(j.hourly.pm10.slice(Math.max(0, iNow - 23), iNow + 1));
      if (p25.length) md = { d25: avg(p25), d10: a10, max: Math.max(...p25), min: Math.min(...p25) };
    }
    if (!r && !md) return null;
    /* No station within 25 km: correct the model by what it gets wrong at the nearest stations (see corrected()). */
    let fix = null;
    if (!r && md && sts && j) {
      fix = await corrected(sts, j).catch(() => null);
      if (fix) { md = { d25: md.d25 * fix.k, d10: md.d10 == null ? null : md.d10 * (fix.k10 || 1), max: md.max * fix.k, min: md.min * fix.k }; pm = pm.map((v) => (v == null ? null : v * fix.k)); }
    }
    const c = r ? { place, src: r.kind, r, aqi: r.aqi, d25: r.d25, d10: r.d10, max: r.max, min: r.min } : { place, src: "model", fix, far: got && got.far, aqi: aqiOf(md.d25, md.d10), d25: md.d25, d10: md.d10, max: md.max, min: md.min };
    Object.assign(c, { times, pm, iNow, late: soon.late && !r });
    const own = place.own && Date.now() - place.own.at < 6 * 3600000 ? place.own : null;
    place.own = own;
    if (own) Object.assign(c, { src: "own", aqi: aqiOf(own.pm, null), d25: own.pm, d10: null, max: null, min: null });
    return finish(c);
  }
  /* Use a reading the person typed (PM2.5, India AQI or US AQI) for the next 6 hours. */
  function useOwn(air, value, kind) {
    const pm = Math.round(kind === "pm" ? value : kind === "us" ? fromUs(value) : fromIn(value));
    air.place.own = { pm, at: Date.now() };
    return finish(Object.assign(air, { src: "own", aqi: aqiOf(pm, null), d25: pm, d10: null, max: null, min: null }));
  }

  function finish(c) {
    const b = aqiBand(c.aqi), info = D.naqi[b], r = c.r;
    c.band = b; c.bandName = info[3]; c.advice = info[3] + ": " + info[4];
    c.km = kmText(c.d25); c.hidden = hiddenLayers(c.d25); c.visibility = visibilityHtml(c.d25);
    c.source = c.src === "own" ? "Your own reading" : c.src === "city" ? r.n + " CPCB stations, " + clock(r.when) + "; they range from AQI " + r.lo + " to " + r.hi : c.src === "station" ? stationName(r.s[0]) + " station, " + (r.d < 1 ? "under 1" : Math.round(r.d)) + " km away, " + clock(r.when) : c.fix ? "Estimate, not a station: the Open-Meteo model corrected by the " + (c.fix.n === 1 ? "nearest CPCB station" : c.fix.n + " nearest CPCB stations") + " (" + c.fix.nearest + "–" + c.fix.d + " km away), which read " + (c.fix.k >= 1 ? c.fix.k.toFixed(1) + "× the model" : Math.round(c.fix.k * 100) + "% of the model") + " today" : "Model estimate, not a station" + (c.far ? " (the nearest station is " + Math.round(c.far.d) + " km away)" : "");
    c.flag = c.src === "model" ? (c.fix ? "Estimate" : "Model estimate") : c.src === "own" ? "Your reading" : null;
    const cigs = c.d25 / 22;
    c.cigs = { n: cigs, text: "≈ " + (cigs < 10 ? cigs.toFixed(1) : Math.round(cigs)) + " cigarette" + (cigs >= 0.95 && cigs < 1.05 ? "" : "s"), icons: Math.min(20, Math.round(cigs)), more: cigs > 20.5 };
    c.who = (c.d25 / 15).toFixed(1) + "×";
    c.pm10 = c.d10 == null ? "–" : String(Math.round(c.d10));
    c.us = usOf(c.d25);
    c.ruler = rulerAt(c.d25);
    c.season = season(c.place);
    const se = c.season, later = se && se.worstBand > b && se.worstBand >= 2;
    c.verdict = [A.air.verdicts[b][0], later ? "But " + se.worstNames + " are " + BANDS6[se.worstBand] + " here: buy for those months." : A.air.verdicts[b][1]];
    c.facts = [["Reading from", esc(c.source)], ["PM2.5", c.src === "own" ? "about " + Math.round(c.d25) + " µg/m³ (your reading)" : Math.round(c.d25) + " µg/m³, 24-hour average" + (c.max != null ? "; high " + Math.round(c.max) + (c.min != null ? ", low " + Math.round(c.min) : "") : "") + ". India's daily limit is 60."]];
    if (se) c.facts.push(["Worst months", se.worstNames + ": PM2.5 about " + se.worstPm + " (" + BANDS6[se.worstBand] + "); monthly averages for " + D.seasonYear + ", IQAir"]);
    hoursAndWindows(c);
    savePlace(c);
    return c;
  }

  function hoursAndWindows(c) {
    c.hours = null; c.windows = null;
    if (!c.times) { c.windows = { best: "No forecast", line: "The hourly forecast is unavailable right now." }; return; }
    const { times, iNow } = c, pm = matched(c.pm, iNow, c);
    const w1 = bestWindow(times, pm, iNow);
    let end = w1 ? w1[0] : 0;
    while (w1 && end + 1 < times.length && +times[end + 1].slice(11, 13) !== 0) end++;
    const w2 = w1 ? bestWindow(times, pm, end) : null;
    const H = (c.hours = { times, pm, iNow, wins: [w1, w2].filter(Boolean), src: c.src === "model" ? "Hours: Open-Meteo forecast (no station nearby)" : c.src === "own" ? "Hours: Open-Meteo forecast, scaled to your reading" : "Hours: Open-Meteo forecast, fitted to the stations" });
    const dayOf = (i) => times[i].slice(0, 10);
    const relDay = (i) => { const d = (Date.parse(dayOf(i)) - Date.parse(dayOf(iNow))) / 864e5; return d === -1 ? "yesterday" : d === 0 ? "today" : d === 1 ? "tomorrow" : "on " + new Date(dayOf(i) + "T12:00:00").toLocaleDateString("en-IN", { weekday: "long" }); };
    const dayName = (i, sm) => { const r = relDay(i), d = new Date(dayOf(i) + "T12:00:00"); return (sm && r !== "today") || /^on /.test(r) ? d.toLocaleDateString("en-IN", { weekday: "short" }) + " " + d.getDate() : r[0].toUpperCase() + r.slice(1); };
    const hourOf = (i) => +times[i].slice(11, 13);
    const inWin = (i) => !!H.wins.find((w) => i >= w[0] && i < w[0] + 3);
    /* One entry per forecast hour: what the scrubber shows when you drag to it. */
    H.list = pm.map((v, i) => ({ i, time: times[i], hour: hourOf(i), day: dayName(i, true), rel: relDay(i), past: i < iNow, now: i === iNow, pm: v, band: v == null ? null : pmBand(v), km: v == null ? null : kmText(v), window: inWin(i),
      lead: i < iNow ? "You could see about" : i === iNow ? "You can see about" : "You'd see about",
      when: i === iNow ? "now, at " + hr(hourOf(i)) : "at " + hr(hourOf(i)) + " " + relDay(i), label: dayName(i) + ", " + hr(hourOf(i)) }));
    let hi = null, lo = null;
    for (let i = iNow + 1; i < Math.min(pm.length, iNow + 25); i++) { if (pm[i] == null) continue; if (hi == null || pm[i] > pm[hi]) hi = i; if (lo == null || pm[i] < pm[lo]) lo = i; }
    const win = [];
    if (hi != null) win.push(["Next 24 hours", "worst around " + hr(hourOf(hi)) + " (" + BANDS6[pmBand(pm[hi])] + "), cleanest around " + hr(hourOf(lo)) + " (" + BANDS6[pmBand(pm[lo])] + ")"]);
    const w = H.wins[0];
    if (!w) { c.windows = { best: "No good hours", line: "No forecast for the coming day." }; c.facts.push(...win); return; }
    const name = (x) => { const h = hourOf(x[0]); return dayName(x[0]) + ", " + hr(h) + " – " + hr((h + 3) % 24); };
    const b = pmBand(w[1]);
    c.windows = { best: name(w), band: b, line: b >= 3 ? "Likely still " + BANDS6[b] + ": open them for 10 minutes, then run the purifier on high." : "The cleanest hours by the forecast: about " + BANDS6[b] + ".", later: H.wins[1] ? name(H.wins[1]) + " (" + BANDS6[pmBand(H.wins[1][1])] + ")" : null };
    win.unshift(["Best window", name(w) + ": about " + BANDS6[b] + (b >= 3 ? ". Keep windows shut; open them for 10 minutes in that window to clear stale air, then run the purifier on high for an hour" : ". Air out the house then; if it still smells of smoke outside, keep them shut")]);
    if (c.windows.later) win.push(["Later", c.windows.later]);
    c.facts.push(...win);
  }

  /* The place and its numbers are kept so Find mine and Cost can start from them (same key as live). */
  function savePlace(c) {
    const p = c.place, se = c.season;
    keep("ag-place", { name: p.name, lat: p.lat, lon: p.lon, city: p.city || null, station: p.station || null, loc: !!p.loc, pm: Math.round(c.d25), aqi: c.aqi, band: c.band, src: c.src, v: 2, own: p.own || null, worstPm: se ? se.worstPm : null, worstBand: se ? se.worstBand : null, badMonths: se ? se.bad : null, at: Date.now() });
  }
  const savedPlace = () => { const p = load("ag-place"); return p && p.v === 2 && p.lat ? p : null; };
  /* The saved reading, if under 3 hours old: shown dimmed with "updating" while new data loads. */
  const lastReading = () => { const p = savedPlace(); return p && p.pm != null && p.at && Date.now() - p.at < 3 * 3600000 ? { ...p, km: kmText(p.pm), bandName: BANDS6[p.band] } : null; };
  async function locate() {
    const pos = await new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(ok, no, { timeout: 12000, maximumAge: 600000 }) : no(new Error("no geolocation")));
    const { latitude: la, longitude: lo } = pos.coords, got = reading({ lat: la, lon: lo }, await stations());
    return { name: got && got.kind ? "Near " + stationName(got.s[0]) : "Your location", lat: la, lon: lo, loc: true };
  }

  /* ---------- Find mine: the room ---------- */
  const FT3 = 0.0283168, LEAK = { tight: 0.5, avg: 1, leaky: 2 }, LEAK_OPEN = 3, DEP = 0.2;
  const indoor = (out, L, cadr, vol) => (out * L) / (L + DEP + cadr / vol);
  const needCadr = (out, L, vol, target) => Math.max(0, vol * ((L * out) / target - L - DEP));
  const mins = (m) => (m >= 90 ? (m / 60).toFixed(1) + " hours" : Math.round(m) + " min");
  const pickable = (m) => !m.unavailable && !(m.estimated || []).includes("cadr");
  /* Outdoor PM2.5 for each of the six levels: this city's worst months or today when they match, else the band middle. */
  const outside = (lvl, place = savedPlace()) => (place && place.worstBand === lvl && place.worstPm ? place.worstPm : place && place.band === lvl && place.pm ? place.pm : MID[lvl]);
  const roomLevels = (place = savedPlace()) => D.naqi.map((n, i) => ({ value: i, label: n[3] + " (PM2.5 about " + Math.round(outside(i, place)) + ")" }));
  const roomStartLevel = (place = savedPlace()) => (place && place.worstBand != null ? place.worstBand : place && place.band != null ? place.band : 3);
  const fromPlaceText = (place = savedPlace()) => { if (!place) return ""; const city = place.name.split(",")[0]; return place.worstBand != null ? "Filled in from " + city + "'s worst months (PM2.5 about " + place.worstPm + ")." : place.src === "model" ? "Filled in from a model estimate for " + city + ", which often reads low. Check Sameer and change it if needed." : "Filled in from today's air in " + city + " (PM2.5 " + place.pm + ")."; };
  const ROOM_DEFAULT = { L: 12, W: 14, ceil: 10, seal: "avg", door: "shut", night: false, lvl: null, budget: 0, sens: false };
  const fmtFt = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));

  /* S: { L, W (ft), ceil (ft), seal: tight|avg|leaky, door: shut|open, night (sleep speed), lvl 0-5, budget 0|8000|18000, sens }. */
  function roomCalc(S, place = savedPlace()) {
    const area = S.L * S.W, ceil = S.ceil, lvl = S.lvl == null ? roomStartLevel(place) : S.lvl;
    const out = outside(lvl, place), vol = area * ceil * FT3, L = LEAK[S.seal] || 1, target = S.sens ? 25 : 35;
    const raw = needCadr(out, L, vol, target), need = raw > 0 ? Math.ceil(Math.max(raw, 2 * vol) / 10) * 10 : 0;
    const use = defaultUse(lvl);
    const all = D.models.map((m) => { const ach = m.cadr / vol; return { m, ach, t: (60 * Math.log(10)) / (L + DEP + ach), in: indoor(out, L, m.cadr, vol), inSleep: m.cadrSleep == null ? null : indoor(out, L, m.cadrSleep, vol), fit: m.cadr >= need, c: runCost(m, use) }; });
    const within = all.filter((x) => pickable(x.m) && (!S.budget || x.m.price <= S.budget)), fits = within.filter((x) => x.fit);
    const picks = [], give = (x, label) => { if (!x) return; const p = picks.find((k) => k.x === x); if (p) p.labels.push(label); else picks.push({ x, labels: [label] }); };
    let note = "";
    if (!need) note = "At this level a shut room stays under the target without a purifier. Choose the air of your worst months to size one.";
    else if (fits.length) {
      give(fits.slice().sort((a, b) => a.c.hi - b.c.hi)[0], "Best value");
      give(fits.filter((x) => x.m.dbSleep != null).sort((a, b) => a.m.dbSleep - b.m.dbSleep)[0], "Quietest at night");
      give(fits.filter((x) => x.m.hchoCadr != null).sort((a, b) => b.m.hchoCadr - a.m.hchoCadr)[0], "For new furniture");
    } else {
      const close = within.slice().sort((a, b) => b.m.cadr - a.m.cadr)[0], over = all.filter((x) => x.fit && pickable(x.m)).sort((a, b) => a.m.price - b.m.price)[0];
      note = "Nothing " + (S.budget ? "under " + rupees(S.budget) : "on our list") + " is enough for this room on its own." + (close ? (2 * close.m.cadr >= need ? " Two of the closest one would do it." : " Even two of the closest one fall short.") + " Sealing the room better, or cleaning a smaller room, needs less." : "");
      if (close) picks.push({ x: close, labels: ["Closest, but too small"], small: true });
      if (over && S.budget) picks.push({ x: over, labels: ["Fits, over budget"] });
    }
    const Ld = S.door === "open" ? LEAK_OPEN : L, c0 = indoor(out, Ld, 0, vol);
    /* PM2.5 in the room t minutes after switching model m on (door and sleep speed as set). null if sleep CADR is unpublished. */
    const curve = (m, t) => { const cadr = S.night ? m.cadrSleep : m.cadr; if (cadr == null) return null; const css = indoor(out, Ld, cadr, vol), k = Ld + DEP + cadr / vol; return css + (c0 - css) * Math.exp((-k * t) / 60); };
    const status = (x) => { const m = x.m, over = S.budget && m.price > S.budget; return m.unavailable ? "Out of stock" : !pickable(m) ? "Not picked: CADR est." : !need || x.fit ? (over ? "Fits, over budget" : "Fits") : "Too small"; };
    const share = "?a=" + Math.round(area) + "&h=" + ceil + "&l=" + lvl + "&b=" + S.budget + "&s=" + S.seal + (S.sens ? "&x=1" : "") + (S.night ? "&q=1" : "");
    keep("ag-room", { v: 2, len: S.L, wid: S.W, area: Math.round(area), ceil, lvl, seal: S.seal, budget: String(S.budget), sens: S.sens, quiet: S.night });
    return {
      area, vol, L, target, out, lvl, need, all, picks, note, c0, curve, status, share,
      headline: need ? need + " m³/h of clean air" : "No purifier needed",
      summary: Math.round(area) + " sq ft · " + BANDS6[pmBand(out)] + " air outside · " + (need ? "target under " + target : "stays under " + target + " without one"),
      working: [["Room", Math.round(vol) + " m³ (" + Math.round(area) + " sq ft × " + fmtFt(ceil) + " ft)"], ["Air outside", "PM2.5 about " + Math.round(out) + " (" + BANDS6[pmBand(out)] + ")"], ["With no purifier, door shut", "about " + Math.round(indoor(out, L, 0, vol)) + " µg/m³"], ["Target indoors", "under " + target + " µg/m³"]],
      pickTitle: picks.length && !picks[0].small ? "The ones that fit" + (S.budget ? " under " + rupees(S.budget) : "") : "Picks",
      bar: !need ? "No purifier needed for this air" : "Needs " + need + " m³/h" + (picks[0] && picks[0].x.fit ? " · " + picks[0].x.m.name.replace(/^Xiaomi |Smart Air Purifier /g, "") + " → about " + Math.round(picks[0].x.in) : ""),
      /* Wording for one pick card, as on live. */
      card: (x) => ({ inRoom: Math.round(x.in), band: pmBand(x.in), bandName: BANDS6[pmBand(x.in)], line: x.m.cadr + " m³/h" + est(x.m, "cadr") + " · settles in " + mins(x.t) + " · " + rangeText(x.c.lo, x.c.hi) + " over 5 years", ach: x.ach.toFixed(1) + " air changes an hour; " + Math.round(out) + " µg/m³ outside", noise: x.m.dbSleep == null ? "not published" : x.m.dbSleep + " dB " + x.m.dbSleepKind + (x.m.dbSleepMeasured ? " · " + x.m.dbSleepMeasured + " dB measured" : ""), sleep: x.inSleep == null ? "clean air not published" : "about " + Math.round(x.inSleep) + " µg/m³ in the room", filter: rupees(x.m.filterPrice) + est(x.m, "filterPrice"), price: rupees(x.m.price) + est(x.m, "price") }),
    };
  }
  /* Room settings from a shared link (?a=&h=&l=&b=&s=&x=&q=) or the last visit. */
  function roomStart() {
    const q = new URLSearchParams(location.search), S = { ...ROOM_DEFAULT };
    const saved = q.get("a") ? { area: +q.get("a"), ceil: +q.get("h") || 10, lvl: q.get("l") == null ? null : +q.get("l"), budget: q.get("b") || "0", seal: q.get("s") || "avg", sens: q.get("x") === "1", quiet: q.get("q") === "1" } : (load("ag-room") || {}).v === 2 ? load("ag-room") : null;
    if (saved) {
      if (+saved.len && +saved.wid) { S.L = +saved.len; S.W = +saved.wid; } else if (+saved.area) { S.L = Math.sqrt((saved.area * 12) / 14); S.W = saved.area / S.L; }
      S.ceil = clamp(+saved.ceil || 10, 7, 20);
      if (saved.lvl != null && saved.lvl >= 0 && saved.lvl <= 5) S.lvl = +saved.lvl;
      if (LEAK[saved.seal]) S.seal = saved.seal;
      S.budget = +saved.budget || 0; S.sens = !!saved.sens; S.night = !!saved.quiet;
    }
    return S;
  }

  /* ---------- 5-year cost ---------- */
  const WEAR = [1, 1, 1.15, 1.3, 1.5, 1.8];
  const round500 = (n) => Math.round(n / 500) * 500;
  /* The two price shelves every page shows, in data order: under ₹10,000, and ₹10,000 to ₹20,000. */
  const SHELVES = [["10k", "Under ₹10,000", 0, 10000], ["20k", "Under ₹20,000", 10000, 20000]];
  const shelfOf = (m) => (SHELVES.find((s) => m.price > s[2] && m.price <= s[3]) || SHELVES[SHELVES.length - 1])[0];
  const shelves = () => SHELVES.map(([band, label]) => ({ band, label, ids: D.models.filter((m) => shelfOf(m) === band).map((m) => m.id) }));
  function runCost(m, u) {
    const w = u.speed === "max" ? m.wMax : u.speed === "sleep" ? m.wSleep : m.wMid;
    const hours = u.hours * 30.4 * u.months, elecYear = (w * hours * u.rate) / 1000, claimYr = hours / m.filterHours;
    const estYr = Math.max((hours * WEAR[u.lvl]) / m.filterHours, m.carbonInside ? 1 : 0);
    const lo = m.price + 5 * (elecYear + claimYr * m.filterPrice), hi = m.price + 5 * (elecYear + estYr * m.filterPrice);
    return { w, est: (m.estimated || []).includes(u.speed === "max" ? "wMax" : u.speed === "sleep" ? "wSleep" : "wMid"), elecMonth: (w * u.hours * 30.4 * u.rate) / 1000, elecYear, claimYr, estYr, lo, hi, kwh: (w * hours) / 1000 };
  }
  /* "₹20–50": the lowest and highest of a list, each rounded to step */
  const spanText = (a, step) => { const r = (n) => rupees(Math.round(n / step) * step), lo = r(Math.min(...a)), hi = r(Math.max(...a)); return lo === hi ? lo : lo + "–" + hi.slice(1); };
  const rangeText = (lo, hi) => { const a = round500(lo), b = round500(hi); return a === b ? "about " + rupees(a) : "about " + rupees(a) + "–" + formatNumber(b); };
  const perYear = (n) => (n >= 0.95 ? (Math.round(n * 10) / 10).toString().replace(/\.0$/, "") + " a year" : "one every " + (Math.round(10 / n) / 10).toString().replace(/\.0$/, "") + " years");
  const rate = (v) => { const n = parseFloat(v); return isFinite(n) && n >= 0 ? n : 8; };
  function defaultUse(lvl) { const s = (load("ag-cost") || {}).v === 2 ? load("ag-cost") : {}; return { hours: s.hours || 12, months: s.months || (lvl >= 4 ? 7 : lvl >= 2 ? 6 : 4), rate: rate(s.rate), speed: s.speed || "mid", lvl }; }
  /* Starting values for the cost form: ?m= link, last visit, then the city's air. */
  function costStart() {
    const s = (load("ag-cost") || {}).v === 2 ? load("ag-cost") : {}, place = savedPlace(), qm = new URLSearchParams(location.search).get("m");
    const lvl = s.lvl != null ? s.lvl : place && place.worstBand != null ? place.worstBand : place && place.band != null ? place.band : 3;
    return { model: (qm && D.models.some((m) => m.id === qm) && qm) || s.model || (D.models.find((m) => m.pick) || D.models[0]).id, rate: rate(s.rate), hours: s.hours || 12, lvl, months: s.months || (place && place.badMonths ? place.badMonths : lvl >= 4 ? 7 : lvl >= 2 ? 6 : 4), speed: s.speed || "mid",
      monthsNote: place && place.badMonths ? place.name.split(",")[0] + " had " + place.badMonths + " months above India's limit last year." : "" };
  }
  /* u: { model id, hours 1-24, months 1-12, rate ₹/unit, lvl 0-5, speed sleep|mid|max }. Everything the cost page writes. */
  function costView(u) {
    u = { ...u, hours: clamp(+u.hours || 12, 1, 24), months: clamp(+u.months || 6, 1, 12), rate: rate(u.rate), lvl: +u.lvl };
    keep("ag-cost", { v: 2, ...u });
    const m = D.models.find((x) => x.id === u.model), c = runCost(m, u);
    const n1 = 5 * c.claimYr, n2 = Math.max(n1, 5 * c.estYr), r1 = (v) => (Math.round(v * 10) / 10).toString();
    const peers = D.models.filter((x) => shelfOf(x) === shelfOf(m)).map((x) => ({ m: x, c: runCost(x, u) })).sort((a, b) => a.c.hi - b.c.hi), max = Math.max(...peers.map((p) => p.c.hi));
    return {
      m, c, u,
      five: rangeText(c.lo, c.hi),
      buy: rupees(m.price) + est(m, "price"),
      filters: (Math.round(c.claimYr * 50) === Math.round(c.estYr * 50) ? "about " + rupees(round500(5 * c.estYr * m.filterPrice)) : rupees(round500(5 * c.claimYr * m.filterPrice)) + " to " + rupees(round500(5 * c.estYr * m.filterPrice))) + est(m, "filterPrice"),
      electricity: "about " + rupees(Math.round((5 * c.elecYear) / 100) * 100),
      month: rupees(c.elecMonth) + " a month",
      watts: (c.est ? "about " : "") + c.w + " W" + (c.est ? " (est.)" : "") + " at this speed, " + Math.round(c.kwh) + " units a year.",
      filterLine: "Filter " + rupees(m.filterPrice) + est(m, "filterPrice") + ". By the brand's claim" + est(m, "filterHours") + ": " + perYear(c.claimYr) + ". In polluted air: " + perYear(c.estYr) + (m.carbonInside ? " (the carbon inside is spent within a year)." : "."),
      filterNote: m.filterNote || "",
      filterCount: { claim: n1, polluted: n2, text: (Math.abs(n2 - n1) > 0.05 ? r1(n1) + " to " + r1(n2) : r1(n1)) + " filters in 5 years" },
      meter: { kwh: Math.round(c.kwh), digits: String(Math.min(99999, Math.round(c.kwh))).padStart(5, "0"), w: c.w },
      /* Others in this budget: each bar split into price, filters (brand's claim), electricity and extra filters in polluted air, as % of the dearest. */
      peers: peers.map((p) => ({ m: p.m, on: p.m.id === m.id, range: rangeText(p.c.lo, p.c.hi), price: (100 * p.m.price) / max, filters: (100 * 5 * p.c.claimYr * p.m.filterPrice) / max, elec: (100 * 5 * p.c.elecYear) / max, extra: (100 * (p.c.hi - p.c.lo)) / max })),
    };
  }
  /* A calendar file that reminds you in 6 months to check the filter (download it with an <a download>). */
  function filterReminder(m) {
    const d = new Date(); d.setMonth(d.getMonth() + 6);
    const day = d.toISOString().slice(0, 10).replace(/-/g, ""), stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//dhananjaytech.com//Air Purifier Guide//EN", "BEGIN:VEVENT", "UID:" + Date.now() + "@dhananjaytech.com", "DTSTAMP:" + stamp, "DTSTART;VALUE=DATE:" + day, "SUMMARY:Check the air purifier filter (" + m.name + ")", "DESCRIPTION:Look at the filter and smell the air it blows. Grey all over or smelly: replace it. New filter: " + m.filterBuy, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    return { url: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), name: "check-purifier-filter.ics" };
  }

  /* Product photos and links point at the live site, so the concepts show the real images. */
  const LIVE = "https://dhananjaytech.com";
  const photoUrl = (m) => (location.hostname === "dhananjaytech.com" ? "" : LIVE) + m.photo;
  const fixLinks = (html) => String(html).replace(/href="\/apps\//g, 'href="' + LIVE + "/apps/");

  window.AG = {
    data: A, D, models: D.models, product: (id) => A.products[id], model: (id) => D.models.find((m) => m.id === id),
    BANDS6, MONTHS, MID, PMTOP, FT3, LEAK, LEAK_OPEN, DEP, WEAR, LAYERS,
    rupees, formatNumber, esc, est, clamp, hr, clock, mins, rangeText, spanText, perYear, round500, modelShort, pickable, photoUrl, fixLinks,
    pmBand, aqiOf, aqiBand, usOf, fromUs, fromIn, rulerAt, extinction, visKm, kmText, hiddenLayers, visibilityHtml,
    stations, feedCities, feedPlace, candidates, isListedCity, getAir, useOwn, savedPlace, lastReading, locate,
    indoor, needCadr, outside, roomLevels, roomStartLevel, fromPlaceText, roomCalc, roomStart, ROOM_DEFAULT,
    shelves, shelfOf, runCost, defaultUse, costStart, costView, filterReminder,
  };
})();
