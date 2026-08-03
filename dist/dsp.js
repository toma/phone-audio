import { Mulaw, concatBytes, readPcm16le } from "./pcm.js";
const INT16_MAX = 32767;
const INT16_MIN = -32768;
const STREAMING_RESAMPLE_INPUT_RATE = 16000;
const STREAMING_RESAMPLE_TAPS = 63;
const STREAMING_RESAMPLE_CUTOFF_HZ = 3600;
const COMFORT_NOISE_HIGH_PASS_HZ = 80;
const COMFORT_NOISE_LOW_PASS_HZ = 250;
const TELEPHONY_SAMPLE_RATE = 8000;
const COMFORT_NOISE_CALIBRATION_SAMPLES = TELEPHONY_SAMPLE_RATE;
const PCM16_FULL_SCALE = 32768;
const LEADING_SILENCE_THRESHOLD_DBFS = -40;
const LEADING_SILENCE_WINDOW_MS = 20;
const LEADING_SILENCE_PREROLL_MS = 20;
const LEADING_SILENCE_MAX_BUFFER_MS = 600;
const PRESENCE_BOOST_SHELF_HZ = 2000;
const PRESENCE_BOOST_SHELF_Q = 0.707;
/**
 * Stateful anti-aliasing resampler for streamed 16 kHz speech.
 * Filter history and decimation phase persist across provider chunk boundaries.
 */
