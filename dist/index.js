import { StreamingPCM16kTo8kResampler } from "./dsp.js";
import { Mulaw } from "./pcm.js";
export * from "./dsp.js";
export { Mulaw, readPcm16le, writePcm16le, pcmToWav } from "./pcm.js";
/** One encoder per uninterrupted 16 kHz PCM16LE stream. */
export class PhoneEncoder {
    resampler = new StreamingPCM16kTo8kResampler();
    closed = false;
    push(pcm16le) {
        if (this.closed)
            throw new Error("Encoder is finished");
        return Mulaw.encode(this.resampler.processBuffer(pcm16le));
    }
    finish() {
        this.resampler.finish();
        this.closed = true;
    }
}
