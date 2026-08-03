export type AudioFormat = "pcm_16000" | "mulaw_8000";
/**
 * Stateful anti-aliasing resampler for streamed 16 kHz speech.
 * Filter history and decimation phase persist across provider chunk boundaries.
 */
export declare class StreamingPCM16kTo8kResampler {
    private static readonly COEFFICIENTS;
    private readonly history;
    private historyIndex;
    private emitNextSample;
    private pendingByte;
    processBuffer(buffer: Uint8Array): Int16Array;
    process(samples: Int16Array): Int16Array;
    /** Reject incomplete input instead of fabricating half a PCM sample. */
    finish(): void;
    reset(): void;
    private filterCurrentSample;
    private static toSignedInt16;
    private static createCoefficients;
}
export declare class StreamingLeadingSilenceTrimmer {
    private readonly format;
    private pending;
    private active;
    private _trimmedMs;
    private readonly sampleRate;
    constructor(format: AudioFormat);
    get trimmedMs(): number;
    push(chunk: Uint8Array): Uint8Array;
    flush(): Uint8Array;
    private decode;
}
export declare class StreamingTelephonyPresenceBoost {
    private readonly b0;
    private readonly b1;
    private readonly b2;
    private readonly a1;
    private readonly a2;
    private x1;
    private x2;
    private y1;
    private y2;
    constructor(gainDb: number, sampleRate?: number);
    /** Filters a mu-law chunk in place-equivalent fashion and returns a new buffer. */
    processMulaw(chunk: Uint8Array): Uint8Array;
    /** Applies the shelf to PCM16 samples with saturating clamp. */
    processPCM(samples: Int16Array): Int16Array;
}
/**
 * Produces spectrally shaped telephony comfort noise with persistent random
 * and filter state across output frames.
 */
export declare class TelephonyComfortNoise {
    private readonly highPassAlpha;
    private readonly lowPassAlpha;
    private readonly random;
    private outputGain;
    private previousInput;
    private previousHighPass;
    private previousLowPass;
    private spareGaussian;
    constructor(levelDbfs: number, random?: () => number);
    generatePcm16(sampleCount: number): Int16Array;
    generateMulaw(sampleCount: number): Uint8Array;
    mixMulaw(buffer: Uint8Array): Uint8Array;
    private calibrate;
    private nextFilteredSample;
    private nextGaussian;
}
