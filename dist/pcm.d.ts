/** Encode and decode little-endian signed 16-bit mono samples, independent of host endianness. */
export declare function readPcm16le(bytes: Uint8Array): Int16Array;
export declare function writePcm16le(samples: Int16Array): Uint8Array;
export declare function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array;
/** G.711 μ-law: one sign, three segment and four interval bits, transmitted complemented. */
export declare const Mulaw: {
    encode(samples: Int16Array): Uint8Array;
    decode(bytes: Uint8Array): Int16Array;
};
/** A canonical mono PCM16 RIFF/WAVE file, useful for auditioning a stream locally. */
export declare function pcmToWav(samples: Int16Array, sampleRate: number): Uint8Array;
