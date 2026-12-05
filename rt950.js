// RT-950 Pro clone protocol (for the Radioddity Trivox).
//
// Protocol and memory format follow the MIT-licensed CHIRP driver work by
// Nathan G. Barguss (2E0NBS, (c) 2025) and Nivin Goonesekera (VK3NWG, (c) 2026):
// https://github.com/nivingoonesekera/Radtel-RT-950Pro-BLE-bridge-for-CHIRP-and-CPS
//
// Only channel memory is ever written, one block at a time, and the radio must confirm
// each block before the next is sent. One developer's radio stopped transmitting
// properly after a tool sent blocks without waiting for confirmation.

const sleep = ms => new Promise(r => setTimeout(r, ms));
const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));
export const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join(' ');

const BLOCK = 0x80;
export const CHANNEL_SIZE = 32;

export const CHANNEL_BYTES = 0x7800; // 960 channels; nothing from here up is ever written
const SECTOR = 0x1000;
const MEMORY = 0x10000;
export const PLAIN = 0xF000; // from here up the radio sends data unencrypted

const KEYS = ['BHT ', 'CO 7', 'A ES', ' EIY', 'M PQ', 'XN Y', 'RVB ', ' HQP', 'W RC', 'MS N',
  ' SAT', 'K DH', 'ZO R', 'C SL', '6RB ', ' JCG', 'PN V', 'J PK', 'EK L', 'I LZ'].map(ascii);

// The frame carries 19 random key numbers; its first byte says which one counts.
export function keyFromFrame(frame) {
  const code = frame[4];
  const idx = (code & 0x20 ? (code - 0x20) * 2 + 1 : (code - 0x10) * 2) + 1;
  return KEYS[frame[4 + idx]];
}

// Its own inverse, so the same function encrypts and decrypts.
export function xor(data, key) {
  return data.map((v, i) => {
    const k = key[i % key.length];
    return k === 0x20 || v === 0 || v === 0xFF || v === k || v === (k ^ 0xFF) ? v : v ^ k;
  });
}

export class Rt950 {
  // link.write(bytes) sends to the radio; feed() takes whatever it sends back.
  // link.reopen(), if there is one, makes a fresh Bluetooth connection.
  constructor(link, { log = () => {}, progress = () => {}, quiet = 3000 } = {}) {
    Object.assign(this, { link, log, progress, quiet, buf: [], closed: false, wake: null, lastRx: 0 });
  }

  feed(bytes) { this.buf.push(...bytes); this.lastRx = Date.now(); this.wake?.(); }
  drop() { this.closed = true; this.wake?.(); }

  // Gives up after `ms` of silence, however long the whole reply takes.
  async take(n, ms, what) {
    const start = Date.now();
    while (this.buf.length < n) {
      if (this.closed) throw new Error('The radio dropped the Bluetooth link.');
      const left = Math.max(start, this.lastRx) + ms - Date.now();
      if (left <= 0) throw new Error(`${what}: got ${this.buf.length} of ${n} bytes (${hex(this.buf.slice(0, 24)) || 'nothing'})`);
      await new Promise(r => { this.wake = r; setTimeout(r, left); });
    }
    return Uint8Array.from(this.buf.splice(0, n));
  }

  // Wait until the radio has stopped talking, then discard what it said.
  async flush() {
    for (let n = -1; n !== this.buf.length;) { n = this.buf.length; await sleep(250); }
    this.buf = [];
  }

  async handshake() {
    for (let attempt = 1; ; attempt++) {
      try { return await this._handshake(); }
      catch (e) {
        this.log(`Handshake try ${attempt}: ${e.message}`);
        if (attempt === 3 || this.closed) throw e;
        await this.flush();
      }
    }
  }

