// node update-repeaters.mjs
// Refreshes data/repeaters.json from Hearham's open repeater list (https://hearham.com/repeaters).
// Keeps working FM repeaters in North America on 6 m, 2 m, 1.25 m and 70 cm.
import { writeFileSync } from 'node:fs';

const all = await (await fetch('https://hearham.com/api/repeaters/v1')).json();
const BANDS = [[50e6, 54e6], [144e6, 148e6], [222e6, 225e6], [420e6, 450e6]];
const seen = new Set(), rows = [];
for (const r of all) {
  const lat = +r.latitude, lon = +r.longitude, hz = +r.frequency, offset = +r.offset, call = r.callsign?.trim().toUpperCase();
  if (!+r.operational || !/FM/.test(r.mode) || !offset || Math.abs(offset) > 12e6 || !/^[A-Z0-9/-]{3,12}$/.test(call ?? '')) continue;
  if (!(lat > 14 && lat < 72 && lon > -170 && lon < -52) || !BANDS.some(([lo, hi]) => hz >= lo && hz <= hi)) continue;
  const key = `${call} ${hz} ${lat.toFixed(1)} ${lon.toFixed(1)}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const tone = +r.encode >= 67 && +r.encode <= 254.1 ? +(+r.encode).toFixed(1) : 0;
  rows.push([call, +lat.toFixed(3), +lon.toFixed(3), hz / 1e3, offset / 1e3, tone, (r.city ?? '').replace(/\s+/g, ' ').replace(/,? USA?$/, '').trim().slice(0, 40)]);
}
if (rows.length < 3000) throw new Error(`Only ${rows.length} repeaters, so the old list was kept.`);
writeFileSync(new URL('data/repeaters.json', import.meta.url), JSON.stringify({ updated: new Date().toISOString().slice(0, 10), rows }).replace(/\],\[/g, '],\n['));
console.log(`${rows.length} repeaters`);
