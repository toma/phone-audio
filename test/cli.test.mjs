import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const cli = fileURLToPath(new URL("../bin/audio-kit.mjs", import.meta.url));
test("help advertises the installed audio-kit command", () => {
  const out = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
  assert.equal(out.status, 0);
  assert.match(out.stdout, /^Usage: audio-kit </);
});
test("binary CLI converts a frame and never writes logs to stdout", () => {
  const out = spawnSync(process.execPath, [cli], { input: Buffer.alloc(640) });
  assert.equal(out.status, 0);
  assert.equal(out.stderr.length, 0);
  assert.deepEqual(out.stdout, Buffer.alloc(160, 255));
});
test("binary CLI rejects truncated samples", () => {
  const out = spawnSync(process.execPath, [cli], { input: Buffer.of(3) });
  assert.notEqual(out.status, 0);
  assert.match(out.stderr.toString(), /Incomplete/);
});
