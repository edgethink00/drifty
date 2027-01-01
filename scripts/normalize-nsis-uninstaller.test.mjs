import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32 } from "node:zlib";

import { normalizeUninstaller } from "./normalize-nsis-uninstaller.mjs";

const pad = (buffer) => Buffer.concat([buffer, Buffer.alloc(-buffer.length & 3)]);

function node(key, value, children = [], valueLength = value.length) {
  const header = Buffer.alloc(6);
  const head = pad(Buffer.concat([header, Buffer.from(`${key}\0`, "utf16le")]));
  let body = Buffer.concat([head, value]);
  for (const child of children) body = Buffer.concat([pad(body), child]);
  body.writeUInt16LE(body.length, 0);
  body.writeUInt16LE(valueLength, 2);
  return body;
}

function uninstaller(version, { files = "drifty.exe", product = version } = {}) {
  const fixed = Buffer.alloc(52);
  fixed.writeUInt32LE(0xfeef04bd, 0);
  const [major, minor, patch] = version.split(".").map(Number);
  for (const offset of [8, 16]) {
    fixed.writeUInt32LE(major * 65536 + minor, offset);
    fixed.writeUInt32LE(patch * 65536, offset + 4);
  }
  const text = (key, value) => node(key, Buffer.from(`${value}\0`, "utf16le"), [], value.length + 1);
  const resource = node("VS_VERSION_INFO", fixed, [
    node("StringFileInfo", Buffer.alloc(0), [node("040904b0", Buffer.alloc(0), [
      text("FileVersion", version), text("ProductName", "drifty"), text("ProductVersion", product),
    ])]),
    node("VarFileInfo", Buffer.alloc(0), [node("Translation", Buffer.from([9, 4, 0xb0, 4]))]),
  ]);
  const body = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(1022), pad(resource), Buffer.from(files)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32LE(crc32(body.subarray(512)));
  return Buffer.concat([body, crc]);
}

test("only the version distinguishes two releases, so they become identical", () => {
  const expected = normalizeUninstaller(uninstaller("1.26.4"));
  assert.notDeepEqual(uninstaller("1.26.4"), uninstaller("1.27.0"));
  for (const version of ["1.27.0", "1.30.9", "2.00.1"]) {
    assert.deepEqual(normalizeUninstaller(uninstaller(version)), expected);
  }
  assert.ok(!expected.includes(Buffer.from("1.26", "utf16le")));
  assert.ok(expected.includes(Buffer.from("0.0.0\0", "utf16le")));
  assert.equal(crc32(expected.subarray(512, -4)), expected.readUInt32LE(expected.length - 4));
  assert.deepEqual(normalizeUninstaller(expected), expected);
});

test("a one-digit and a two-digit patch version become identical", () => {
  assert.deepEqual(normalizeUninstaller(uninstaller("1.26.10")), normalizeUninstaller(uninstaller("1.26.9")));
});

test("an uninstaller that removes other files keeps its own bytes", () => {
  assert.notDeepEqual(
    normalizeUninstaller(uninstaller("1.26.4", { files: "drifty.exe new.dll" })),
    normalizeUninstaller(uninstaller("1.26.4")),
  );
});

test("signed, damaged or unrecognized files are refused", () => {
  const signed = Buffer.concat([uninstaller("1.26.4"), Buffer.alloc(64, 7)]);
  assert.throws(() => normalizeUninstaller(signed), /valid CRC/u);
  const damaged = uninstaller("1.26.4");
  damaged[700] ^= 1;
  assert.throws(() => normalizeUninstaller(damaged), /valid CRC/u);
  assert.throws(() => normalizeUninstaller(Buffer.from("MZ")), /valid CRC/u);
});