export class StreamingPCM16kTo8kResampler {
    static COEFFICIENTS = StreamingPCM16kTo8kResampler.createCoefficients();
    history = new Float64Array(StreamingPCM16kTo8kResampler.COEFFICIENTS.length);
    historyIndex = 0;
    emitNextSample = true;
    pendingByte = null;
    processBuffer(buffer) {
        const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
        const hasPendingByte = this.pendingByte !== null;
        const sampleCount = Math.floor((buffer.length + (hasPendingByte ? 1 : 0)) / 2);
        const samples = new Int16Array(sampleCount);
        let bufferIndex = 0;
        let sampleIndex = 0;
        if (hasPendingByte && buffer.length > 0) {
            samples[sampleIndex] = StreamingPCM16kTo8kResampler.toSignedInt16(this.pendingByte | (buffer[bufferIndex] << 8));
            sampleIndex++;
            bufferIndex++;
            this.pendingByte = null;
        }
        while (bufferIndex + 1 < buffer.length) {
            samples[sampleIndex] = view.getInt16(bufferIndex, true);
            sampleIndex++;
            bufferIndex += 2;
        }
        if (bufferIndex < buffer.length) {
            this.pendingByte = buffer[bufferIndex];
        }
        return this.process(samples);
    }
    process(samples) {
        const output = new Int16Array(Math.ceil(samples.length / 2));
        let outputIndex = 0;
        for (const sample of samples) {
            this.history[this.historyIndex] = sample;
            this.historyIndex = (this.historyIndex + 1) % this.history.length;
            if (this.emitNextSample) {
                output[outputIndex] = this.filterCurrentSample();
                outputIndex++;
            }
            this.emitNextSample = !this.emitNextSample;
        }
        return outputIndex === output.length
            ? output
            : output.slice(0, outputIndex);
    }
    /** Reject incomplete input instead of fabricating half a PCM sample. */
    finish() {
        if (this.pendingByte !== null)
            throw new RangeError("Incomplete PCM16 sample at end of stream");
    }
    reset() {
        this.history.fill(0);
        this.historyIndex = 0;
        this.emitNextSample = true;
        this.pendingByte = null;
    }
    filterCurrentSample() {
        const coefficients = StreamingPCM16kTo8kResampler.COEFFICIENTS;
        let filtered = 0;
        for (let i = 0; i < coefficients.length; i++) {
            const sampleIndex = (this.historyIndex - i - 1 + this.history.length) % this.history.length;
            filtered += this.history[sampleIndex] * coefficients[i];
        }
        return Math.max(INT16_MIN, Math.min(INT16_MAX, Math.round(filtered)));
    }
    static toSignedInt16(value) {
        return value >= 0x8000 ? value - 0x10000 : value;
    }
    static createCoefficients() {
        const coefficients = new Float64Array(STREAMING_RESAMPLE_TAPS);
        const center = (STREAMING_RESAMPLE_TAPS - 1) / 2;
        const cutoff = STREAMING_RESAMPLE_CUTOFF_HZ / STREAMING_RESAMPLE_INPUT_RATE;
        let coefficientSum = 0;
        for (let i = 0; i < STREAMING_RESAMPLE_TAPS; i++) {
            const offset = i - center;
            const sinc = offset === 0
                ? 2 * cutoff
                : Math.sin(2 * Math.PI * cutoff * offset) / (Math.PI * offset);
            const window = 0.54 -
                0.46 * Math.cos((2 * Math.PI * i) / (STREAMING_RESAMPLE_TAPS - 1));
            coefficients[i] = sinc * window;
            coefficientSum += coefficients[i];
        }
        for (let i = 0; i < coefficients.length; i++) {
            coefficients[i] /= coefficientSum;
        }
        return coefficients;
    }
}
export class StreamingLeadingSilenceTrimmer {
    format;
    pending = new Uint8Array(0);
    active = false;
    _trimmedMs = 0;
    sampleRate;
    constructor(format) {
        this.format = format;
        this.sampleRate = format === "mulaw_8000" ? 8000 : 16000;
    }
    get trimmedMs() {
        return this._trimmedMs;
    }
    push(chunk) {
        if (this.active || chunk.length === 0) {
            return chunk;
        }
        this.pending = concatBytes(this.pending, chunk);
        const samples = this.decode(this.pending);
        const windowSamples = Math.max(1, Math.round((this.sampleRate * LEADING_SILENCE_WINDOW_MS) / 1000));
        const threshold = PCM16_FULL_SCALE * 10 ** (LEADING_SILENCE_THRESHOLD_DBFS / 20);
        const completeWindowCount = Math.floor(samples.length / windowSamples);
        let voiceStartSample = null;
        for (let windowIndex = 0; windowIndex < completeWindowCount; windowIndex++) {
            const start = windowIndex * windowSamples;
            let sumSquares = 0;
            for (let sampleIndex = start; sampleIndex < start + windowSamples; sampleIndex++) {
                const sample = samples[sampleIndex] ?? 0;
                sumSquares += sample * sample;
            }
            const rms = Math.sqrt(sumSquares / windowSamples);
            if (rms >= threshold) {
                voiceStartSample = start;
                break;
            }
        }
        const bufferedMs = (samples.length / this.sampleRate) * 1000;
        if (voiceStartSample === null &&
            bufferedMs < LEADING_SILENCE_MAX_BUFFER_MS) {
            return new Uint8Array(0);
        }
        this.active = true;
        const pending = this.pending;
        this.pending = new Uint8Array(0);
        if (voiceStartSample === null) {
            return pending;
        }
        const prerollSamples = Math.round((this.sampleRate * LEADING_SILENCE_PREROLL_MS) / 1000);
        const trimmedSamples = Math.max(0, voiceStartSample - prerollSamples);
        const bytesPerSample = this.format === "mulaw_8000" ? 1 : 2;
        this._trimmedMs = (trimmedSamples / this.sampleRate) * 1000;
        return pending.subarray(trimmedSamples * bytesPerSample);
    }
    flush() {
        const pending = this.pending;
        this.pending = new Uint8Array(0);
        this.active = true;
        return pending;
    }
    decode(buffer) {
        if (this.format === "mulaw_8000") {
            return Mulaw.decode(new Uint8Array(buffer));
        }
        return readPcm16le(buffer.subarray(0, buffer.length - (buffer.length % 2)));
    }
}
export class StreamingTelephonyPresenceBoost {
    b0;
    b1;
    b2;
    a1;
    a2;
    x1 = 0;
    x2 = 0;
    y1 = 0;
    y2 = 0;
    constructor(gainDb, sampleRate = TELEPHONY_SAMPLE_RATE) {
        const amp = Math.pow(10, gainDb / 40);
        const omega = (2 * Math.PI * PRESENCE_BOOST_SHELF_HZ) / sampleRate;
        const alpha = Math.sin(omega) / (2 * PRESENCE_BOOST_SHELF_Q);
        const cosOmega = Math.cos(omega);
        const sqrtAmp2Alpha = 2 * Math.sqrt(amp) * alpha;
        const a0 = amp + 1 - (amp - 1) * cosOmega + sqrtAmp2Alpha;
        this.b0 = (amp * (amp + 1 + (amp - 1) * cosOmega + sqrtAmp2Alpha)) / a0;
        this.b1 = (-2 * amp * (amp - 1 + (amp + 1) * cosOmega)) / a0;
        this.b2 = (amp * (amp + 1 + (amp - 1) * cosOmega - sqrtAmp2Alpha)) / a0;
        this.a1 = (2 * (amp - 1 - (amp + 1) * cosOmega)) / a0;
        this.a2 = (amp + 1 - (amp - 1) * cosOmega - sqrtAmp2Alpha) / a0;
    }
    /** Filters a mu-law chunk in place-equivalent fashion and returns a new buffer. */
    processMulaw(chunk) {
        if (chunk.length === 0) {
            return chunk;
        }
        const samples = Mulaw.decode(new Uint8Array(chunk));
        const filtered = this.processPCM(samples);
        return Mulaw.encode(filtered);
    }
    /** Applies the shelf to PCM16 samples with saturating clamp. */
    processPCM(samples) {
        const out = new Int16Array(samples.length);
        for (let i = 0; i < samples.length; i++) {
            const x0 = samples[i];
            const y0 = this.b0 * x0 +
                this.b1 * this.x1 +
                this.b2 * this.x2 -
                this.a1 * this.y1 -
                this.a2 * this.y2;
            this.x2 = this.x1;
            this.x1 = x0;
            this.y2 = this.y1;
            this.y1 = y0;
            out[i] = Math.max(INT16_MIN, Math.min(INT16_MAX, Math.round(y0)));
        }
        return out;
    }
}
/**
 * Produces spectrally shaped telephony comfort noise with persistent random
 * and filter state across output frames.
 */
