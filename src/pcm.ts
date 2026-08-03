/** Encode and decode little-endian signed 16-bit mono samples, independent of host endianness. */
export function readPcm16le(bytes: Uint8Array): Int16Array {
  if (bytes.byteLength % 2) throw new RangeError("Incomplete PCM16 sample");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Int16Array.from({ length: bytes.length / 2 }, (_, i) =>
    view.getInt16(i * 2, true),
  );
}

export function writePcm16le(samples: Int16Array): Uint8Array {
  const result = new Uint8Array(samples.length * 2);
  const view = new DataView(result.buffer);
  for (let i = 0; i < samples.length; i++)
    view.setInt16(i * 2, samples[i], true);
  return result;
}

export function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const result = new Uint8Array(a.length + b.length);
  result.set(a);
  result.set(b, a.length);
  return result;
}

/** G.711 μ-law: one sign, three segment and four interval bits, transmitted complemented. */
export const Mulaw = {
  encode(samples: Int16Array): Uint8Array {
    return Uint8Array.from(samples, (sample) => {
      const biased = Math.min(32635, Math.abs(sample)) + 132;
      const segment = Math.floor(Math.log2(biased)) - 7;
      const interval = Math.floor(biased / 2 ** (segment + 3)) % 16;
      return 255 - ((sample < 0 ? 128 : 0) + segment * 16 + interval);
    });
  },
  decode(bytes: Uint8Array): Int16Array {
    return Int16Array.from(bytes, (byte) => {
      const word = 255 - byte;
      const segment = Math.floor(word / 16) % 8;
      const magnitude = (132 + 8 * (word % 16)) * 2 ** segment - 132;
      return word >= 128 ? -magnitude : magnitude;
    });
  },
};

/** A canonical mono PCM16 RIFF/WAVE file, useful for auditioning a stream locally. */
export function pcmToWav(samples: Int16Array, sampleRate: number): Uint8Array {
  if (
    !Number.isSafeInteger(sampleRate) ||
    sampleRate < 1 ||
    sampleRate > 0x7fffffff
  )
    throw new RangeError("Invalid sample rate");
  const bytes = samples.length * 2;
  if (bytes > 0xffffffff - 36) throw new RangeError("PCM too large for RIFF");
  const wav = new Uint8Array(44 + bytes);
  const view = new DataView(wav.buffer);
  const tag = (offset: number, text: string) =>
    wav.set(new TextEncoder().encode(text), offset);
  tag(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, bytes, true);
  wav.set(writePcm16le(samples), 44);
  return wav;
}
