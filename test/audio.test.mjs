import test from "node:test";
import assert from "node:assert/strict";
import {
  Mulaw,
  PhoneEncoder,
  StreamingPCM16kTo8kResampler as Down,
  StreamingLeadingSilenceTrimmer as Trim,
  StreamingTelephonyPresenceBoost as Shelf,
  TelephonyComfortNoise as Noise,
  pcmToWav,
  readPcm16le,
  writePcm16le,
} from "@toma.com/phone-audio";
const tone = (hz, n, rate = 16000) =>
  Int16Array.from({ length: n }, (_, i) =>
    Math.round(16000 * Math.sin((i * 2 * Math.PI * hz) / rate)),
  );
const rms = (a) => Math.sqrt(a.reduce((n, x) => n + x * x, 0) / a.length);
const seeded = () => {
  let n = 23;
  return () =>
    ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) + 0.5) / 4294967296;
};
const encoder = (chunks) => {
  const e = new PhoneEncoder();
  const out = Buffer.concat(chunks.map((b) => e.push(b)));
  e.finish();
  return out;
};

test("G.711 wire codes for zero, both polarities and full scale", () => {
  assert.deepEqual(
    [...Mulaw.encode(Int16Array.of(0, 32124, -32124, 8, -8))],
    [255, 128, 0, 254, 126],
  );
  assert.deepEqual(
    [...Mulaw.decode(Uint8Array.of(255, 127, 128, 0, 254, 126))],
    [0, 0, 32124, -32124, 8, -8],
  );
});
test("all 256 codes round-trip except negative zero canonicalizes to positive zero", () => {
  for (let i = 0; i < 256; i++)
    assert.equal(
      Mulaw.encode(Mulaw.decode(Uint8Array.of(i)))[0],
      i === 127 ? 255 : i,
    );
});
test("little-endian IO works on a view that begins at an odd offset", () => {
  const x = Int16Array.of(-32768, -1, 0, 1, 32767);
  const b = new Uint8Array(11);
  b.set(writePcm16le(x), 1);
  assert.deepEqual(readPcm16le(b.subarray(1)), x);
  assert.throws(() => readPcm16le(b), /Incomplete/);
});
test("partition-invariance: odd byte boundaries, empty chunks and odd totals of complete samples", () => {
  const data = writePcm16le(tone(500, 1301)),
    expected = encoder([data]);
  assert.equal(expected.length, 651);
  for (const width of [1, 2, 3, 7, 16, 319, 320, 641]) {
    const chunks = [];
    for (let i = 0; i < data.length; i += width)
      chunks.push(data.subarray(i, i + width), new Uint8Array(0));
    assert.deepEqual(encoder(chunks), expected);
  }
});
test("explicitly rejects an incomplete last sample, accepts its missing byte, and closes", () => {
  const e = new PhoneEncoder();
  e.push(Uint8Array.of(1));
  assert.throws(() => e.finish(), /Incomplete/);
  e.push(Uint8Array.of(0));
  e.finish();
  assert.throws(() => e.push(new Uint8Array(0)), /finished/);
});
test("downsampler rejects aliasing while preserving speech-band energy", () => {
  const measure = (hz) => rms(new Down().process(tone(hz, 8000)).subarray(50));
  assert.ok(measure(800) > 10000);
  assert.ok(measure(6000) < measure(800) * 0.02);
});
test("reset drops state, including pending low byte", () => {
  const d = new Down();
  d.process(tone(500, 101));
  d.processBuffer(Uint8Array.of(7));
  d.reset();
  d.finish();
  assert.deepEqual(
    d.process(tone(1234, 255)),
    new Down().process(tone(1234, 255)),
  );
});
test("trimmer leaves one window of preroll before speech and passes later chunks unchanged", () => {
  const tr = new Trim("mulaw_8000");
  assert.equal(tr.push(new Uint8Array(800).fill(255)).length, 0);
  const chunk = Uint8Array.from({ length: 160 }, () => 128);
  assert.equal(tr.push(chunk).length, 320);
  assert.equal(tr.trimmedMs, 80);
  assert.equal(tr.push(chunk), chunk);
});
test("quiet input is not deleted on flush or when the safety limit is reached", () => {
  const tr = new Trim("pcm_16000");
  tr.push(Uint8Array.of(1));
  assert.deepEqual([...tr.flush()], [1]);
  assert.equal(
    new Trim("mulaw_8000").push(new Uint8Array(4800).fill(255)).length,
    4800,
  );
});
test("presence shelf is continuous across boundaries and lifts the upper voice band", () => {
  const x = tone(3000, 600, 8000),
    a = new Shelf(6),
    y = a.processPCM(x);
  const b = new Shelf(6);
  assert.deepEqual(
    [...b.processPCM(x.subarray(0, 157)), ...b.processPCM(x.subarray(157))],
    [...y],
  );
  assert.ok(rms(y) > rms(x) * 1.3);
});
test("shaped noise is deterministic with an injected random source and validates input", () => {
  const a = new Noise(-42, seeded()),
    b = new Noise(-42, seeded());
  const x = a.generatePcm16(8000);
  assert.deepEqual([...b.generatePcm16(123), ...b.generatePcm16(7877)], [...x]);
  assert.ok(rms(x) > 150 && rms(x) < 400);
  assert.throws(() => a.generatePcm16(-1));
  assert.throws(() => new Noise(1));
  assert.equal(a.mixMulaw(new Uint8Array(160).fill(255)).length, 160);
});
test("audition WAV is mono PCM16LE, not raw μ-law mislabeled as WAV", () => {
  const wav = pcmToWav(Int16Array.of(-20, 20), 8000),
    b = Buffer.from(wav);
  assert.equal(b.toString("ascii", 0, 4), "RIFF");
  assert.equal(b.readUInt32LE(24), 8000);
  assert.equal(b.readUInt32LE(40), 4);
  assert.equal(b.readInt16LE(44), -20);
  assert.throws(() => pcmToWav(new Int16Array(), NaN));
});