export class TelephonyComfortNoise {
    highPassAlpha;
    lowPassAlpha;
    random;
    outputGain = 1;
    previousInput = 0;
    previousHighPass = 0;
    previousLowPass = 0;
    spareGaussian = null;
    constructor(levelDbfs, random = Math.random) {
        if (!Number.isFinite(levelDbfs) || levelDbfs > 0) {
            throw new Error("Comfort noise level must be a finite non-positive dBFS");
        }
        this.highPassAlpha =
            1 /
                (1 + (2 * Math.PI * COMFORT_NOISE_HIGH_PASS_HZ) / TELEPHONY_SAMPLE_RATE);
        this.lowPassAlpha =
            1 /
                (1 + TELEPHONY_SAMPLE_RATE / (2 * Math.PI * COMFORT_NOISE_LOW_PASS_HZ));
        this.random = random;
        this.outputGain = this.calibrate(levelDbfs);
    }
    generatePcm16(sampleCount) {
        if (!Number.isInteger(sampleCount) || sampleCount < 0) {
            throw new Error("Comfort noise sample count must be a non-negative integer");
        }
        const samples = new Int16Array(sampleCount);
        for (let i = 0; i < sampleCount; i++) {
            samples[i] = Math.max(INT16_MIN, Math.min(INT16_MAX, Math.round(this.nextFilteredSample() * this.outputGain)));
        }
        return samples;
    }
    generateMulaw(sampleCount) {
        return Mulaw.encode(this.generatePcm16(sampleCount));
    }
    mixMulaw(buffer) {
        const audio = Mulaw.decode(new Uint8Array(buffer));
        const noise = this.generatePcm16(audio.length);
        for (let i = 0; i < audio.length; i++)
            audio[i] = Math.max(INT16_MIN, Math.min(INT16_MAX, audio[i] + noise[i]));
        return Mulaw.encode(audio);
    }
    calibrate(levelDbfs) {
        let energy = 0;
        for (let i = 0; i < COMFORT_NOISE_CALIBRATION_SAMPLES; i++) {
            const sample = this.nextFilteredSample();
            energy += sample * sample;
        }
        const measuredRms = Math.sqrt(energy / COMFORT_NOISE_CALIBRATION_SAMPLES);
        if (measuredRms === 0) {
            throw new Error("Comfort noise source produced no energy");
        }
        const targetRms = PCM16_FULL_SCALE * Math.pow(10, levelDbfs / 20);
        return targetRms / measuredRms;
    }
    nextFilteredSample() {
        const input = this.nextGaussian();
        const highPass = this.highPassAlpha * (this.previousHighPass + input - this.previousInput);
        const lowPass = this.previousLowPass +
            this.lowPassAlpha * (highPass - this.previousLowPass);
        this.previousInput = input;
        this.previousHighPass = highPass;
        this.previousLowPass = lowPass;
        return lowPass;
    }
    nextGaussian() {
        if (this.spareGaussian !== null) {
            const gaussian = this.spareGaussian;
            this.spareGaussian = null;
            return gaussian;
        }
        const firstUniform = Math.min(1 - Number.EPSILON, Math.max(Number.EPSILON, this.random()));
        const secondUniform = Math.min(1 - Number.EPSILON, Math.max(0, this.random()));
        const magnitude = Math.sqrt(-2 * Math.log(firstUniform));
        const angle = 2 * Math.PI * secondUniform;
        this.spareGaussian = magnitude * Math.sin(angle);
        return magnitude * Math.cos(angle);
    }
}