  async _handshake() {
    await this.link.write(ascii('PROGRAMBT9000U'));
    const ack = await this.take(1, 2500, 'Programming request');
    if (ack[0] !== 6) throw new Error(`Programming request refused (${hex(ack)})`);
    this.inProgramMode = true;

    await this.link.write(ascii('F'));
    let ident = await this.take(16, 2500, 'Radio ident');
    // A late duplicate ACK can arrive first and shift everything by a byte.
    for (let i = 0; i < 4 && ident[0] === 6; i++) {
      ident = Uint8Array.of(...ident.slice(1), ...await this.take(1, 2500, 'Radio ident'));
    }
    this.log(`Ident: ${hex(ident)}`);

    await this.link.write(ascii('M'));
    const model = await this.take(12, 2500, 'Model name');
    this.log(`Model: ${hex(model)}`);

    const rnd = n => Math.floor(Math.random() * n);
    const frame = new Uint8Array(25);
    frame.set(ascii('SEND'));
    frame[4] = ((1 + rnd(2)) << 4) | rnd(5);
    for (let i = 5; i < 24; i++) frame[i] = rnd(20);
    await this.link.write(frame);
    const ok = await this.take(1, 2500, 'Key exchange');
    if (ok[0] !== 6) throw new Error(`Key exchange refused (${hex(ok)})`);
    this.key = keyFromFrame(frame);
    this.session = { start: Date.now(), blocks: 0 };
    return String.fromCharCode(...model.filter(b => b >= 32 && b < 127)).trim() || '(no name)';
  }

  async readBlock(cmd, addr) {
    if (cmd !== 0x52 && cmd !== 0x54) throw new Error('Read-only: refusing to send that command');
    // The radio can stop answering partway through, so try harder each time.
    const steps = ['resend', 'handshake', 'reconnect', 'reconnect'];
    for (;;) {
      try {
        await this.link.write(Uint8Array.of(cmd, addr >> 8, addr & 0xFF, BLOCK));
        const r = await this.take(4 + BLOCK, this.quiet, `Block ${addr.toString(16).padStart(4, '0')}`);
        // If replies echo the address, hold every later block to it.
        const echoed = r[1] === addr >> 8 && r[2] === (addr & 0xFF) && r[3] === BLOCK;
        if (this.echoes === undefined) { this.echoes = echoed; this.log(`First reply header: ${hex(r.slice(0, 4))}`); }
        if (this.echoes && !echoed) throw new Error(`Block ${addr.toString(16)}: reply is for another address (${hex(r.slice(0, 4))})`);
        this.session.blocks++;
        return cmd === 0x52 && addr >= PLAIN ? r.slice(4) : xor(r.slice(4), this.key);
      } catch (e) {
        const s = this.session;
        this.log(`${e.message} [${s.blocks} blocks, ${((Date.now() - s.start) / 1000).toFixed(1)} s since handshake]`);
        let step = steps.shift();
        if (step && this.closed) step = 'reconnect';
        if (!step || (step === 'reconnect' && !this.link.reopen)) throw e;
        this.log(`Recovering: ${step}`);
        try {
          if (step === 'reconnect') { await this.link.reopen(); this.closed = false; }
          await this.flush();
          if (step !== 'resend') await this.handshake();
        } catch (e2) { this.log(`Recovery failed: ${e2.message}`); }
      }
    }
  }

  // Runs one job in programming mode, and takes the radio back out of it afterward.
  async session(job) {
    try { return await job(await this.handshake()); }
    finally {
      if (this.inProgramMode && !this.closed) {
        try { await this.link.write(ascii('E')); } catch (e) { this.log(`Could not send END: ${e.message}`); }
      }
    }
  }

  // Reads everything, calibration included, so a backup is complete.
  readAll() {
    return this.session(async model => {
      this.log(`Radio says it is: ${model}`);
      const mem = new Uint8Array(MEMORY), total = MEMORY / BLOCK + 1;
      for (let a = 0; a < MEMORY; a += BLOCK) {
        mem.set(await this.readBlock(0x52, a), a);
        this.progress(a / BLOCK + 1, total);
      }
      const aprs = await this.readBlock(0x54, 0);
      this.progress(total, total);
      return { model, mem, aprs };
    });
  }

