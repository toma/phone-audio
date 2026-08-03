export * from "./dsp.js";
export { Mulaw, readPcm16le, writePcm16le, pcmToWav } from "./pcm.js";
/** One encoder per uninterrupted 16 kHz PCM16LE stream. */
export declare class PhoneEncoder {
    private readonly resampler;
    private closed;
    push(pcm16le: Uint8Array): Uint8Array;
    finish(): void;
}
