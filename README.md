# Air Purifier Guide: the algorithm

The maths behind the **[Air Purifier Guide](https://dhananjaytech.com/air)** on dhananjaytech.com, made for
[Dhananjay Tech](https://www.youtube.com/@Dhananjay_Tech)'s video on buying an air purifier in India. It answers four
questions:

1. **How bad is the air where I live?** India's AQI from CPCB's stations, in cigarettes a day and how far you can see.
2. **Do I need a purifier?** From today's air and your city's worst months.
3. **Which one fits my room?** The clean air (CADR) your room needs, and which purifiers give it.
4. **What will it cost over 5 years?** Price, filters and electricity.

Everything here is open. If a formula is wrong, a number is out of date, or you know a better source,
**[open an issue](../../issues) or send a pull request**. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Try it

Needs [Node.js](https://nodejs.org) 20 or newer. Nothing to install.

```bash
git clone https://github.com/ShivanshRajSrivastava/air-purifier-guide.git
cd air-purifier-guide
npm test                                      # the tests (no internet needed)
node examples/try.mjs aqi 185                 # AQI, cigarettes and visibility for a PM2.5 of 185
node examples/try.mjs room 12x14 --pm 185     # which purifier a 12 × 14 ft room needs
node examples/try.mjs cost mijia-4-compact    # 5-year cost of one purifier
node examples/try.mjs air Delhi               # live air for a place (needs the internet)
node examples/try.mjs list                    # every purifier and its id
```

`room` also takes `--ceiling 10`, `--seal tight|avg|leaky`, `--budget 10000` and `--sensitive`.
`cost` also takes `--hours 12`, `--months 6`, `--rate 8` (₹ per unit), `--speed sleep|mid|max` and `--level 0-5`.

## What is where

| File | What it is |
| --- | --- |
| [`engine.js`](engine.js) | **The algorithm.** The exact file the live site runs (a browser script that sets `window.AG`). |
| [`data/purifiers.json`](data/purifiers.json) | The 15 purifiers: price, CADR, power, noise, filter price and life, with the source of every number. |
| [`data/india-aqi.json`](data/india-aqi.json) | CPCB's National AQI breakpoints for PM2.5 and PM10. |
| [`data/seasons.json`](data/seasons.json) | Monthly average PM2.5 for 36 cities (IQAir, 2025). |
| [`data/cities.json`](data/cities.json) | The 45 places the search knows before the station list loads. |
| [`data/wording.json`](data/wording.json) | The "Do you need a purifier?" answer for each AQI band. |
| [`lib/load.mjs`](lib/load.mjs) | Runs `engine.js` in Node with the data above. |
| [`test/`](test/) | Tests. [`examples/try.mjs`](examples/try.mjs) is the command-line demo. |

## How it works

All PM numbers are in µg/m³. "PM2.5" means the 24-hour average unless it says otherwise.

### 1. The air: India's AQI

- **Where the reading comes from**, in this order:
  - **A CPCB station within 25 km** (from data.gov.in's *Real time Air Quality Index from various locations* feed,
    updated hourly; a station counts if it reported in the last 4 hours).
  - **A city with several stations**: the average of their AQIs, with the lowest and highest shown.
  - **No station within 25 km**: the [Open-Meteo](https://open-meteo.com/) air-quality model (CAMS), **corrected**.
    The model reads too low in most Indian cities. So the engine asks the model for the same 24 hours at the
    5 nearest stations within 150 km, takes *station ÷ model* at each (kept between 0.5 and 6), and multiplies the
    model at your place by their geometric mean, weighted by 1 / distance² (distance at least 5 km). In a test on
    24 Nov 2026 (86 cities with stations, each estimated from its neighbours with its own stations hidden) this got the
    AQI band right for 50% of cities and within one band for 88%, against 21% and 55% for the raw model.
  - **Your own monitor**: a PM2.5, India AQI or US AQI you type in, used for 6 hours.
- **AQI**: CPCB's sub-index method. Each pollutant's value is placed between two breakpoints and scaled in a straight
  line; the AQI is the higher of the PM2.5 and PM10 sub-indices (capped at 500).

  | AQI | Band | PM2.5 up to | PM10 up to |
  | --- | --- | --- | --- |
  | 0–50 | Good | 30 | 50 |
  | 51–100 | Satisfactory | 60 | 100 |
  | 101–200 | Moderate | 90 | 250 |
  | 201–300 | Poor | 120 | 350 |
  | 301–400 | Very Poor | 250 | 430 |
  | 401–500 | Severe | 380 | 510 |

  Above the last row the AQI is 500. CPCB's own index can also count ozone, NO₂, SO₂, CO and ammonia, so it can read a little higher on some days.
- **US AQI** (what IQAir-style apps show): the same method on the US EPA's 2024 PM2.5 breakpoints (9, 35.4, 55.4,
  125.4, 225.4, 325.4).
- **Cigarettes a day** = PM2.5 ÷ 22. Berkeley Earth's rule of thumb: a day in 22 µg/m³ of PM2.5 does about the harm of
  one cigarette. A way to picture it, not a medical measurement.
- **Times the WHO limit** = PM2.5 ÷ 15 (WHO's 2021 24-hour guideline).
- **How far you can see** (Koschmieder): visual range ≈ 3.912 ÷ extinction, with extinction ≈ 0.013 + 0.005 × PM2.5
  per km. At PM2.5 185 that is 3.912 ÷ 0.938 ≈ 4.2 km. Humid air and fog cut it further.
- **The next hours**: Open-Meteo's hourly forecast, stretched so its last 24 hours span the stations' own 24-hour low
  and high (or scaled by the ratio of averages). The **best window to air the house** is the 3 hours, starting between
  7 AM and 8 PM in the next 24 hours, with the lowest average.
- **Your city's worst months**: the 3 months with the highest average PM2.5 in `data/seasons.json`. If they are worse
  than today, the answer says to buy for those months.

### 2. Which purifier fits the room

The room is a box of air that leaks to the outside. In the steady state:

```
indoor PM2.5 = outdoor × L / (L + d + CADR / V)
```

- **V**: room volume in m³ (length × width × ceiling in feet × 0.0283).
- **L**: air changes an hour leaking in from outside: 0.5 for a well-sealed room, 1 average, 2 leaky, 3 with the
  door open.
- **d**: 0.2 an hour, particles that settle on surfaces by themselves.
- **CADR**: the purifier's clean air delivery rate in m³/h.

Solving for CADR gives the clean air the room **needs** to bring indoor PM2.5 under the **target** (35 µg/m³, or 25
with `--sensitive` for asthma, small children or the elderly):

```
needed CADR = V × (L × outdoor / target − L − d)
```

It is never less than 2 air changes an hour (2 × V) and is rounded up to the next 10 m³/h. Outdoor PM2.5 is your
city's worst months (or today) when they match the chosen level, else the middle of the band (15, 45, 75, 105, 185
or 300).

- **A purifier fits** if its CADR ≥ the need. Out-of-stock purifiers and those whose CADR is our estimate are never
  picked.
- **Picks** among those that fit (and within budget): **Best value** (lowest 5-year cost), **Quietest at night**
  (lowest published sleep-speed noise) and **For new furniture** (highest formaldehyde CADR).
- **Nothing fits**: the closest one is shown as too small, with whether two of them would do.
- **How long it takes**: the room falls from no-purifier level towards the purifier's level as
  `e^(−(L + d + CADR/V) × t)`; "settles in" is the time to get 90% of the way, 60 × ln 10 ÷ (L + d + CADR/V) minutes.

### 3. 5-year cost

```
hours a year   = hours a day × 30.4 × months a year
electricity    = watts at that speed × hours a year × ₹ per unit ÷ 1000
filters a year = hours a year ÷ filter life            (the brand's claim)
              or hours a year × wear ÷ filter life     (polluted air), at least 1 a year if the carbon is in the HEPA filter
5-year cost    = price + 5 × (electricity + filters a year × filter price)
```

Wear by AQI band (Good → Severe): 1, 1, 1.15, 1.3, 1.5, 1.8. Defaults: 12 hours a day; 7 months a year in Very
Poor or Severe air, 6 in Moderate or Poor, else 4 (or the number of months your city was above India's limit last
year); ₹8 a unit; medium speed. The site shows the range between the two filter estimates.

## The rules for numbers

- **Never a number without a source.** Every purifier lists its sources in `data/purifiers.json`.
- **Brand figures are claims**, and are labelled as such. Outside lab measurements name the lab.
- **Our own guesses** are listed in the purifier's `estimated` field and shown as "est." on the site. A purifier
  whose CADR is estimated is never recommended.
- **We have not tested these purifiers ourselves**, and nothing here should say we have.

## Sources

CPCB National AQI · data.gov.in CPCB real-time feed · Open-Meteo Air Quality API (CC BY 4.0, CAMS data) · IQAir
monthly city averages (2025) · Berkeley Earth (cigarette equivalence) · WHO 2021 air quality guidelines · US EPA
AQI (2024) · Koschmieder's visibility relation · brand pages, manuals and lab tests listed per purifier.

## The live site

[dhananjaytech.com/air](https://dhananjaytech.com/air) runs `engine.js` unchanged. Merged changes are copied to
the site by hand, so they show up there after the next update.

## License

[MIT](LICENSE). The data keeps its sources' terms: Open-Meteo and CPCB data are fetched live, never stored here.