  // Writes the blocks that differ between `before` (what was last read) and `after`.
  // Nothing is written unless the radio still holds one or the other. `starting` is
  // called just before the first write.
  writeChannels(model, before, after, starting = () => {}) {
    return this.session(async found => {
      if (found !== model) throw new Error(`These channels are from “${model}” but the radio says it is “${found}”. Nothing was written.`);
      const addrs = changedBlocks(before, after), total = addrs.length * 2;
      for (const [i, a] of addrs.entries()) {
        const now = await this.readBlock(0x52, a);
        if (!same(now, before.subarray(a, a + BLOCK)) && !same(now, after.subarray(a, a + BLOCK))) {
          throw new Error('The radio’s channels have changed since they were last read, so nothing was written. Read the radio again; your edits are kept.');
        }
        this.progress(i + 1, total);
      }
      await this.flush();
      starting();
      // Stops at the first problem and sends nothing more, not even END: a radio that
      // missed part of a block would take whatever came next as the rest of it.
      this.inProgramMode = false;
      for (const [i, a] of addrs.entries()) {
        const what = `Writing ${a.toString(16).padStart(4, '0')}`;
        if (a + BLOCK > CHANNEL_BYTES) throw new Error(`${what}: outside channel memory`);
        if (this.buf.length) throw new Error(`${what}: unexpected data from the radio (${hex(this.buf.slice(0, 16))})`);
        await this.link.write(Uint8Array.of(0x57, a >> 8, a & 0xFF, BLOCK, ...xor(after.slice(a, a + BLOCK), this.key)));
        const ack = await this.take(1, this.quiet * 3, what);
        if (ack[0] !== 6) throw new Error(`${what}: the radio answered ${hex([...ack, ...this.buf.slice(0, 16)])}`);
        this.progress(addrs.length + i + 1, total);
      }
      this.inProgramMode = true;
    });
  }

  // Reads back every 4 KB section that was written to. Returns how many blocks are wrong.
  checkChannels(want, addrs) {
    return this.session(async () => {
      const sectors = [...new Set(addrs.map(a => a - a % SECTOR))];
      const all = sectors.flatMap(s => Array.from({ length: SECTOR / BLOCK }, (_, i) => s + i * BLOCK)).filter(a => a < CHANNEL_BYTES);
      let wrong = 0;
      for (const [i, a] of all.entries()) {
        wrong += !same(await this.readBlock(0x52, a), want.subarray(a, a + BLOCK));
        this.progress(i + 1, all.length);
      }
      return wrong;
    });
  }
}

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

export function changedBlocks(before, after) {
  const out = [];
  for (let a = 0; a < CHANNEL_BYTES; a += BLOCK) if (!same(before.subarray(a, a + BLOCK), after.subarray(a, a + BLOCK))) out.push(a);
  return out;
}

export const record = (mem, i) => mem.subarray(i * CHANNEL_SIZE, (i + 1) * CHANNEL_SIZE);
export const CHANNELS = CHANNEL_BYTES / CHANNEL_SIZE;

// Numbers (from 0) of the channels that differ.
export const changedChannels = (a, b) => [...Array(CHANNELS).keys()].filter(i => !same(record(a, i), record(b, i)));

// A fresh read of the radio, with the edits made since the last one put back on top.
export function keepEdits(base, edited, fresh) {
  const out = fresh.slice(0, CHANNEL_BYTES);
  for (const i of changedChannels(base, edited)) out.set(record(edited, i), i * CHANNEL_SIZE);
  return out;
}

// ---- Channel records -------------------------------------------------------

export const DCS = ('023 025 026 031 032 036 043 047 051 053 054 065 071 072 073 074 114 115 116 122 125 131 132 134 143 145 '
  + '152 155 156 162 165 172 174 205 212 223 225 226 243 244 245 246 251 252 255 261 263 265 266 271 274 306 311 315 '
  + '325 331 332 343 346 351 356 364 365 371 411 412 413 423 431 432 445 446 452 454 455 462 464 465 466 503 506 516 '
  + '523 526 532 546 565 606 612 624 627 631 632 645 654 662 664 703 712 723 731 732 734 743 754').split(' ');

// Packed BCD, lowest digits first, in 10 Hz steps. null = empty, NaN = not a frequency.
function freq(b) {
  if (b.every(x => x === 0 || x === 0xFF)) return null;
  let v = 0;
  for (const x of [...b].reverse()) {
    if (x >> 4 > 9 || (x & 15) > 9) return NaN;
    v = v * 100 + (x >> 4) * 10 + (x & 15);
  }
  return v * 10;
}

function tone(lo, hi) {
  const v = hi << 8 | lo;
  if (v === 0 || v === 0xFFFF) return null;
  if (hi) return { hz: (v / 10).toFixed(1) };
  return lo <= DCS.length * 2 ? { dcs: DCS[(lo - 1) % DCS.length], pol: lo > DCS.length ? 'R' : 'N' } : null;
}

function nameOf(b) {
  const end = b.subarray(20, 32).findIndex(x => x === 0 || x === 0xFF);
  return new TextDecoder('gbk').decode(b.subarray(20, end < 0 ? 32 : 20 + end));
}

