// node test.mjs
import assert from 'node:assert/strict';
import { Rt950, CHANNEL_BYTES, parseChannels, encodeChannel, record, changedBlocks, changedChannels, keepEdits,
  fromChirpCsv, addChannels, toChirpCsv, toneText } from './rt950.js';
import { FakeRadio } from './sim.js';
import { LISTS, nearby } from './lists.js';
import { readFileSync } from 'node:fs';

function connect(radio) {
  const rt = new Rt950(radio, { quiet: 60 });
  radio.onData = b => rt.feed(b);
  return rt;
}
async function read(faults) {
  const radio = new FakeRadio(faults);
  return { radio, result: await connect(radio).readAll() };
}

// Every byte must come back exactly, whichever random key was negotiated.
for (let i = 0; i < 8; i++) {
  const { radio, result } = await read(i % 2 ? { lateAck: true } : {});
  assert.deepEqual(result.mem, radio.mem);
  assert.deepEqual(result.aprs, radio.aprs);
  assert.ok(radio.ended, 'radio left programming mode');
  assert.equal(radio.written, undefined, 'reading never writes');
}

const { result } = await read({ dropBlock: 0x0100 });
const ch = parseChannels(result), base = result.mem.slice(0, CHANNEL_BYTES);
assert.deepEqual(ch.map(c => [c.ch, c.name, c.rx, c.tx]), [
  [1, '2M CALL', 146520000, 146520000], [2, 'N2NSA', 443300000, 448300000], [3, 'LISTEN', 462562500, null],
  [4, 'DCS TEST', 146865000, 146265000], [960, 'AIR', 122800000, 122800000]]);
assert.deepEqual([toneText(ch[1].rxTone), toneText(ch[1].txTone)], ['123.0', '88.5']);
assert.deepEqual([toneText(ch[3].rxTone), toneText(ch[3].txTone)], ['D023I', 'D226N']);
const csv = toChirpCsv(ch).split('\r\n');
assert.match(csv[2], /^2,N2NSA,443\.300000,\+,5\.000000,Cross,88\.5,123\.0,.*Tone->Tone,FM/);
assert.match(csv[3], /^3,LISTEN,462\.562500,off,/);
assert.match(csv[4], /^4,DCS TEST,146\.865000,-,0\.600000,Cross,.*226,NR,023,DTCS->DTCS,FM/);

// A radio that stops answering partway is picked up where it left off.
for (const faults of [{ sleepAfter: 60 }, { dieAfter: 120 }]) {
  const { radio, result: r } = await read(faults);
  assert.deepEqual(r.mem, result.mem);
  assert.equal(radio.reopens > 0, 'dieAfter' in faults);
}
await assert.rejects(read({ refuse: true }), /Programming request/);
await assert.rejects(new Rt950(new FakeRadio()).readBlock(0x57, 0), /Read-only/);

// Editing a channel keeps the settings the app doesn't show, and a non-English name.
const old = record(base, 1).slice();
old.set([3, 2, 0x50, 0x3E | 0x80, 0x11, 0x22, 0x33, 0xA0, 0xD6, 0xD0, 0xFF], 12);
const [odd] = parseChannels({ mem: new Uint8Array(CHANNEL_BYTES).fill(0xFF).map((v, i) => i < 32 ? old[i] : v) });
assert.equal(odd.name, '中');
assert.deepEqual(encodeChannel(odd, old), old);
const edited = encodeChannel({ ...odd, name: 'NEW', power: 'Low' }, old);
assert.deepEqual([...edited.slice(12, 20)], [3, 2, 0x52, 0xBE, 0x11, 0x22, 0x33, 0xA0]);
// Listen-only has no transmit frequency at all.
assert.deepEqual([...encodeChannel({ ...odd, txOn: false }, old).slice(4, 8)], [255, 255, 255, 255]);

// A write changes the edited channel and nothing else.
const want = base.slice();
want.set(encodeChannel({ ...ch[1], name: 'TEST' }), 9 * 32);
for (let i = 0; i < 6; i++) {
  const radio = new FakeRadio(), before = radio.mem.slice();
  await connect(radio).writeChannels('RT-950', base, want);
  assert.deepEqual(radio.written, [0x100]);
  before.set(want);
  assert.deepEqual(radio.mem, before);
  assert.equal(await connect(radio).checkChannels(want, [0x100]), 0);
  // Damage elsewhere in the same 4 KB section is noticed too.
  radio.mem[0x0F00] ^= 1;
  assert.equal(await connect(radio).checkChannels(want, [0x100]), 1);
}

