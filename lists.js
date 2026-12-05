// Ready-made channel lists, the repeater search, and the HF tuning guide.
import { isHam } from './rt950.js?v=2';

const channel = (name, mhz, o = {}) => ({ name, rx: Math.round(mhz * 1e5) * 10, tx: null, txOn: false, txTone: null, rxTone: null, power: 'High', narrow: false, scan: true, am: false, ...o });
const listen = (o, text) => text.trim().split(/\s*,\s*/).map(x => { const i = x.lastIndexOf(' '); return channel(x.slice(0, i), x.slice(i + 1), o); });
const simplex = text => listen({}, text).map(c => ({ ...c, tx: c.rx, txOn: true }));
const CB = [26.965, 26.975, 26.985, 27.005, 27.015, 27.025, 27.035, 27.055, 27.065, 27.075, 27.085, 27.105, 27.115, 27.125, 27.135, 27.155, 27.165, 27.175, 27.185,
  27.205, 27.215, 27.225, 27.255, 27.235, 27.245, ...Array.from({ length: 15 }, (_, i) => 27.265 + i / 100)];
const frs = n => n < 8 ? 462.5375 + n * 0.025 : n < 15 ? 467.3625 + n * 0.025 : 462.175 + n * 0.025;

export const LISTS = [
  { title: 'Ham calling', note: 'US simplex calling frequencies, plus APRS and the space station.', channels: [
    ...simplex('2m CALL 146.52, 1.25m CALL 223.5, 70cm CALL 446'),
    ...listen({}, '6m CALL 52.525, 10m FM CALL 29.6, ISS VOICE 145.8'), ...listen({ scan: false }, 'APRS 144.39, ISS APRS 145.825')] },
  { title: 'Weather', note: 'NOAA Weather Radio. Left out of scanning, because it never stops talking.',
    channels: listen({ scan: false }, 'NOAA WX1 162.55, NOAA WX2 162.4, NOAA WX3 162.475, NOAA WX4 162.425, NOAA WX5 162.45, NOAA WX6 162.5, NOAA WX7 162.525') },
  { title: 'Aircraft', note: 'Common US airband frequencies. Look up your airport for its tower and approach.',
    channels: listen({ am: true }, 'AIR GUARD 121.5, UNICOM 1 122.7, UNICOM 2 122.8, UNICOM 3 123, MULTICOM 122.9, AIR TO AIR 122.75, HELICOPTERS 123.025, AIR SAR 123.1') },
  { title: 'Marine', note: 'US marine VHF channels.',
    channels: listen({}, 'MARINE 16 156.8, MARINE 9 156.45, MARINE 22A 157.1, MARINE 13 156.65, MARINE 6 156.3, MARINE 12 156.6, MARINE 14 156.7, MARINE 67 156.375, MARINE 68 156.425, MARINE 69 156.475, MARINE 71 156.575, MARINE 72 156.625, MARINE 78A 156.925') },
  { title: 'FRS / GMRS', note: 'All 22 channels.', channels: Array.from({ length: 22 }, (_, i) => channel(`FRS GMRS ${i + 1}`, frs(i + 1), { narrow: i < 14 })) },
  { title: 'MURS', note: 'All 5 channels.', channels: [...listen({ narrow: true }, 'MURS 1 151.82, MURS 2 151.88, MURS 3 151.94'), ...listen({}, 'MURS 4 154.57, MURS 5 154.6')] },
  { title: 'CB', note: 'All 40 channels, AM.', channels: CB.map((f, i) => channel(`CB ${i + 1}`, f, { am: true })) },
];

// Nearest first. `bands` are the first digits of the frequency in hundreds of MHz: 0 = 6 m, 1 = 2 m, 2 = 1.25 m, 4 = 70 cm.
export function nearby(rows, lat, lon, miles, bands) {
  const rad = Math.PI / 180, out = [];
  for (const [call, la, lo, khz, offset, tone, city] of rows) {
    if (!bands.includes(Math.floor(khz / 1e5))) continue;
    const h = Math.sin((la - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(la * rad) * Math.sin((lo - lon) * rad / 2) ** 2;
    const away = 7918 * Math.asin(Math.sqrt(h));
    if (away > miles) continue;
    const c = channel(call, khz / 1e3), tx = c.rx + Math.round(offset * 1e3), ok = isHam(tx);
    out.push({ ...c, tx: ok ? tx : null, txOn: ok, txTone: tone ? { hz: tone.toFixed(1) } : null, away, city });
  }
  return out.sort((a, b) => a.away - b.away);
}

// The radio tunes these on its separate radio screen, which has its own memories.
export const GUIDE = [
  ['Shortwave', 'AM, 2.3–30 MHz', [
    ['Time signals', 'WWV 2.500, 5.000, 10.000, 15.000, 20.000 · CHU Canada 3.330, 7.850, 14.670'],
    ['After dark', '49 m 5.900–6.200 · 41 m 7.200–7.450 · 31 m 9.400–9.900'],
    ['Daytime', '25 m 11.600–12.100 · 19 m 15.100–15.800 · 16 m 17.480–17.900 · 13 m 21.450–21.850'],
    ['Aviation weather (USB)', 'New York VOLMET 3.485, 6.604, 10.051, 13.270'],
    ['US Air Force (USB)', 'HFGCS 4.724, 8.992, 11.175, 15.016']]],
  ['Ham HF', 'LSB below 10 MHz, USB above', [
    ['80 m', 'Voice 3.600–4.000 · FT8 3.573 · AM 3.885'],
    ['40 m', 'Voice 7.125–7.300 · FT8 7.074 · AM 7.290'],
    ['30 m', 'CW and data only · FT8 10.136'],
    ['20 m', 'Voice 14.150–14.350 · FT8 14.074 · SSTV 14.230 · Maritime net 14.300'],
    ['17 m', 'Voice 18.110–18.168 · FT8 18.100'],
    ['15 m', 'Voice 21.200–21.450 · FT8 21.074'],
    ['12 m', 'Voice 24.930–24.990 · FT8 24.915'],
    ['10 m', 'Voice 28.300–29.000 · Calling 28.400 · FT8 28.074']]],
  ['AM stations', 'Medium wave, in kHz. These carry far at night.', [
    ['East', '660 and 770 New York · 1020 Pittsburgh · 1030 Boston · 1180 Rochester'],
    ['South', '650 Nashville · 750 Atlanta · 820 Dallas–Fort Worth · 870 New Orleans'],
    ['Midwest', '700 Cincinnati · 720 and 780 Chicago · 760 Detroit · 830 Minneapolis · 1040 Des Moines · 1120 St. Louis'],
    ['West', '640 and 1070 Los Angeles · 850 Denver · 1000 Seattle · 1160 Salt Lake City']]],
];
