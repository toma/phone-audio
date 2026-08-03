#!/usr/bin/env node
import { pipeline } from "node:stream/promises";
import { PhoneEncoder } from "../dist/index.js";

const usage = "Usage: phone-audio < mono-16k-s16le.pcm > telephone-8k.ulaw";
const args = process.argv.slice(2);
if (args.length) {
  (args.length === 1 && ["--help", "-h"].includes(args[0])
    ? console.log
    : console.error)(usage);
  if (args.length !== 1 || !["--help", "-h"].includes(args[0]))
    process.exitCode = 1;
} else {
  try {
    await pipeline(
      process.stdin,
      async function* (source) {
        const encoder = new PhoneEncoder();
        for await (const bytes of source) {
          const encoded = encoder.push(bytes);
          if (encoded.length) yield encoded;
        }
        encoder.finish();
      },
      process.stdout,
    );
  } catch (error) {
    if (error.code !== "EPIPE") {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
