# Contributing

Thanks for helping. This is the maths behind [dhananjaytech.com/air](https://dhananjaytech.com/air), and the aim is
simple: give people in India honest numbers for buying an air purifier.

## Good things to send

- **A wrong or outdated number**: a price, CADR, wattage, noise level, filter price or filter life in
  `data/purifiers.json`. Include the link that shows the right one.
- **A better formula or constant** in `engine.js`: the leakage rates, the settling rate, filter wear, the visibility
  rule, the target indoor level, how the model estimate is corrected. Say why, with a source or a worked example.
- **A purifier sold in India** that should be on the list, with sources for its numbers.
- **Newer monthly city averages** for `data/seasons.json`.
- **Bugs**: an input that gives a strange answer. `node examples/try.mjs …` output in the issue helps a lot.

Not sure? Open an issue first and ask.

## The rules

1. **Every number needs a source.** Put the link in that purifier's `sources` list, with a few words saying what it
   shows (for example "Philips India, product page (CADR 250, 21 W)").
2. **Brand figures are claims.** Lab tests name the lab (`"dbSleepKind": "measured"` plus the lab in `specs`).
3. **Guesses go in `estimated`.** If a number is our estimate rather than published, add the field's name to the
   purifier's `estimated` list. The site then shows "est." and never recommends a purifier with an estimated CADR.
4. **No affiliate or tracking links**, and nothing that says a purifier was tested by us.
5. **Keep `engine.js` working in a browser** (no `import`, no Node-only code); it is the file the site runs.

## How to send a change

1. Fork this repository and make a branch.
2. Make the change. If you change a formula, add or update a test in `test/engine.test.mjs`.
3. Run `npm test` and make sure everything passes.
4. Open a pull request saying what changed, why, and the source.

Merged changes are copied to the live site by hand, so they appear there with its next update.