// Nothing is written over a change made on the radio, or to another model.
const touched = new FakeRadio();
touched.mem[0x110] = 0x55;
await assert.rejects(connect(touched).writeChannels('RT-950', base, want), /nothing was written/);
await assert.rejects(connect(touched).writeChannels('OTHER', base, want), /Nothing was written/);
assert.equal(touched.written, undefined);

// An unconfirmed block stops the write there, with nothing sent after it. Trying again finishes the job.
const many = want.slice();
for (let i = 20; i < 60; i++) many.set(record(want, 9), i * 32);
const deaf = new FakeRadio({ noAck: 0x0380 });
let started = 0;
await assert.rejects(connect(deaf).writeChannels('RT-950', base, many, () => { started++; }), /Writing 0380/);
assert.equal(started, 1);
assert.equal(deaf.sent.at(-1)[0], 0x57);
assert.equal(deaf.written.at(-1), 0x0380);
await deaf.reopen();
await connect(deaf).writeChannels('RT-950', base, many);
assert.deepEqual(deaf.mem.slice(0, CHANNEL_BYTES), many);
assert.deepEqual(changedBlocks(deaf.mem, many), []);

// Reading the radio again keeps edits and picks up what changed on the radio.
const fresh = base.slice();
fresh.set(record(base, 0), 100 * 32);
const merged = keepEdits(base, want, fresh);
assert.deepEqual(changedChannels(merged, base), [9, 100]);

// Our own CSV comes back as the same channels, listen-only ones without a transmit frequency.
const strip = ({ ch, bad, power, ...c }) => c;
const back = fromChirpCsv(toChirpCsv(ch));
assert.deepEqual(back.channels.map(strip), ch.map(strip).map(c => c.name === 'AIR' ? { ...c, tx: null, txOn: false } : c));
assert.equal(back.listenOnly, 0);

// A list goes into empty channels only, and adding it twice adds nothing.
const head = csv[0], row = (f, name, duplex = '+', comment = '') => `0,${name},${f},${duplex},5.000000,TSQL,88.5,127.3,023,NN,023,Tone->Tone,FM,5.00,,50W,"${comment}",,,,`;
const list = fromChirpCsv([head, row('441.150000', 'KE2AEM'), row('443.300000', 'A long place name', '+', 'W2ABC near Bronx, New York'),
  row('441.150000', 'SAME'), row('51.620000', 'SIXM'), row('462.550000', 'GMRS', ''), ''].join('\r\n'));
assert.deepEqual([list.channels.length, list.skipped, list.listenOnly], [5, 0, 2]);
assert.deepEqual(list.channels.map(c => c.name), ['KE2AEM', 'W2ABC', 'SAME', 'SIXM', 'GMRS']);
const once = addChannels(base, list.channels, 64);
assert.deepEqual([once.added, once.already, once.noRoom], [4, 1, 0]);
assert.deepEqual(changedChannels(base, once.mem), [64, 65, 66, 67]);
assert.equal(addChannels(once.mem, list.channels).added, 0);
assert.throws(() => fromChirpCsv('a,b\r\n1,2\r\n'), /CHIRP/);

// Ready-made lists fit the radio, and transmit only on the 2 m, 1.25 m and 70 cm calling frequencies.
for (const l of LISTS) {
  const { mem, added } = addChannels(new Uint8Array(CHANNEL_BYTES).fill(0xFF), l.channels);
  assert.equal(added, l.channels.length, l.title);
  assert.deepEqual(parseChannels({ mem }).map(c => [c.name, c.rx, c.tx]), l.channels.map(c => [c.name, c.rx, c.tx]));
}
assert.deepEqual(LISTS.flatMap(l => l.channels.filter(c => c.txOn).map(c => c.rx / 1e6)), [146.52, 223.5, 446]);
assert.deepEqual([1, 7, 8, 14, 15, 22].map(n => LISTS.find(l => l.title === 'FRS / GMRS').channels[n - 1].rx / 1e6), [462.5625, 462.7125, 467.5625, 467.7125, 462.55, 462.725]);
assert.deepEqual([23, 24, 26, 40].map(n => LISTS.find(l => l.title === 'CB').channels[n - 1].rx / 1e6), [27.255, 27.235, 27.265, 27.405]);

const { rows } = JSON.parse(readFileSync(new URL('data/repeaters.json', import.meta.url)));
const near = nearby(rows, 40.8, -73.9, 25, [0, 1]);
assert.ok(near.length > 20 && near.every(c => c.away <= 25 && c.rx < 200e6 && (c.rx > 100e6) === c.txOn));
addChannels(new Uint8Array(CHANNEL_BYTES).fill(0xFF), nearby(rows, 40.8, -73.9, 100, [0, 1, 2, 4]));

console.log('All tests passed');
