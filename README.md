# audio-kit

Turn a stream of 16 kHz speech into the 8 kHz μ-law bytes a telephone connection expects. Chunk boundaries are not audio boundaries: an input chunk can end halfway through a 16-bit sample without losing that sample or resetting the filter. TypeScript, ESM, no runtime dependencies, native extensions, models or network calls.

## Install

```sh
npm install github:toma/audio-kit
```

The package imports as `@toma.com/audio-kit`. The Git tree includes JavaScript and declarations, so consumers do not need TypeScript. Development and examples use Node 22+.

## First frame

```js
import { PhoneEncoder } from "@toma.com/audio-kit";

const encoder = new PhoneEncoder(); // one instance per independent stream
const silence = new Uint8Array(640); // 20 ms of mono PCM16LE at 16 kHz
const a = encoder.push(silence.subarray(0, 317));
const b = encoder.push(silence.subarray(317));
encoder.finish();
console.log(a.length + b.length); // 160 raw G.711 μ-law bytes
```

Send each returned chunk in order. Wrap it in your provider's transport envelope **after** encoding. These are raw samples, not WAV, MP3, a base64 string or a fixed packet size. A very small input may produce no bytes. `finish()` validates that the last sample is complete; it does not pad the filter tail with synthetic audio. Don't reuse an encoder after finishing.

For files or pipes, the package also installs an `audio-kit` command:

```sh
npx --no-install audio-kit < speech-16k-mono-s16le.pcm > speech-8k.ulaw
```

Input and output are raw, with no WAV headers. An incomplete final sample gives a nonzero exit status; earlier output may already have been written.

## Pick the operation you need

| API                                                 | Use it for                                                                                                                                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PhoneEncoder.push(bytes)`                          | Raw PCM16 **little-endian**, mono, 16 kHz → raw G.711 μ-law, 8 kHz.                                                                                                                                |
| `StreamingPCM16kTo8kResampler.processBuffer(bytes)` | Just the stateful 63-tap low-pass filter and 2:1 conversion. Returns `Int16Array`; `reset()` starts a discontinuity.                                                                               |
| `Mulaw.encode(samples)` / `.decode(bytes)`          | Codec only; the sample rate does not change.                                                                                                                                                       |
| `StreamingLeadingSilenceTrimmer(format)`            | `push()` / `flush()` skip initial quiet windows, retain 20 ms of pre-roll, and pass through if no onset is found within 600 ms. Formats: `pcm_16000`, `mulaw_8000`. Not a voice activity detector. |
| `StreamingTelephonyPresenceBoost(gainDb)`           | `processPCM()` or `processMulaw()` applies a continuous high shelf to 8 kHz speech.                                                                                                                |
| `TelephonyComfortNoise(levelDbfs)`                  | Generate quiet, shaped noise or mix it under μ-law audio; e.g. `generateMulaw(160)` for 20 ms.                                                                                                     |
| `readPcm16le`, `writePcm16le`, `pcmToWav`           | Move between wire bytes, signed samples and a playable mono PCM WAV.                                                                                                                               |

The resampler retains its filter history and decimation phase. It is causal and introduces a small filter delay (31 input samples, about 1.94 ms); it does not correct packet loss or reorder frames. For VAD or end-of-turn inference, use a detector rather than a codec.

## Hear the difference

From a clone or unzipped source tree:

```sh
npm ci
npm test
npm run demo -- ./audio-demo
```

Open `audio-demo/input.wav`, then `audio-demo/telephone.wav`. Both are one second of generated tones; no recording is downloaded. The low tone survives, while the 6 kHz component is filtered out before decimation instead of folding back into the voice band. `npm run demo` without a directory prints sample counts and writes no files. Tests cover single-byte chunks, all 256 μ-law codes, clipping, filter reset, high-frequency rejection and deterministic noise.

## Migrating from `phone-audio`

Install from the new GitHub URL above, change imports from `@toma.com/phone-audio` to `@toma.com/audio-kit`, and replace the `phone-audio` command in shell pipelines with `audio-kit`. The DSP exports (including `PhoneEncoder`) and the raw wire format are unchanged.

## Provenance and license

Extracted from Toma's phone pipeline. The streaming speech filters were introduced on August 2, 2026; the standalone API, G.711 implementation, examples and tests were assembled in December 2026. MIT; see [LICENSE](./LICENSE).
