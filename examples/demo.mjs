import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  Mulaw,
  PhoneEncoder,
  pcmToWav,
  writePcm16le,
} from "@toma.com/phone-audio";

// 440 Hz is audible through a telephone; 6 kHz should disappear, not alias to 2 kHz.
const pcm = Int16Array.from({ length: 16000 }, (_, i) =>
  Math.round(
    8000 *
      (Math.sin((2 * Math.PI * 440 * i) / 16000) +
        Math.sin((2 * Math.PI * 6000 * i) / 16000)),
  ),
);
const raw = writePcm16le(pcm),
  encoder = new PhoneEncoder(),
  pieces = [];
for (let i = 0; i < raw.length; i += 317)
  pieces.push(encoder.push(raw.subarray(i, i + 317)));
encoder.finish();
const telephone = Buffer.concat(pieces);
console.log(
  `${pcm.length} PCM samples → ${telephone.length} μ-law bytes (1 second)`,
);
if (process.argv[2]) {
  await mkdir(process.argv[2], { recursive: true });
  await writeFile(join(process.argv[2], "input.wav"), pcmToWav(pcm, 16000));
  await writeFile(
    join(process.argv[2], "telephone.wav"),
    pcmToWav(Mulaw.decode(telephone), 8000),
  );
}
