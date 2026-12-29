# Arrakis Pulse

A browser simulation of a spice mining crew on Arrakis. The map, water tank and sales ledger use the same mission data. All readings and transactions are simulated.

[Live dashboard](https://arrakis.544671552.xyz/)

## Run locally

Open `index.html` in a modern browser. Keep the files and the `fonts` folder together. There is no build step or database. Reloading starts a fresh session.

## Try a mission

1. Select Site 09 and compare the worm arrival time with the time the crew needs.
2. Turn on the sensor chain and water conservation. Check the revised time and water budgets.
3. Start the mission. Watch the spice stock change, then review sale 07 in the ledger.
4. Use **Edit record 2** to test the integrity check. **Reset ledger** restores the sample sales.

## Files

- `script.js` draws the map, ranks sites and runs missions.
- `water.js` tracks the shared tank, forecasts demand and detects leaks.
- `fraud.js` scores sales and checks the SHA-256 hash chain.
- `controls.js` connects the dashboard, navigation and controls.

For GitHub Pages, put `index.html` at the publishing root alongside the other files. Use HTTPS for the browser's Web Crypto API.
