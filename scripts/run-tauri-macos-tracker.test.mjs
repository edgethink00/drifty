import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { macosTrackerOnedir } from "./build-tracker-sidecar.mjs";
import { macosTrackerConfig } from "./run-tauri.mjs";

const root = resolve("macos-tracker-fixture");
const arm = "aarch64-apple-darwin";
const intel = "x86_64-apple-darwin";

function expectedConfig(target) {
  const runtime = `binaries/drifty-tracker-${target}-runtime`;
  return { bundle: { macOS: { files: { Frameworks: `${runtime}/Frameworks`, Resources: `${runtime}/Resources` } } } };
}

for (const [target, arch] of [[arm, "arm64"], [intel, "x64"]]) {
  test(`keeps the launcher external and pins the ${arch} runtime`, () => {
    const paths = [];
    assert.deepEqual(macosTrackerConfig([], arch, root, (path) => !!paths.push(path)), expectedConfig(target));
    const launcher = `binaries/drifty-tracker-${target}`;
    assert.deepEqual(paths, [launcher, `${launcher}-runtime/Frameworks/Python3`, `${launcher}-runtime/Resources`]
      .map((path) => resolve(root, "src-tauri", path)));
  });
}

test("uses the Tauri target flags but not arguments passed through to the runner", () => {
  for (const args of [["--target", arm], [`--target=${arm}`], ["-t", arm], [`-t=${arm}`], [`-t${arm}`], ["--", "--target", intel]]) {
    assert.deepEqual(macosTrackerConfig(args, "arm64", root, () => true), expectedConfig(arm));
  }
});

test("rejects foreign, universal, repeated or missing build targets rather than packaging host files", () => {
  for (const args of [["-t", intel], ["--target=universal-apple-darwin"], ["--target"], ["--target="]]) {
    assert.throws(() => macosTrackerConfig(args, "arm64", root, () => true), /target architecture/);
  }
  assert.throws(() => macosTrackerConfig(["-t", arm, "--target", arm], "arm64", root, () => true), /only one/);
});

test("accepts runtimes built with Homebrew or python.org Python", () => {
  const python3 = resolve(root, "src-tauri", `binaries/drifty-tracker-${arm}-runtime/Frameworks/Python3`);
  assert.deepEqual(macosTrackerConfig([], "arm64", root, (path) => path !== python3), expectedConfig(arm));
});

test("rejects incomplete staged Mac bundles", () => {
  const launcher = `binaries/drifty-tracker-${arm}`;
  const frameworks = `${launcher}-runtime/Frameworks`;
  for (const missing of [[launcher], [`${frameworks}/Python3`, `${frameworks}/Python`], [`${launcher}-runtime/Resources`]]) {
    const absent = missing.map((path) => resolve(root, "src-tauri", path));
    assert.throws(() => macosTrackerConfig([], "arm64", root, (path) => !absent.includes(path)), /build:tracker-sidecar/);
  }
});

test("keeps the Mac tracker onefile unless the build opts in", () => {
  assert.equal(macosTrackerOnedir("darwin", {}), false);
  assert.equal(macosTrackerOnedir("darwin", { DRIFTY_MACOS_TRACKER_ONEDIR: "0" }), false);
  assert.equal(macosTrackerOnedir("darwin", { DRIFTY_MACOS_TRACKER_ONEDIR: "1" }), true);
  assert.equal(macosTrackerOnedir("win32", { DRIFTY_MACOS_TRACKER_ONEDIR: "1" }), false);
});
