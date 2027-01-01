#!/usr/bin/env node
// NSIS copies the installer's version resource into the uninstaller, which is
// the only part that changes between releases with the same file list. Replace
// it with 0.0.0 before signing. The installer keeps the real version.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";

const FIXED_INFO_SIGNATURE = 0xfeef04bd;
const align = (offset) => (offset + 3) & ~3;
const utf16 = (text) => Buffer.from(text, "utf16le");

// Every node is { wLength, wValueLength, wType, key, padding, value, children }.
function readNode(data, base, start) {
  let keyEnd = start + 6;
  while (data.readUInt16LE(base + keyEnd) !== 0) keyEnd += 2;
  return {
    start,
    end: start + data.readUInt16LE(base + start),
    key: data.toString("utf16le", base + start + 6, base + keyEnd),
    value: align(keyEnd + 2),
  };
}

function children(data, base, parent, first = parent.value) {
  const nodes = [];
  for (let offset = first; offset < parent.end;) {
    const node = readNode(data, base, offset);
    if (node.end <= offset || node.end > parent.end) throw new Error("Malformed version resource.");
    nodes.push(node);
    offset = align(node.end);
  }
  return nodes;
}

/** Returns the same uninstaller with a 0.0.0 version and a matching NSIS CRC. */
export function normalizeUninstaller(original) {
  const data = Buffer.from(original);
  const crcOffset = data.length - 4;
  // NSIS checks everything after the first 512 bytes, ending in its CRC.
  if (data.length < 1024 || data.toString("latin1", 0, 2) !== "MZ"
    || crc32(data.subarray(512, crcOffset)) !== data.readUInt32LE(crcOffset)) {
    throw new Error("Expected an unsigned NSIS uninstaller with a valid CRC.");
  }

  const marker = utf16("VS_VERSION_INFO\0");
  const base = data.indexOf(marker) - 6;
  if (base < 0 || data.indexOf(marker, base + 7) >= 0) throw new Error("Expected exactly one version resource.");
  const root = readNode(data, base, 0);
  if (data.readUInt32LE(base + root.value) !== FIXED_INFO_SIGNATURE) throw new Error("Malformed version resource.");
  // dwFileVersionMS/LS and dwProductVersionMS/LS.
  data.fill(0, base + root.value + 8, base + root.value + 24);

  const infoEnd = align(root.value + data.readUInt16LE(base + 2));
  const info = children(data, base, root, infoEnd).find((node) => node.key === "StringFileInfo");
  const tables = info ? children(data, base, info) : [];
  if (tables.length !== 1) throw new Error("Expected one version string table.");
  const [table] = tables;
  const strings = children(data, base, table);
  for (const key of ["FileVersion", "ProductVersion"]) {
    const entry = strings.find((node) => node.key === key);
    if (!entry) throw new Error(`Missing ${key}.`);
    // Claim the alignment padding too, so 1.26.9 and 1.26.10 end up identical.
    const end = align(entry.end);
    const fixed = utf16("0.0.0\0");
    if (end - entry.value < fixed.length) throw new Error(`No room for a fixed ${key}.`);
    data.fill(0, base + entry.value, base + end);
    fixed.copy(data, base + entry.value);
    data.writeUInt16LE(end - entry.start, base + entry.start);
    data.writeUInt16LE((end - entry.value) / 2, base + entry.start + 2);
    if (entry === strings.at(-1)) {
      data.writeUInt16LE(end - table.start, base + table.start);
      data.writeUInt16LE(end - info.start, base + info.start);
    }
  }

  data.writeUInt32LE(crc32(data.subarray(512, crcOffset)), crcOffset);
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file || process.argv.length !== 3) throw new Error("Usage: normalize-nsis-uninstaller.mjs UNINSTALLER");
  const data = normalizeUninstaller(readFileSync(file));
  writeFileSync(file, data);
  // The signed-artifact cache is keyed by this hash.
  console.log(`uninstaller unsigned sha256=${createHash("sha256").update(data).digest("hex")}`);
}