export function parseChannels({ mem }) {
  const out = [];
  for (let i = 0; i < CHANNELS; i++) {
    const b = record(mem, i), rx = freq(b.subarray(0, 4));
    if (rx === null) continue;
    const tx = freq(b.subarray(4, 8));
    out.push({
      ch: i + 1, rx, tx, bad: Number.isNaN(rx) || Number.isNaN(tx),
      name: nameOf(b), rxTone: tone(b[8], b[9]), txTone: tone(b[10], b[11]),
      power: ['High', 'Medium', 'Low'][Math.min(b[14] & 15, 2)],
      narrow: !!(b[15] & 0x40), scan: !!(b[15] & 0x04), txOn: !!(b[15] & 0x02), am: !!(b[15] & 0x01),
    });
  }
  return out;
}

const bcd = hz => {
  let v = hz === null ? NaN : Math.round(hz / 10);
  return [0, 0, 0, 0].map(() => { if (Number.isNaN(v)) return 0xFF; const d = v % 100; v = Math.floor(v / 100); return Math.floor(d / 10) << 4 | d % 10; });
};

function toneBytes(t) {
  if (!t) return [0, 0];
  if (t.hz) { const v = Math.round(t.hz * 10); return [v & 255, v >> 8]; }
  const i = DCS.indexOf(t.dcs);
  if (i < 0) throw new Error(`Unknown DCS code ${t.dcs}`);
  return [i + 1 + (t.pol === 'R' ? DCS.length : 0), 0];
}

// The reverse of one parseChannels() entry. Give it the channel's old record to keep the
// settings this app doesn't edit (signaling, scrambler, busy lock and so on).
export function encodeChannel(c, old) {
  const b = new Uint8Array(CHANNEL_SIZE).fill(0xFF), keep = old && freq(old.subarray(0, 4)) !== null;
  if (keep) b.set(old); else b.set([0, 0, 0, 0], 12);
  b.set(bcd(c.rx), 0);
  b.set(bcd(c.txOn ? c.tx : null), 4);
  b.set([...toneBytes(c.rxTone), ...toneBytes(c.txTone)], 8);
  b[14] = b[14] & 0xF0 | ['High', 'Medium', 'Low'].indexOf(c.power);
  b[15] = b[15] & 0xB8 | (c.narrow ? 0x40 : 0) | (c.scan ? 0x04 : 0) | (c.txOn ? 0x02 : 0) | (c.am ? 0x01 : 0);
  if (!keep || nameOf(old) !== c.name) {
    if (!/^[ -~]{0,12}$/.test(c.name)) throw new Error(`The name must be up to 12 plain characters: ${c.name}`);
    b.fill(0xFF, 20).set(ascii(c.name), 20);
  }
  return b;
}

// US ham bands the radio is sold to transmit on. Imported channels outside them, 6 m
// included, come in as listen-only.
export const isHam = hz => [[144e6, 148e6], [222e6, 225e6], [420e6, 450e6]].some(([lo, hi]) => hz >= lo && hz <= hi);

function csvRows(text) {
  const rows = [[]];
  for (const [, quoted, plain, end] of text.replace(/^\uFEFF/, '').matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1).push(quoted?.replace(/""/g, '"') ?? plain);
    if (end !== ',') rows.push([]);
  }
  const [head, ...body] = rows.filter(r => r.length > 1);
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

