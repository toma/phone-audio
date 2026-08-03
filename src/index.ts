import { StreamingPCM16kTo8kResampler } from "./dsp.js";
import { Mulaw } from "./pcm.js";
export * from "./dsp.js";
export { Mulaw, readPcm16le, writePcm16le, pcmToWav } from "./pcm.js";

/** One encoder per uninterrupted 16 kHz PCM16LE stream. */
export class PhoneEncoder {
  private readonly resampler = new StreamingPCM16kTo8kResampler();
  private closed = false;

  push(pcm16le: Uint8Array): Uint8Array {
    if (this.closed) throw new Error("Encoder is finished");
    return Mulaw.encode(this.resampler.processBuffer(pcm16le));
  }

  finish(): void {
    this.resampler.finish();
    this.closed = true;
  }
}
