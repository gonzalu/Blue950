// A pretend radio for testing the reader without hardware.
import { PLAIN, keyFromFrame, xor } from './rt950.js';

const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));

function record(mhz, txMhz, rxTone, txTone, flags, name) {
  const b = new Uint8Array(32).fill(0xFF);
  const bcd = f => {
    let v = Math.round(f * 1e5);
    return [0, 0, 0, 0].map(() => { const d = v % 100; v = Math.floor(v / 100); return Math.floor(d / 10) << 4 | d % 10; });
  };
  b.set(bcd(mhz), 0);
  if (txMhz) b.set(bcd(txMhz), 4);
  b.set([rxTone & 255, rxTone >> 8, txTone & 255, txTone >> 8, 0, 0, 0, flags], 8);
  b.set(ascii(name), 20);
  return b;
}

export class FakeRadio {
  // faults: { dropBlock, lateAck, refuse, sleepAfter, dieAfter, noAck }
  // sleepAfter: silent after that many blocks until a new handshake.
  // dieAfter: silent after that many blocks until a new connection.
  constructor(faults = {}) {
    this.faults = { ...faults };
    this.sent = [];
    this.mem = new Uint8Array(0x10000).fill(0xFF);
    this.aprs = Uint8Array.from({ length: 128 }, (_, i) => i);
    this.mem.set(record(146.52, 146.52, 0, 0, 0x06, '2M CALL'), 0);
    this.mem.set(record(443.3, 448.3, 1230, 885, 0x06, 'N2NSA'), 32);
    this.mem.set(record(462.5625, null, 0, 0, 0x44, 'LISTEN'), 64);
    this.mem.set(record(146.865, 146.265, 105 + 1, 38, 0x02, 'DCS TEST'), 96);
    this.mem.set(record(122.8, 122.8, 0, 0, 0x05, 'AIR'), 959 * 32);
    for (let i = 0xE000; i < 0x10000; i++) this.mem[i] = i * 7 & 255; // calibration
    // Every byte value, so the decryption's skip rules get exercised.
    for (let i = 0; i < 256; i++) this.mem[0xA000 + i] = i;
    this.ended = false;
    this.blocks = 0;
    this.reopens = 0;
  }

  async reopen() { this.reopens++; this.blocks = 0; this.dead = false; }

  async write(bytes) {
    this.sent.push(bytes);
    const s = String.fromCharCode(...bytes);
    if (this.dead) return;
    if (s === 'PROGRAMBT9000U') this.blocks = 0;
    if (s === 'PROGRAMBT9000U') return this.faults.refuse ? undefined : this.reply([6]);
    if (s === 'F') return this.reply([...(this.faults.lateAck ? [6] : []), ...new Uint8Array(16).fill(0x31)]);
    if (s === 'M') return this.reply(ascii('RT-950      '));
    if (s.startsWith('SEND') && bytes.length === 25) { this.key = keyFromFrame(bytes); return this.reply([6]); }
    if (s === 'E') { this.ended = true; return; }
    const addr = bytes[1] << 8 | bytes[2];
    if (bytes.length === 132 && bytes[0] === 0x57) {
      if (addr >= 0x7800) throw new Error(`Wrote outside channel memory: ${addr.toString(16)}`);
      this.written = [...this.written || [], addr];
      if (this.faults.noAck === addr) { this.faults.noAck = null; this.dead = true; return; }
      this.mem.set(xor(bytes.slice(4), this.key), addr);
      return this.reply([6]);
    }
    if (bytes.length !== 4 || ![0x52, 0x54].includes(bytes[0])) throw new Error(`Unknown command: ${bytes}`);
    if (this.blocks >= this.faults.dieAfter) { this.dead = true; return; }
    if (this.blocks >= this.faults.sleepAfter) return;
    this.blocks++;
    const data = bytes[0] === 0x54 ? this.aprs : this.mem.slice(addr, addr + 128);
    let out = [bytes[0], bytes[1], bytes[2], bytes[3], ...(bytes[0] === 0x52 && addr >= PLAIN ? data : xor(data, this.key))];
    if (this.faults.dropBlock === addr) { this.faults.dropBlock = null; out = out.slice(0, 60); }
    this.reply(out);
  }

  // Real Bluetooth delivers 20 bytes at a time.
  reply(bytes) {
    (globalThis.setImmediate ?? setTimeout)(() => { for (let i = 0; i < bytes.length; i += 20) this.onData(bytes.slice(i, i + 20)); });
  }
}