// CHIRP (or RepeaterBook) CSV to channels. Also counts what was skipped (the radio can't
// receive it) and what was made listen-only.
export function fromChirpCsv(text) {
  const channels = [];
  let skipped = 0, listenOnly = 0;
  const rows = csvRows(text);
  if (!rows.length || !('rToneFreq' in rows[0])) throw new Error('That isn’t a CHIRP channel list.');
  for (const r of rows) {
    const rx = Math.round(r.Frequency * 1e6), off = Math.round(r.Offset * 1e6) || 0;
    let tx = r.Duplex === 'off' ? null : { '+': rx + off, '-': rx - off, split: off }[r.Duplex] ?? rx;
    if (!['FM', 'NFM', 'AM'].includes(r.Mode) || !(rx >= 18e6 && rx < 1000e6)) { skipped++; continue; }
    if (tx !== null && !isHam(tx)) { tx = null; listenOnly++; }
    const hz = f => ({ hz: (+f).toFixed(1) });
    const dcs = (code, i) => ({ dcs: code.padStart(3, '0'), pol: r.DtcsPolarity[i] === 'R' ? 'R' : 'N' });
    const [t, c] = r.Tone === 'Cross' ? r.CrossMode.split('->') : [];
    const txTone = r.Tone === 'Tone' || t === 'Tone' ? hz(r.rToneFreq) : r.Tone === 'TSQL' ? hz(r.cToneFreq)
      : r.Tone === 'DTCS' || t === 'DTCS' ? dcs(r.DtcsCode, 0) : null;
    const rxTone = r.Tone === 'TSQL' || c === 'Tone' ? hz(r.cToneFreq)
      : r.Tone === 'DTCS' ? dcs(r.DtcsCode, 1) : c === 'DTCS' ? dcs(r.RxDtcsCode || r.DtcsCode, 1) : null;
    let name = r.Name.replace(/[^ -~]/g, '').trim();
    // RepeaterBook comments start with the callsign, which beats a cut-off place name.
    if (name.length > 12) name = (/^[A-Z0-9]{1,2}\d[A-Z]{1,4}\b/.exec(r.Comment)?.[0] ?? name).slice(0, 12).trim();
    channels.push({ name, rx, tx, txTone, rxTone, power: 'High', narrow: r.Mode === 'NFM', scan: r.Skip !== 'S', txOn: tx !== null, am: r.Mode === 'AM' });
  }
  return { channels, skipped, listenOnly };
}

// Puts channels into empty slots from number `first` (from 0), leaving the ones already there alone.
export function addChannels(mem, channels, first = 0) {
  const out = mem.slice(), key = c => [c.rx, c.txOn ? c.tx : null, toneText(c.txTone), toneText(c.rxTone)].join();
  const have = new Set(parseChannels({ mem }).map(key));
  const todo = channels.filter(c => !have.has(key(c)) && have.add(key(c)));
  let added = 0;
  for (let i = first; i < CHANNELS && added < todo.length; i++) {
    if (isEmpty(out, i)) out.set(encodeChannel(todo[added++]), i * CHANNEL_SIZE);
  }
  return { mem: out, added, already: channels.length - todo.length, noRoom: todo.length - added };
}
export const isEmpty = (mem, i) => freq(record(mem, i).subarray(0, 4)) === null;

export const toneText = t => !t ? '' : t.hz || `D${t.dcs}${t.pol === 'R' ? 'I' : 'N'}`;

export function toChirpCsv(channels) {
  const rows = ['Location,Name,Frequency,Duplex,Offset,Tone,rToneFreq,cToneFreq,DtcsCode,DtcsPolarity,RxDtcsCode,CrossMode,Mode,TStep,Skip,Power,Comment,URCALL,RPT1CALL,RPT2CALL,DVCODE'];
  for (const c of channels.filter(c => !c.bad)) {
    const diff = c.tx === null ? 0 : c.tx - c.rx;
    const [duplex, offset] = c.tx === null || !c.txOn ? ['off', 0]
      : !diff ? ['', 0]
      : Math.abs(diff) > 70e6 ? ['split', c.tx]
      : [diff > 0 ? '+' : '-', Math.abs(diff)];
    const t = c.txTone, r = c.rxTone;
    const kind = x => !x ? '' : x.hz ? 'Tone' : 'DTCS';
    const mode = !t && !r ? ''
      : t?.hz && !r ? 'Tone'
      : t?.hz && t.hz === r?.hz ? 'TSQL'
      : t?.dcs && t.dcs === r?.dcs ? 'DTCS'
      : 'Cross';
    const mhz = hz => (hz / 1e6).toFixed(6);
    const name = /[",]/.test(c.name) ? `"${c.name.replace(/"/g, '""')}"` : c.name;
    rows.push([c.ch, name, mhz(c.rx), duplex, mhz(offset), mode, t?.hz || '88.5', r?.hz || '88.5',
      t?.dcs || '023', (t?.pol || 'N') + (r?.pol || 'N'), r?.dcs || '023',
      mode === 'Cross' ? `${kind(t)}->${kind(r)}` : 'Tone->Tone',
      c.am ? 'AM' : c.narrow ? 'NFM' : 'FM', '5.00', c.scan ? '' : 'S',
      { High: '10W', Medium: '5.0W', Low: '1.0W' }[c.power], '', '', '', '', ''].join(','));
  }
  return rows.join('\r\n') + '\r\n';
}
